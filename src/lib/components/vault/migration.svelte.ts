import { data, ORDER, Stale, type DataStore } from "#lib/client/store.svelte.ts";
import { decode, Downgrade } from "#lib/client/codec.ts";
import { ApiError, type Mode, type State, type VaultInfo } from "#lib/client/api.ts";
import type { Kind } from "#lib/engine/model.ts";
import { readVault, serverIsAhead } from "./switch.ts";

const LIMIT: Partial<Record<Kind, number>> = { photo: 20, raw: 250 };

const OTHER: Record<State, State> = { sealed: "readable", readable: "sealed" };
const ONGOING: Record<State, Mode> = { sealed: "encrypting", readable: "decrypting" };

export class Migration {
  running = $state<State | null>(null);
  done = $state(0);
  total = $state(0);
  error = $state.raw<unknown>(null);

  #data: DataStore;

  constructor(store: DataStore = data) {
    this.#data = store;
  }

  left(to: State) {
    void this.#data.version;
    return this.#data.count(OTHER[to]);
  }

  async run(to: State): Promise<VaultInfo | null> {
    if (this.running) return null;
    const { keys } = this.#data;
    if (to === "readable" && !(keys.mode === "decrypting" && keys.decrypting)) {
      this.error = new Downgrade();
      return null;
    }
    this.running = to;
    this.error = null;
    this.total = this.#data.count(OTHER[to]);
    this.done = 0;
    try {
      const v = await this.#switch(to);
      keys.observe(v.mode);
      this.done = this.total;
      return v;
    } catch (e) {
      this.error = e;
      return null;
    } finally {
      this.running = null;
    }
  }

  async catchUp(to: State) {
    const behind = this.#data.ids(OTHER[to]);
    if (behind.length) await this.#data.reload(behind).catch(() => undefined);
  }

  async #switch(to: State): Promise<VaultInfo> {
    const { api } = this.#data;
    for (let round = 0; ; round++) {
      for (const kind of ORDER) if (!(await this.#kind(kind, to))) return readVault(api);
      try {
        return await api.vault.finish();
      } catch (e) {
        if (serverIsAhead(e)) return readVault(api);
        if (round < 2 && e instanceof ApiError && e.status === 409 && typeof e.body.remaining === "number") continue;
        throw e;
      }
    }
  }

  async #kind(kind: Kind, to: State): Promise<boolean> {
    const { api, keys } = this.#data;
    const from = OTHER[to];
    let after: string | undefined;
    do {
      const r = await api.docs.page({
        kind,
        state: from,
        after,
        limit: LIMIT[kind] ?? 500,
      });
      keys.observe(r.mode);
      if (r.mode !== ONGOING[to]) return false;
      if (!r.docs.length) return true;
      const ctx = keys.ctx();
      const puts = await Promise.all(r.docs.map((w) => decode(w, ctx)));
      const revs = new Map(r.docs.map((w) => [w.id, w.rev]));
      const current = (id: string) => this.#data.rev(id) === revs.get(id);
      let behind: string[] = [];
      try {
        await this.#data.commit(
          () => {
            behind = r.docs.filter((w) => !current(w.id)).map((w) => w.id);
            return { puts: puts.filter((p) => current(p.id)), deletes: [] };
          },
          { as: to },
        );
        if (behind.length) await this.#data.reload(behind);
      } catch (e) {
        if (!(e instanceof Stale)) throw e;
      }
      this.total = Math.max(this.total, this.done + this.#data.count(from));
      this.done = Math.max(0, this.total - this.#data.count(from));
      after = r.next ?? undefined;
    } while (after);
    return true;
  }
}

export const migration = new Migration();
