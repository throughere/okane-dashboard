import { goto } from "$app/navigation";
import type { Ledger } from "#lib/engine/index.ts";
import { data, Stale } from "./store.svelte.ts";
import { CommandError, type Change } from "./commands/index.ts";
import { ReloadRequired, TooLarge, Unauthorized } from "./api.ts";
import { Downgrade, Locked } from "./codec.ts";

export function errorMessage(e: unknown): string {
  if (e instanceof CommandError || e instanceof Stale) return e.message;
  if (e instanceof ReloadRequired) return "The app was updated. Reload the page to continue.";
  if (e instanceof Locked) return "Unlock your data first.";
  if (e instanceof Downgrade) return "Encryption looks switched off by the server. Nothing was saved.";
  if (e instanceof TooLarge) return "That is too large to save.";
  console.error(e);
  return "Something went wrong. Try again.";
}

export class Action {
  pending = $state(false);
  error = $state<string | null>(null);
  success = $state<string | null>(null);

  reset() {
    this.error = null;
    this.success = null;
  }

  async run(fn: (l: Ledger) => Change | Promise<Change>): Promise<Change | null> {
    if (this.pending) return null;
    this.pending = true;
    this.reset();
    try {
      const ch = await data.run(fn);
      this.success = ch.message ?? null;
      return ch;
    } catch (e) {
      if (e instanceof Unauthorized) {
        await goto("/login");
        return null;
      }
      this.error = errorMessage(e);
      return null;
    } finally {
      this.pending = false;
    }
  }

  async task<T>(fn: () => Promise<T>, success?: string): Promise<T | null> {
    if (this.pending) return null;
    this.pending = true;
    this.reset();
    try {
      const r = await fn();
      this.success = success ?? null;
      return r;
    } catch (e) {
      if (e instanceof Unauthorized) {
        await goto("/login");
        return null;
      }
      this.error = errorMessage(e);
      return null;
    } finally {
      this.pending = false;
    }
  }
}
