import { data, ORDER, Stale } from "#lib/client/store.svelte.ts";
import { keys } from "#lib/client/keys.svelte.ts";
import { decode, Downgrade } from "#lib/client/codec.ts";
import { ApiError, type State, type VaultInfo } from "#lib/client/api.ts";
import type { Kind } from "#lib/engine/model.ts";

const LIMIT: Partial<Record<Kind, number>> = { photo: 20, raw: 250 };

export class Migration {
  running = $state<State | null>(null);
  done = $state(0);
  total = $state(0);
  error = $state.raw<unknown>(null);

  left(to: State) {
    void data.version;
    return data.count(to === "sealed" ? "readable" : "sealed");
  }

  async run(to: State): Promise<VaultInfo | null> {
    if (this.running) return null;
    if (to === "readable" && !(keys.mode === "decrypting" && keys.decrypting)) {
      this.error = new Downgrade();
      return null;
    }
    const from: State = to === "sealed" ? "readable" : "sealed";
    this.running = to;
    this.error = null;
    this.total = data.count(from);
    this.done = 0;
    try {
      for (let round = 0; ; round++) {
        for (const kind of ORDER) await this.#kind(kind, from, to);
        try {
          const v = await data.api.vault.finish();
          keys.observe(v.mode);
          this.done = this.total;
          return v;
        } catch (e) {
          if (round < 2 && e instanceof ApiError && e.status === 409 && typeof e.body.remaining === "number") continue;
          throw e;
        }
      }
    } catch (e) {
      this.error = e;
      return null;
    } finally {
      this.running = null;
    }
  }

  async #kind(kind: Kind, from: State, to: State) {
    let after: string | undefined;
    do {
      const r = await data.api.docs.page({
        kind,
        state: from,
        after,
        limit: LIMIT[kind] ?? 500,
      });
      keys.observe(r.mode);
      if (!r.docs.length) return;
      const ctx = keys.ctx();
      const puts = await Promise.all(r.docs.map((w) => decode(w, ctx)));
      try {
        await data.commit({ puts, deletes: [] }, { as: to });
      } catch (e) {
        if (!(e instanceof Stale)) throw e;
      }
      this.total = Math.max(this.total, this.done + data.count(from));
      this.done = Math.max(0, this.total - data.count(from));
      after = r.next ?? undefined;
    } while (after);
  }
}

export const migration = new Migration();
