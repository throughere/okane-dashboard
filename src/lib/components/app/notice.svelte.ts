type Note = { id: number; text: string; bad: boolean };

class Notices {
  current = $state<Note | null>(null);
  #next = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  #show(text: string, bad: boolean) {
    clearTimeout(this.#timer);
    this.current = { id: ++this.#next, text, bad };
    this.#timer = setTimeout(() => (this.current = null), bad ? 8000 : 4000);
  }

  say(text: string) {
    this.#show(text, false);
  }

  fail(text: string) {
    this.#show(text, true);
  }

  close() {
    clearTimeout(this.#timer);
    this.current = null;
  }
}

export const notice = new Notices();
