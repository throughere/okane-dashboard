import { goto } from "$app/navigation";
import { page } from "$app/state";

export type HashValue = string | number | null | undefined | readonly string[];
export type HashInit = URLSearchParams | Record<string, HashValue>;

const parse = (s: string) => new URLSearchParams(s.replace(/^[?#]/, ""));

export function toParams(init: HashInit = {}): URLSearchParams {
  if (init instanceof URLSearchParams) return new URLSearchParams(init);
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(init)) {
    if (v == null) continue;
    if (typeof v === "string" || typeof v === "number") p.append(k, String(v));
    else for (const x of v) p.append(k, x);
  }
  return p;
}

export function hashHref(path: string, init?: HashInit) {
  const s = toParams(init).toString();
  return s ? `${path}#${s}` : path;
}

class HashParams {
  #p = $derived(parse(page.url.hash));

  get size() {
    return this.#p.size;
  }
  get(k: string) {
    return this.#p.get(k);
  }
  getAll(k: string) {
    return this.#p.getAll(k);
  }
  has(k: string, v?: string) {
    return this.#p.has(k, v);
  }
  keys() {
    return this.#p.keys();
  }
  entries() {
    return this.#p.entries();
  }
  copy() {
    return new URLSearchParams(this.#p);
  }
  toString() {
    return this.#p.toString();
  }
}

export const hash = new HashParams();

export type HashGoto = { replace?: boolean; reset?: boolean };

export function gotoHash(init?: HashInit, opts: HashGoto = {}) {
  return goto(hashHref(page.url.pathname, init), opts);
}

if (typeof window !== "undefined")
  addEventListener("hashchange", () =>
    setTimeout(() => {
      if (!history.state?.["sveltekit:metadata"]) location.reload();
    }),
  );
