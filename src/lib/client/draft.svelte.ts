import { untrack } from "svelte";
import { navigating, page } from "$app/state";

export class Draft {
  text = $state("");
  #sent: string | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #waiting: (() => void) | undefined;
  #write: (v: string) => void;
  #clean: (v: string) => string;

  constructor(read: () => string, write: (v: string) => void, clean: (v: string) => string = (v) => v.trim(), show = (v: string) => v) {
    this.#write = write;
    this.#clean = clean;
    const { pathname } = page.url;
    $effect(() => () => {
      if (page.url.pathname === pathname) this.#waiting?.();
      this.#drop();
    });
    $effect.pre(() => {
      const v = read();
      untrack(() => {
        if (v === this.#sent) return;
        this.#drop();
        this.#sent = v;
        this.text = show(v);
      });
    });
  }

  type(v: string, wait = 200) {
    this.text = v;
    this.#drop();
    this.#waiting = () => {
      this.#waiting = undefined;
      if (navigating.to && navigating.to.url.pathname !== page.url.pathname) return;
      const next = this.#clean(v);
      if (next === this.#sent) return;
      this.#sent = next;
      this.#write(next);
    };
    this.#timer = setTimeout(this.#waiting, wait);
  }

  #drop() {
    clearTimeout(this.#timer);
    this.#waiting = undefined;
  }
}
