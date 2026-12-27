<script lang="ts">
  import { loginPath } from "#lib/next-path.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import Field from "#lib/components/app/field.svelte";
  import Front from "#lib/components/app/front.svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { Unauthorized } from "#lib/client/api.ts";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { FormError, passwordRule } from "#lib/components/vault/form-error.svelte.ts";
  import { signOut } from "#lib/components/vault/session.ts";

  let {
    view,
    email,
    progress = { done: 0, total: 0 },
    error = null,
    retry,
    unlocked,
  }: {
    view: "loading" | "locked" | "error" | "off";
    email: string;
    progress?: { done: number; total: number };
    error?: unknown;
    retry: () => Promise<void>;
    unlocked: () => Promise<void>;
  } = $props();

  let password = $state("");
  let remember = $state(false);
  let busy = $state(false);

  const wrong = new FormError();

  const why = $derived.by(() => {
    if (view !== "error") return "";
    const text = errorMessage(error).replace(/\. Try again\.$/, "");
    return text === "Something went wrong" ? "" : text;
  });
  const pct = $derived(progress.total ? Math.round((progress.done / progress.total) * 100) : 0);

  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    wrong.clear();
    try {
      await fn();
    } catch (e) {
      if (e instanceof Unauthorized) return void (await goto(loginPath(location)));
      const text = errorMessage(e);
      await wrong.show(text, /password/.test(text) ? "unlock_password" : null);
    } finally {
      busy = false;
    }
  }

  const unlock = (e: SubmitEvent) => {
    e.preventDefault();
    if (!wrong.check(passwordRule("unlock_password", password))) return;
    return run(async () => {
      await keys.unlock(password, { remember });
      password = "";
      await unlocked();
    });
  };

  const goOn = () =>
    run(async () => {
      keys.acceptStandard();
      await unlocked();
    });
</script>

<svelte:head><title>{view === "locked" ? "Unlock · Okane" : "Okane"}</title></svelte:head>

{#snippet leave()}
  <form method="POST" action="/logout" onsubmit={signOut}>
    <button type="submit" class="text-muted-foreground hover:text-foreground -mx-2 rounded-md px-2 py-2 text-sm">Sign out</button>
  </form>
{/snippet}

<Front data-gate={view}>
  {#if view === "loading"}
    <div class="grid gap-3" role="status" aria-live="polite">
      <div class="bg-muted h-1 overflow-hidden rounded-full">
        <div
          class="bg-foreground/60 h-full rounded-full transition-[width] duration-300 {progress.total ? '' : 'w-1/3 animate-pulse'}"
          style:width={progress.total ? `${pct}%` : undefined}
        ></div>
      </div>
      <p class="text-muted-foreground text-center text-sm">Loading…</p>
    </div>
  {:else if view === "locked"}
    <Card.Root>
      <Card.Header>
        <Card.Title><h1>Unlock</h1></Card.Title>
        <Card.Description class="truncate" title={email}>{email}</Card.Description>
      </Card.Header>
      <form onsubmit={unlock} oninput={() => wrong.clear()} novalidate>
        <Card.Content class="grid gap-4">
          <Field label="Password" for="unlock_password">
            <!-- svelte-ignore a11y_autofocus -->
            <Input id="unlock_password" type="password" autocomplete="current-password" required autofocus aria-invalid={wrong.field === "unlock_password"} bind:value={password} />
          </Field>
          <Label class="flex items-center gap-2 text-sm font-normal">
            <Checkbox bind:checked={remember} />
            Remember this device
          </Label>
          {#if wrong.text}<p class="text-destructive text-sm" role="alert">{wrong.text}</p>{/if}
        </Card.Content>
        <Card.Footer class="mt-6">
          <Button type="submit" class="w-full" disabled={busy}>Unlock</Button>
        </Card.Footer>
      </form>
    </Card.Root>
    <div class="flex flex-wrap justify-between gap-x-2 px-4 whitespace-nowrap">
      <a href={loginPath(page.url, "/recover")} class="text-muted-foreground hover:text-foreground -mx-2 rounded-md px-2 py-2 text-sm">Forgot password?</a>
      {@render leave()}
    </div>
  {:else if view === "off"}
    <Card.Root role="alert">
      <Card.Header>
        <Card.Title><h1>{keys.seenOnly ? "Encryption is off" : "Encryption was turned off"}</h1></Card.Title>
        <Card.Description class="truncate" title={email}>{email}</Card.Description>
      </Card.Header>
      <Card.Content class="grid gap-3">
        <p>{keys.seenOnly ? "If this account never had it, or you turned it off yourself, continue." : "If you turned it off on another device, continue."}</p>
        <p>If not, sign out and open Okane on a device you trust.</p>
        {#if wrong.text}<p class="text-destructive" role="alert">{wrong.text}</p>{/if}
      </Card.Content>
      <Card.Footer class="mt-2 grid grid-cols-2 gap-2">
        <Button variant="outline" onclick={goOn} disabled={busy}>Continue</Button>
        <form method="POST" action="/logout" onsubmit={signOut} class="grid"><Button type="submit">Sign out</Button></form>
      </Card.Footer>
    </Card.Root>
  {:else}
    <Card.Root role="alert">
      <Card.Header>
        <Card.Title><h1>Couldn’t load your data</h1></Card.Title>
        {#if why}<Card.Description>{why}</Card.Description>{/if}
      </Card.Header>
      <Card.Footer class="mt-2">
        <Button class="w-full" onclick={() => run(retry)} disabled={busy}>Try again</Button>
      </Card.Footer>
    </Card.Root>
    <div class="px-4">{@render leave()}</div>
  {/if}
</Front>
