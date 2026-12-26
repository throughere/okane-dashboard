<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import AlertCircleIcon from "@lucide/svelte/icons/circle-alert";
  import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import {
    newRecoveryKey,
    newVaultSecret,
    openVault,
    parseRecoveryKey,
    proofHash,
    recoveryKeys,
    unwrapSecret,
    vaultProof,
    wipe,
    wrapSecret,
  } from "#lib/crypto/index.ts";
  import { api, ApiError, Forbidden, Unauthorized, type VaultInfo } from "#lib/client/api.ts";
  import { keys, KeyError } from "#lib/client/keys.svelte.ts";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { derive, vaultInfo } from "./session.ts";
  import { migration } from "./migration.svelte.ts";
  import RecoveryKey from "./recovery-key.svelte";

  let { email }: { email: string } = $props();

  type Step = "idle" | "password" | "key" | "off" | "done" | "rekey-password" | "rekey";

  let step = $state<Step>("idle");
  let busy = $state(false);
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let password = $state("");
  let confirm = $state("");
  let recovery = $state("");
  let info = $state.raw<VaultInfo | null>(null);

  let secret: Uint8Array | null = null;
  let creds: { authKey: string; passwordKek: CryptoKey } | null = null;

  const mode = $derived(keys.mode);
  const foreign = $derived(mode === "decrypting" && !keys.decrypting);
  const running = $derived(migration.running);
  const lastGroup = $derived(recovery.split("-").at(-1) ?? "");
  const confirmed = $derived(confirm.trim().toUpperCase() === lastGroup);
  const left = $derived(mode === "encrypting" ? migration.left("sealed") : mode === "decrypting" ? migration.left("readable") : 0);
  const pct = $derived(migration.total ? Math.min(100, Math.round((migration.done / migration.total) * 100)) : 0);
  const n = (x: number) => x.toLocaleString("en-US");

  onMount(() => {
    vaultInfo()
      .then((v) => {
        info = v;
        keys.observe(v.mode);
      })
      .catch(() => undefined);
    return () => {
      if (secret) wipe(secret);
      secret = null;
      creds = null;
    };
  });

  async function message(e: unknown): Promise<string> {
    if (e instanceof Unauthorized) {
      await goto("/login");
      return "";
    }
    if (e instanceof Forbidden) return "Password is incorrect.";
    if (e instanceof ApiError || e instanceof KeyError) return e.message;
    return errorMessage(e);
  }

  function reset() {
    if (secret) wipe(secret);
    secret = null;
    creds = null;
    password = "";
    confirm = "";
    recovery = "";
    error = null;
    step = "idle";
  }

  async function guard(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = null;
    notice = null;
    try {
      await fn();
    } catch (e) {
      error = await message(e);
    } finally {
      busy = false;
    }
  }

  const checkPassword = (e: SubmitEvent) => {
    e.preventDefault();
    return guard(async () => {
      info = await vaultInfo();
      creds = await derive(password, info.salt, info.kdf);
      if (!secret) {
        secret = newVaultSecret();
        recovery = newRecoveryKey();
        confirm = "";
      }
      step = "key";
    });
  };

  const turnOn = () =>
    guard(async () => {
      if (!secret || !creds || !info || !confirmed) return;
      const key = parseRecoveryKey(recovery);
      let rk: Awaited<ReturnType<typeof recoveryKeys>>;
      try {
        rk = await recoveryKeys(key);
      } finally {
        wipe(key);
      }
      const vault = await openVault(secret);
      let v: VaultInfo;
      try {
        v = await api.vault.encrypt({
          authKey: creds.authKey,
          wrappedPassword: await wrapSecret(secret, creds.passwordKek),
          wrappedRecovery: await wrapSecret(secret, rk.recoveryKek),
          recoveryProofHash: await proofHash(rk.recoveryProof),
          vaultProofHash: (await vaultProof(secret)).hash,
        });
      } catch (e) {
        if (e instanceof Forbidden) {
          step = "password";
          password = "";
          creds = null;
          throw new KeyError("Password is incorrect. Enter it again; your recovery key stays the same.");
        }
        throw e;
      }
      await keys.unlockWithKeys(vault);
      keys.observe(v.mode);
      info = v;
      reset();
      await migrate("sealed");
    });

  async function migrate(to: "sealed" | "readable") {
    error = null;
    const v = await migration.run(to);
    if (!v) {
      error = await message(migration.error);
      return;
    }
    info = v;
    if (to === "readable") {
      await keys.forget();
      notice = "Encryption is off. Your data is stored readable again.";
      step = "idle";
    } else {
      step = "done";
    }
  }

  const checkRekey = (e: SubmitEvent) => {
    e.preventDefault();
    return guard(async () => {
      info = await vaultInfo();
      if (!info.wrappedPassword) throw new KeyError("Encryption is not on.");
      creds = await derive(password, info.salt, info.kdf);
      try {
        secret = await unwrapSecret(info.wrappedPassword, creds.passwordKek);
      } catch {
        creds = null;
        throw new KeyError("Password is incorrect.");
      }
      recovery = newRecoveryKey();
      confirm = "";
      step = "rekey";
    });
  };

  const saveRekey = () =>
    guard(async () => {
      if (!secret || !creds || !info || !confirmed) return;
      const key = parseRecoveryKey(recovery);
      let rk: Awaited<ReturnType<typeof recoveryKeys>>;
      try {
        rk = await recoveryKeys(key);
      } finally {
        wipe(key);
      }
      info = await api.vault.recoveryKey({
        authKey: creds.authKey,
        wrappedRecovery: await wrapSecret(secret, rk.recoveryKek),
        recoveryProofHash: await proofHash(rk.recoveryProof),
        vaultProof: (await vaultProof(secret)).proof,
      });
      if (keys.remembered) await keys.remember(info.epoch).catch(() => undefined);
      reset();
      notice = "New recovery key saved. The old one no longer works.";
    });

  const resume = () =>
    guard(async () => {
      if (mode === "decrypting") {
        if (!keys.decrypting) return void (step = "off");
        return migrate("readable");
      }
      return migrate("sealed");
    });

  const turnOff = (e: SubmitEvent) => {
    e.preventDefault();
    return guard(async () => {
      const v = await vaultInfo();
      keys.observe(v.mode);
      if (!v.wrappedPassword) throw new KeyError("Encryption is already off.");
      const c = await derive(password, v.salt, v.kdf);
      let s: Uint8Array;
      try {
        s = await unwrapSecret(v.wrappedPassword, c.passwordKek);
      } catch {
        throw new KeyError("Password is incorrect.");
      }
      let proof: string;
      try {
        proof = (await vaultProof(s)).proof;
      } finally {
        wipe(s);
      }
      const next = v.mode === "decrypting" ? v : await api.vault.decrypt({ authKey: c.authKey, vaultProof: proof });
      keys.observe(next.mode);
      info = next;
      if (next.mode !== "decrypting") throw new KeyError("The server did not start turning encryption off. Nothing was changed.");
      keys.approveDecrypt();
      password = "";
      step = "idle";
      await migrate("readable");
    });
  };

  const remember = () =>
    guard(async () => {
      await keys.remember();
      notice = "This device is remembered.";
    });

  const forget = () =>
    guard(async () => {
      await keys.forget();
    });
