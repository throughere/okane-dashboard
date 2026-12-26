import type { Snippet } from "svelte";

export type Help = { title: string; body: string[] };

export type Figure = {
  label: string;
  value: string;
  tone?: "income" | "expense" | "neutral";
  hint?: string;
};

type Chrome = {
  title: string;
  parent?: { label: string; href: string };
  figures: Figure[];
  controls?: Snippet;
  inlineControls?: boolean;
  wideControls?: boolean;
  actions?: Snippet;
  help?: Help;
};

const empty: Chrome = { title: "", figures: [] };

class ChromeStore {
  current = $state<Chrome>(empty);
  #owner: symbol | null = null;

  set(token: symbol, c: Partial<Chrome>) {
    this.#owner = token;
    this.current = { ...empty, ...c };
  }

  clear(token: symbol) {
    if (this.#owner !== token) return;
    this.#owner = null;
    this.current = empty;
  }

  reset() {
    this.#owner = null;
    this.current = empty;
  }
}

export const chrome = new ChromeStore();
