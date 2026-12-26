<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import TerminalIcon from "@lucide/svelte/icons/terminal";
  import CheckIcon from "@lucide/svelte/icons/circle-check";
  import XIcon from "@lucide/svelte/icons/circle-x";
  import AlertCircleIcon from "@lucide/svelte/icons/circle-alert";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import { api } from "#lib/client/api.ts";
  import { goto } from "$app/navigation";
  import {
    assertKdfFloor,
    deriveLogin,
    deriveMaster,
    fromB64u,
    sealHandoff,
    unwrapSecret,
    wipe,
  } from "#lib/crypto/index.ts";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  let typed = $state("");
  let password = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);
  let done = $state<"approved" | "denied" | null>(null);

  const vault = api.vault.get();
  const encrypted = (mode: string) => mode !== "standard";

  async function sealedKey(): Promise<{ epk?: string; sealed?: string }> {
    const v = await vault;
    if (!encrypted(v.mode)) return {};
    if (!v.wrappedPassword) throw new Error("Your encryption key isn't available. Reload the page and try again.");
    assertKdfFloor(v.kdf);
    const master = await deriveMaster(password, fromB64u(v.salt), v.kdf);
    let secret: Uint8Array;
    try {
      const login = await deriveLogin(master);
      try {
        secret = await unwrapSecret(v.wrappedPassword, login.passwordKek);
      } catch {
        throw new Error("Password is incorrect.");
      }
    } finally {
      wipe(master);
    }
    try {
      return await sealHandoff(data.request!.publicKey, secret, data.request!.code);
    } finally {
      wipe(secret);
    }
  }

  async function approve(e: SubmitEvent) {
    e.preventDefault();
    if (!data.request) return;
    busy = true;
    error = null;
    try {
      await api.cli.approve({ code: data.request.code, ...(await sealedKey()) });
      done = "approved";
      password = "";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  async function deny() {
    if (!data.request) return;
    busy = true;
    try {
      await api.cli.deny(data.request.code);
    } catch {}
    busy = false;
    done = "denied";
  }

  function lookUp(e: SubmitEvent) {
    e.preventDefault();
    goto(`/cli?code=${encodeURIComponent(typed.trim())}`, { replaceState: true });
  }
</script>

<svelte:head><title>Sign in the command line · Okane</title></svelte:head>

<PageChrome title="Command line sign-in" parent={{ label: "Settings", href: "/settings#s-cli" }} />

<div class="mx-auto w-full max-w-lg py-6 md:py-12">
  <Card.Root>
    <Card.Header class="gap-3">
      <span class="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-lg">
        <TerminalIcon class="size-5" />
      </span>
      <Card.Title class="text-lg">
        {#if done === "approved"}
          Signed in
        {:else if done === "denied"}
          Sign-in refused
        {:else if data.request}
          Allow the command line on {data.request.name}?
        {:else}
          Sign in the command line
        {/if}
      </Card.Title>
    </Card.Header>

    <Card.Content class="grid gap-5">
      {#if done === "approved"}
        <p class="text-muted-foreground flex items-start gap-2 text-sm leading-relaxed">
          <CheckIcon class="text-foreground mt-0.5 size-4 shrink-0" />
          Go back to the terminal. You can sign it out in Settings → Active sessions.
        </p>
        <div><Button href="/settings#s-sessions" variant="outline">Open Settings</Button></div>
      {:else if done === "denied"}
        <p class="text-muted-foreground flex items-start gap-2 text-sm leading-relaxed">
          <XIcon class="text-foreground mt-0.5 size-4 shrink-0" />
          Nothing was given access.
        </p>
      {:else if data.request}
        {@const request = data.request}
        <div class="grid gap-1.5">
          <p class="text-muted-foreground text-sm">Check that your terminal shows this code:</p>
          <p class="bg-muted/50 rounded-lg border py-3 text-center font-mono text-2xl font-semibold tracking-[0.2em]">
            {request.code}
          </p>
        </div>
        <p class="text-muted-foreground text-sm leading-relaxed">
          It will be able to read and change everything in your account for 30 days, until you sign it out. Only allow
          it if you just ran <span class="text-foreground font-mono">okane login</span> yourself. Never allow a code
          someone else sent you.
        </p>
        <form class="grid gap-5" onsubmit={approve}>
          {#await vault then v}
            {#if encrypted(v.mode)}
              <div class="grid gap-2">
                <Label for="cli-password">Your password</Label>
                <Input
                  id="cli-password"
                  type="password"
                  autocomplete="current-password"
                  required
                  bind:value={password}
                />
                <p class="text-muted-foreground text-xs leading-relaxed">
                  Unlocks your key here and sends it only to that terminal. The server can't read it.
                </p>
              </div>
            {/if}
          {:catch}
            <p class="text-destructive text-sm">Couldn't load your account. Reload the page.</p>
          {/await}
          {#if error}
            <p class="text-destructive flex items-start gap-1.5 text-sm" role="alert">
              <AlertCircleIcon class="mt-0.5 size-3.5 shrink-0" />
              {error}
            </p>
          {/if}
          <div class="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>{busy ? "Allowing…" : "Allow"}</Button>
            <Button type="button" variant="outline" disabled={busy} onclick={deny}>Refuse</Button>
          </div>
        </form>
      {:else}
        {#if data.code}
          <p class="text-destructive flex items-start gap-1.5 text-sm" role="alert">
            <AlertCircleIcon class="mt-0.5 size-3.5 shrink-0" />
            No sign-in is waiting for that code. It may have expired; run okane login again.
          </p>
        {/if}
        <p class="text-muted-foreground text-sm leading-relaxed">
          Run <span class="text-foreground font-mono">okane login</span> in a terminal. It opens this page with its code,
          or you can type the code here.
        </p>
        <form class="flex flex-wrap gap-3" onsubmit={lookUp}>
          <Input
            class="max-w-48 font-mono tracking-widest uppercase"
            placeholder="XXXX-XXXX"
            aria-label="Code from the terminal"
            autocomplete="off"
            required
            bind:value={typed}
          />
          <Button type="submit" variant="outline">Continue</Button>
        </form>
      {/if}
    </Card.Content>
  </Card.Root>
</div>
