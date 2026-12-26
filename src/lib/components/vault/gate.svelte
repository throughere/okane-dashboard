<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import LockIcon from "@lucide/svelte/icons/lock";
  import AlertCircleIcon from "@lucide/svelte/icons/circle-alert";
  import { goto } from "$app/navigation";
  import { keys, KeyError } from "#lib/client/keys.svelte.ts";
  import { Unauthorized } from "#lib/client/api.ts";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { signOut } from "#lib/components/vault/session.ts";

  let {
    view,
    email,
    progress = { done: 0, total: 0 },
    error = null,
    retry,
    unlocked,
  }: {
    view: "loading" | "locked" | "error";
    email: string;
    progress?: { done: number; total: number };
    error?: unknown;
    retry: () => void;
    unlocked: () => Promise<void>;
  } = $props();

  let password = $state("");
  let remember = $state(false);
  let busy = $state(false);
  let wrong = $state<string | null>(null);

  const pct = $derived(progress.total ? Math.round((progress.done / progress.total) * 100) : 0);

  async function unlock(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    wrong = null;
    try {
      await keys.unlock(password, { remember });
      password = "";
      await unlocked();
    } catch (err) {
      if (err instanceof Unauthorized) return void (await goto("/login"));
      wrong = err instanceof KeyError ? err.message : errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<div class="flex min-h-svh items-center justify-center p-6">
  <div class="grid w-full max-w-sm gap-6">
    <div class="flex items-center justify-center gap-2.5">
      <span class="bg-brand text-brand-foreground grid size-8 place-items-center rounded-md font-semibold"> 金 </span>
      <span class="text-lg font-semibold tracking-[-0.01em]">Okane</span>
    </div>

    {#if view === "loading"}
      <div class="grid gap-3" role="status" aria-live="polite">
        <div class="bg-muted h-1 overflow-hidden rounded-full">
          <div
            class="bg-foreground/60 h-full rounded-full transition-[width] duration-300 {progress.total ? '' : 'w-1/3 animate-pulse'}"
            style:width={progress.total ? `${pct}%` : undefined}
          ></div>
        </div>
        <p class="text-muted-foreground text-center text-sm">
          {#if progress.total}
            Loading your data · {progress.done.toLocaleString("en-US")} of {progress.total.toLocaleString("en-US")}
          {:else}
            Loading your data…
          {/if}
        </p>
      </div>
    {:else if view === "locked"}
      <div class="bg-card grid gap-5 rounded-xl border p-6 shadow-sm">
        <form onsubmit={unlock} class="grid gap-5">
          <div class="grid gap-1.5">
            <h1 class="flex items-center gap-2 text-base font-semibold">
              <LockIcon class="text-muted-foreground size-4" />
              Okane is locked
            </h1>
            <p class="text-muted-foreground text-sm">
              Your data is encrypted. Enter the password for <span class="text-foreground">
                {email}
              </span> to open it.
            </p>
          </div>
          <div class="grid gap-2">
            <Label for="unlock_password">Password</Label>
            <!-- svelte-ignore a11y_autofocus -->
            <Input id="unlock_password" type="password" autocomplete="current-password" required autofocus bind:value={password} />
          </div>
          <Label class="flex items-center gap-2 text-sm font-normal">
            <Checkbox bind:checked={remember} />
            Remember this device
          </Label>
          {#if wrong}
            <p class="text-destructive flex items-start gap-1.5 text-sm" role="alert">
              <AlertCircleIcon class="mt-0.5 size-3.5 shrink-0" />
              {wrong}
            </p>
          {/if}
          <Button type="submit" class="w-full" disabled={busy}>
            {busy ? "Unlocking…" : "Unlock"}
          </Button>
        </form>
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <a href="/recover" class="text-muted-foreground hover:text-foreground"> Forgot password? Use your recovery key </a>
          <form method="POST" action="/logout" onsubmit={signOut}>
            <button type="submit" class="text-muted-foreground hover:text-foreground"> Sign out </button>
          </form>
        </div>
      </div>
    {:else}
      <div class="bg-card grid gap-4 rounded-xl border p-6 shadow-sm">
        <div class="grid gap-1.5">
          <h1 class="flex items-center gap-2 text-base font-semibold">
            <AlertCircleIcon class="text-destructive size-4" />
            Couldn't load your data
          </h1>
          <p class="text-muted-foreground text-sm">{errorMessage(error)}</p>
        </div>
        <Button variant="outline" onclick={retry}>Try again</Button>
      </div>
    {/if}
  </div>
</div>
