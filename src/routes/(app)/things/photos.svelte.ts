import { onDestroy, untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { data as db } from "#lib/client/store.svelte.ts";
import type { Thing } from "#lib/engine/index.ts";

type Wanted = { key: string; id: string; type: string };

export class Photos {
  #urls = new SvelteMap<string, string>();
  #loading = new Set<string>();
  #gone = false;
  #bodies = $derived(new Map(db.ledger.assets.map((a) => [a.id, a.body])));
  #wanted: Wanted[];

  constructor(things: () => Thing[]) {
    this.#wanted = $derived(things().flatMap((t) => (t.photoId ? [{ key: this.#key(t), id: t.photoId, type: this.#bodies.get(t.id)?.photoType ?? "image/webp" }] : [])));
    $effect(() => {
      const wanted = this.#wanted;
      untrack(() => this.#sync(wanted));
    });
    onDestroy(() => {
      this.#gone = true;
      for (const url of this.#urls.values()) URL.revokeObjectURL(url);
    });
  }

  of(t: Thing): string | null {
    return t.photoId ? this.#urls.get(this.#key(t)) || null : t.photo;
  }

  waits(t: Thing) {
    return !!t.photoId && !this.#urls.has(this.#key(t));
  }

  #key(t: Thing) {
    return `${t.photoId}:${this.#bodies.get(t.id)?.photoAt ?? ""}`;
  }

  #sync(wanted: Wanted[]) {
    const keys = new Set(wanted.map((w) => w.key));
    for (const [key, url] of this.#urls) {
      if (keys.has(key)) continue;
      URL.revokeObjectURL(url);
      this.#urls.delete(key);
    }
    for (const w of wanted) if (!this.#urls.get(w.key) && !this.#loading.has(w.key)) void this.#load(w);
  }

  async #load(w: Wanted) {
    this.#loading.add(w.key);
    try {
      const bytes = (await db.fetchBody(w.id)) as Uint8Array<ArrayBuffer>;
      if (!this.#gone && this.#wanted.some((x) => x.key === w.key)) this.#urls.set(w.key, URL.createObjectURL(new Blob([bytes], { type: w.type })));
    } catch {
      this.#urls.set(w.key, "");
    } finally {
      this.#loading.delete(w.key);
    }
  }
}
