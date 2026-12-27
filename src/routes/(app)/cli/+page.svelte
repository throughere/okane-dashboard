<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Field from "#lib/components/app/field.svelte";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { KeyError } from "#lib/client/keys.svelte.ts";
  import { api } from "#lib/client/api.ts";
  import { FormError, passwordRule } from "#lib/components/vault/form-error.svelte.ts";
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
  let done = $state<"approved" | "denied" | null>(null);

  const error = new FormError();

  const vault = api.vault.get();
  const encrypted = (mode: string) => mode !== "standard";

  async function sealedKey(): Promise<{ epk?: string; sealed?: string }> {
    const v = await vault;
    if (!encrypted(v.mode)) return {};
    if (!v.wrappedPassword) throw new KeyError("Couldn’t load your data. Reload the page.");
    assertKdfFloor(v.kdf);
    const master = await deriveMaster(password, fromB64u(v.salt), v.kdf);
    let secret: Uint8Array;
    try {
      const login = await deriveLogin(master);
      try {
        secret = await unwrapSecret(v.wrappedPassword, login.passwordKek);
      } catch {
        throw new KeyError("Wrong password");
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
    if (!data.request || busy) return;
    busy = true;
    error.clear();
    try {
      if (encrypted((await vault).mode) && !error.check(passwordRule("cli-password", password))) return;
      await api.cli.approve({ code: data.request.code, ...(await sealedKey()) });
      done = "approved";
      password = "";
    } catch (err) {
      const text = errorMessage(err);
      await error.show(text, /password/.test(text) ? "cli-password" : null);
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
    if (error.check(["cli-code", typed.trim(), "Enter the code"])) goto(`/cli?code=${encodeURIComponent(typed.trim())}`, { replace: true });
  }
</script>

<svelte:head><title>Terminal · Okane</title></svelte:head>

<PageChrome title="Terminal" parent={{ label: "Settings", href: "/settings#s-terminal" }} />

{#snippet home()}
  <Card.Footer><Button href="/" class="w-full">Go to dashboard</Button></Card.Footer>
{/snippet}

<div class="touch-size m-auto w-full max-w-sm">
  {#if done}
    <Card.Root>
      <Card.Header>
        <Card.Title>{done === "approved" ? "Signed in" : "Sign-in refused"}</Card.Title>
        {#if done === "approved"}<Card.Description>Go back to the terminal.</Card.Description>{/if}
      </Card.Header>
      {@render home()}
    </Card.Root>
  {:else if data.request}
    <Card.Root>
      <Card.Header>
        <Card.Title class="text-balance">Allow the terminal on <span class="whitespace-nowrap">{data.request.name}</span>?</Card.Title>
        <Card.Description>It can read and change everything for 30 days. Allow it only if you ran the command yourself.</Card.Description>
      </Card.Header>
      <form onsubmit={approve} oninput={() => error.clear()} novalidate>
        <Card.Content class="grid gap-4">
          <div class="grid gap-1.5">
            <p class="text-sm leading-none font-medium">The terminal must show this code</p>
            <p class="bg-muted/50 rounded-xs border py-3 text-center font-mono text-2xl font-semibold tracking-[0.2em]">{data.request.code}</p>
          </div>
          {#await vault then v}
            {#if encrypted(v.mode)}
              <Field label="Password" for="cli-password">
                <Input id="cli-password" type="password" autocomplete="current-password" required aria-invalid={error.field === "cli-password"} bind:value={password} />
              </Field>
            {/if}
          {:catch}
            <p class="text-destructive text-sm" role="alert">Couldn’t load your data. Reload the page.</p>
          {/await}
          {#if error.text}<p class="text-destructive text-sm" role="alert">{error.text}</p>{/if}
        </Card.Content>
        <Card.Footer class="mt-6 grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onclick={deny}>Refuse</Button>
          <Button type="submit" disabled={busy}>Allow</Button>
        </Card.Footer>
      </form>
    </Card.Root>
  {:else}
    <Card.Root>
      <Card.Header>
        <Card.Title>Sign in from a terminal</Card.Title>
        <Card.Description>Run <span class="text-foreground font-mono whitespace-nowrap">node okane.mjs login</span> and type its code here.</Card.Description>
      </Card.Header>
      <form onsubmit={lookUp} oninput={() => error.clear()} novalidate>
        <Card.Content class="grid gap-4">
          <Field label="Code" for="cli-code">
            <Input id="cli-code" class="font-mono tracking-widest uppercase" autocomplete="off" autocapitalize="characters" spellcheck={false} required aria-invalid={error.field === "cli-code"} bind:value={typed} />
          </Field>
          {#if error.text || data.code}<p class="text-destructive text-sm" role="alert">{error.text ?? "This code has expired. Run the command again."}</p>{/if}
        </Card.Content>
        <Card.Footer class="mt-6"><Button type="submit" class="w-full">Continue</Button></Card.Footer>
      </form>
    </Card.Root>
  {/if}
</div>
