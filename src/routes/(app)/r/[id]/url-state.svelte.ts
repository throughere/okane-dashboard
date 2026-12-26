import { gotoHash, hash } from "#lib/client/hash-params.svelte.ts";

export type Patch = Record<string, string | null>;

export class UrlState {
  #local = $state.raw(new URLSearchParams());
  #inflight = $state(0);

  get params(): URLSearchParams {
    return this.#inflight ? this.#local : hash.copy();
  }

  set(patch: Patch) {
    const p = new URLSearchParams(this.params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    return this.go(p, true);
  }

  async go(p: URLSearchParams, replace: boolean) {
    this.#local = p;
    this.#inflight++;
    try {
      await gotoHash(p, { replace, reset: false });
    } finally {
      this.#inflight--;
    }
  }
}
