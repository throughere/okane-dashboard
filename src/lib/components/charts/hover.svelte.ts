export class Hover<K extends string | number> {
  at = $state<K | null>(null);
  #touch = false;
  #mine = false;

  constructor() {
    $effect(() => {
      const away = () => {
        if (!this.#mine) this.at = null;
        this.#mine = false;
      };
      window.addEventListener("pointerdown", away);
      return () => window.removeEventListener("pointerdown", away);
    });
  }

  over = (key: K) => ({
    "data-hit": "",
    onpointerenter: (e: PointerEvent) => {
      if (e.pointerType !== "touch") this.at = key;
    },
    onpointerleave: (e: PointerEvent) => {
      if (e.pointerType !== "touch" && this.at === key) this.at = null;
    },
    onpointerdown: (e: PointerEvent) => {
      this.#touch = e.pointerType === "touch";
      this.#mine = true;
    },
    onclick: (e: MouseEvent) => {
      if (!this.#touch || this.at === key) return;
      e.preventDefault();
      this.at = key;
    },
  });

  on = (key: K) => ({
    ...this.over(key),
    onfocus: (e: FocusEvent) => {
      if ((e.currentTarget as Element).matches(":focus-visible")) this.at = key;
    },
    onblur: () => {
      if (this.at === key) this.at = null;
    },
  });
}
