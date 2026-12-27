import { loginPath } from "#lib/next-path.ts";
import { goto } from "$app/navigation";
import type { Ledger } from "#lib/engine/index.ts";
import { data, Stale } from "./store.svelte.ts";
import { CommandError, type Change } from "./commands/index.ts";
import { ApiError, ReloadRequired, TooLarge, Unauthorized, offline } from "./api.ts";
import { Downgrade, Locked } from "./codec.ts";
import { KeyError } from "./keys.svelte.ts";
import { notice } from "#lib/components/app/notice.svelte.ts";

const FOR_PEOPLE = new Set([403, 410, 429]);

export function errorMessage(e: unknown): string {
  if (e instanceof CommandError || e instanceof Stale || e instanceof KeyError) return e.message;
  if (e instanceof ApiError && FOR_PEOPLE.has(e.status)) return e.message;
  if (e instanceof ReloadRequired) return e.message;
  if (e instanceof Locked) return "Your data is locked. Reload the page.";
  if (e instanceof Downgrade) return "Encryption was turned off. Nothing was saved.";
  if (e instanceof TooLarge) return /^Storage/.test(e.message) ? e.message : "Too big to save";
  if (offline(e)) return "No internet. Try again.";
  console.error(e);
  return "Something went wrong. Try again.";
}

export class Action {
  pending = $state(false);
  error = $state<string | null>(null);

  constructor(readonly floating = false) {}

  #failed(e: unknown) {
    this.error = errorMessage(e);
    if (this.floating) notice.fail(this.error);
  }

  reset() {
    if (this.floating && this.error && notice.current?.text === this.error) notice.close();
    this.error = null;
  }

  async run(fn: (l: Ledger) => Change | Promise<Change>, said?: string): Promise<Change | null> {
    if (this.pending) return null;
    this.pending = true;
    this.reset();
    try {
      const ch = await data.run(fn);
      if (said) notice.say(said);
      return ch;
    } catch (e) {
      if (e instanceof Unauthorized) {
        await goto(loginPath(location), { state: { signedOut: true } });
        return null;
      }
      this.#failed(e);
      return null;
    } finally {
      this.pending = false;
    }
  }

  async task<T>(fn: () => Promise<T>): Promise<T | null> {
    if (this.pending) return null;
    this.pending = true;
    this.reset();
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Unauthorized) {
        await goto(loginPath(location), { state: { signedOut: true } });
        return null;
      }
      this.#failed(e);
      return null;
    } finally {
      this.pending = false;
    }
  }
}