</script>

{#snippet feedback()}
  {#if error}
    <p class="text-destructive flex items-start gap-1.5 text-sm" role="alert">
      <AlertCircleIcon class="mt-0.5 size-3.5 shrink-0" />
      {error}
    </p>
  {:else if notice}
    <p class="text-muted-foreground flex items-start gap-1.5 text-sm" role="status">
      <CheckIcon class="mt-0.5 size-3.5 shrink-0" />
      {notice}
    </p>
  {/if}
{/snippet}

{#snippet progress(label: string)}
  <div class="grid max-w-xl gap-2" role="status" aria-live="polite">
    <div class="flex items-baseline justify-between gap-4 text-sm">
      <span class="font-medium">{label}</span>
      <span class="text-muted-foreground tabular-nums">
        {n(migration.done)} of {n(migration.total)}
      </span>
    </div>
    <div class="bg-muted h-1.5 overflow-hidden rounded-full">
      <div class="bg-foreground/70 h-full rounded-full transition-[width] duration-300" style:width="{pct}%"></div>
    </div>
    <p class="text-muted-foreground text-xs">Keep this tab open. If it closes, you can continue from here later.</p>
  </div>
{/snippet}

{#snippet passwordField(id: string, label: string)}
  <div class="grid max-w-sm gap-2">
    <Label for={id}>{label}</Label>
    <!-- svelte-ignore a11y_autofocus -->
    <Input {id} type="password" autocomplete="current-password" required autofocus bind:value={password} />
  </div>
{/snippet}

<div class="grid gap-5">
  {#if running}
    {@render progress(running === "sealed" ? "Encrypting your data" : "Turning encryption off")}
  {:else if foreign}
    <div class="grid max-w-xl gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm" role="alert">
      <span class="font-medium">The server says encryption is being turned off for this account</span>
      <span class="text-muted-foreground">
        Not by this browser. If you continue, the server can read all your data and your recovery key stops working. If you didn't do this
        on another device, sign out and check your account from a device you trust.
      </span>
    </div>
  {:else if mode === "encrypting" || mode === "decrypting"}
    <div class="flex max-w-xl flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
      <div class="grid gap-0.5 text-sm">
        <span class="font-medium">
          {mode === "encrypting" ? "Encryption paused" : "Turning off paused"} · {n(left)} left
        </span>
        <span class="text-muted-foreground">
          {mode === "encrypting" ? "Okane works as usual meanwhile; new changes are already encrypted." : "Okane works as usual meanwhile."}
        </span>
      </div>
      <Button onclick={resume} disabled={busy}>Continue</Button>
    </div>
    {#if mode === "encrypting" && step !== "off"}
      <div>
        <Button variant="ghost" class="text-muted-foreground" onclick={() => ((step = "off"), (error = null))}>
          Turn encryption off instead…
        </Button>
      </div>
    {/if}
  {:else if mode === "standard"}
    {#if step === "idle"}
      <p class="text-muted-foreground max-w-xl text-sm leading-relaxed">
        This browser locks your records before saving them, so the server can't read them. If you lose both your password and your recovery
        key, nobody can get them back.
      </p>
      <div>
        <Button onclick={() => ((step = "password"), (error = null), (notice = null))}>Turn on encryption</Button>
      </div>
    {:else if step === "password"}
      <form onsubmit={checkPassword} class="grid gap-5">
        {@render passwordField("enc_password", "Confirm your password")}
        {@render feedback()}
        <div class="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? "Checking…" : "Continue"}
          </Button>
          <Button type="button" variant="ghost" onclick={reset}>Cancel</Button>
        </div>
      </form>
    {:else if step === "key"}
      <div class="grid gap-5">
        <div class="grid max-w-xl gap-1.5">
          <p class="text-sm font-medium">Save your recovery key</p>
          <p class="text-muted-foreground text-sm">
            The only way back in if you forget your password. Okane can't show it again, so keep it somewhere safe.
          </p>
        </div>
        <RecoveryKey value={recovery} {email} />
        <div class="grid max-w-sm gap-2">
          <Label for="enc_confirm">
            Type the last group, <span class="font-mono">{lastGroup}</span>, to confirm you saved it
          </Label>
          <Input id="enc_confirm" autocomplete="off" spellcheck={false} class="font-mono uppercase" bind:value={confirm} />
        </div>
        {@render feedback()}
        <div class="flex flex-wrap items-center gap-3">
          <Button onclick={turnOn} disabled={busy || !confirmed}>
            {busy ? "Turning on…" : "Turn on encryption"}
          </Button>
          <Button type="button" variant="ghost" onclick={reset}>Cancel</Button>
        </div>
      </div>
    {/if}
  {:else}
    <dl class="grid max-w-xl divide-y rounded-lg border text-sm">
      <div class="flex flex-wrap items-center justify-between gap-3 p-4">
        <dt class="grid gap-0.5">
          <span class="font-medium">Status</span>
          <span class="text-muted-foreground"> Your data is encrypted in this browser before it's saved. </span>
        </dt>
        <dd>
          <Badge variant="secondary" class="gap-1">
            <ShieldCheckIcon class="size-3" />On
          </Badge>
        </dd>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3 p-4">
        <dt class="grid gap-0.5">
          <span class="font-medium">Recovery key</span>
          <span class="text-muted-foreground">
            {info && !info.hasRecovery
              ? "No recovery key is set."
              : "Okane can't show it again. If you lost it, make a new one; the old one stops working."}
          </span>
        </dt>
        <dd>
          <Button variant="outline" size="sm" disabled={busy} onclick={() => ((step = "rekey-password"), (error = null), (notice = null))}>
            New recovery key…
          </Button>
        </dd>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-3 p-4">
        <dt class="grid gap-0.5">
          <span class="font-medium">This device</span>
          <span class="text-muted-foreground">
            {keys.remembered
              ? "Remembered: Okane opens here without asking for your password."
              : "Okane asks for your password each time you open it here."}
          </span>
        </dt>
        <dd>
          {#if keys.remembered}
            <Button variant="outline" size="sm" onclick={forget} disabled={busy}>Forget this device</Button>
          {:else}
            <Button variant="outline" size="sm" onclick={remember} disabled={busy}>Remember this device</Button>
          {/if}
        </dd>
      </div>
    </dl>
    {#if step === "rekey-password"}
      <form onsubmit={checkRekey} class="grid gap-5 rounded-lg border p-5">
        {@render passwordField("rekey_password", "Confirm your password")}
        {@render feedback()}
        <div class="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>{busy ? "Checking…" : "Continue"}</Button>
          <Button type="button" variant="ghost" onclick={reset}>Cancel</Button>
        </div>
      </form>
    {:else if step === "rekey"}
      <div class="grid gap-5 rounded-lg border p-5">
        <div class="grid max-w-xl gap-1.5">
          <p class="text-sm font-medium">Save your new recovery key</p>
          <p class="text-muted-foreground text-sm">Once you confirm, the old recovery key stops working.</p>
        </div>
        <RecoveryKey value={recovery} {email} />
        <div class="grid max-w-sm gap-2">
          <Label for="rekey_confirm">
            Type the last group, <span class="font-mono">{lastGroup}</span>, to confirm you saved it
          </Label>
          <Input id="rekey_confirm" autocomplete="off" spellcheck={false} class="font-mono uppercase" bind:value={confirm} />
        </div>
        {@render feedback()}
        <div class="flex flex-wrap items-center gap-3">
          <Button onclick={saveRekey} disabled={busy || !confirmed}>{busy ? "Saving…" : "Use this recovery key"}</Button>
          <Button type="button" variant="ghost" onclick={reset}>Cancel</Button>
        </div>
      </div>
    {/if}
    {#if step === "done"}
      <p class="text-muted-foreground flex items-start gap-1.5 text-sm" role="status">
        <CheckIcon class="mt-0.5 size-3.5 shrink-0" />
        Encryption is on. Everything you saved before is encrypted now.
      </p>
    {/if}
    {#if step !== "off" && step !== "rekey-password" && step !== "rekey"}
      {@render feedback()}
      <div>
        <Button variant="ghost" class="text-muted-foreground" onclick={() => ((step = "off"), (error = null), (notice = null))}>
          Turn off encryption…
        </Button>
      </div>
    {/if}
  {/if}

  {#if !running && (foreign || (step === "off" && (mode === "encrypted" || mode === "encrypting")))}
    <form onsubmit={turnOff} class="grid gap-5 rounded-lg border p-5">
      <p class="text-muted-foreground max-w-xl text-sm">
        {foreign
          ? "Confirm your password to finish. The server can read your data after that."
          : "The server will be able to read your data, and your recovery key stops working."}
      </p>
      {@render passwordField("dec_password", "Confirm your password")}
      {@render feedback()}
      <div class="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" disabled={busy}>
          {busy ? "Checking…" : foreign ? "Continue turning off" : "Turn off encryption"}
        </Button>
        {#if !foreign}<Button type="button" variant="ghost" onclick={reset}>Cancel</Button>{/if}
      </div>
    </form>
  {:else if mode !== "standard" && (running || mode === "encrypting" || mode === "decrypting")}
    {@render feedback()}
  {:else if mode === "standard" && step === "idle"}
    {@render feedback()}
  {/if}
</div>
