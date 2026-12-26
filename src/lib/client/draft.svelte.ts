import { untrack } from "svelte";

export class Draft {
  text = $state("");
  #sent: string | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #write: (v: string) => void;
  #clean: (v: string) => string;

  constructor(read: () => string, write: (v: string) => void, clean: (v: string) => string = (v) => v.trim()) {
    this.#write = write;
    this.#clean = clean;
    $effect.pre(() => {
      const v = read();
      untrack(() => {
        if (v === this.#sent) return;
        clearTimeout(this.#timer);
        this.#sent = v;
        this.text = v;
      });
    });
  }

  type(v: string, wait = 200) {
    this.text = v;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      const next = this.#clean(v);
      if (next === this.#sent) return;
      this.#sent = next;
      this.#write(next);
    }, wait);
  }
}
