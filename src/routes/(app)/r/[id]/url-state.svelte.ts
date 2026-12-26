import { gotoHash, hash } from "#lib/client/hash-params.svelte.ts";

export type Patch = Record<string, string | string[] | null>;

export class UrlState {
  #local = $state.raw(new URLSearchParams());
  #inflight = $state(0);

  get params(): URLSearchParams {
    return this.#inflight ? this.#local : hash.copy();
  }

  set(patch: Patch) {
    const p = new URLSearchParams(this.params);
    for (const [k, v] of Object.entries(patch)) {
      p.delete(k);
      if (Array.isArray(v)) {
        if (!v.length) p.set(k, "");
        for (const x of v) p.append(k, x);
      } else p.set(k, v ?? "");
    }
    return this.replace(p);
  }

  async replace(p: URLSearchParams) {
    this.#local = p;
    this.#inflight++;
    try {
      await gotoHash(p, { replace: true, reset: false });
    } finally {
      this.#inflight--;
    }
  }
}
