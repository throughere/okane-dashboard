<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { api, type VaultInfo } from "#lib/client/api.ts";
  import { keys, norm } from "#lib/client/keys.svelte.ts";
  import {
    KDF_DEFAULTS,
    assertKdfFloor,
    b64u,
    newRecoveryKey,
    openVault,
    parseRecoveryKey,
    proofHash,
    randomSalt,
    recoveryKeys,
    unwrapSecret,
    vaultProof,
    wipe,
    wrapSecret,
  } from "#lib/crypto/index.ts";
  import { derive, signIn } from "#lib/components/vault/session.ts";
  import RecoveryKey from "#lib/components/vault/recovery-key.svelte";

  const WRONG = "Email or recovery key is incorrect.";

  let stage = $state<"idle" | "checking" | "saving" | "signing" | "rekey" | "storing">("idle");
  let email = $state("");
  let recovery = $state("");
  let next = $state("");
  let remember = $state(false);
  let error = $state<string | null>(null);
  let fresh = $state("");
  let confirm = $state("");

  let secret: Uint8Array | null = null;
  let authKey = "";

  const lastGroup = $derived(fresh.split("-").at(-1) ?? "");
  const confirmed = $derived(confirm.trim().toUpperCase() === lastGroup);

  onMount(() => () => {
    if (secret) wipe(secret);
    secret = null;
  });

  async function finish(info: VaultInfo | null) {
    if (secret) wipe(secret);
    secret = null;
    authKey = "";
    fresh = "";
    confirm = "";
    if (remember && keys.vault) await keys.remember(info?.epoch).catch(() => undefined);
    await goto("/", { refreshAll: true });
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (stage !== "idle") return;
    error = null;
    if (next.length < 8) return void (error = "New password must be at least 8 characters.");
    const address = norm(email);
    let key: Uint8Array;
    try {
      key = parseRecoveryKey(recovery);
    } catch {
      return void (error = "A recovery key has 40 letters and digits, like ABCDE-12345-…");
    }
    stage = "checking";
    try {
      const r = await api.vault.recovery(address);
      assertKdfFloor(r.kdf);
      const { recoveryKek, recoveryProof } = await recoveryKeys(key);
      try {
        secret = await unwrapSecret(r.wrappedRecovery, recoveryKek);
      } catch {
        throw new Error(WRONG);
      }
      stage = "saving";
      const salt = randomSalt();
      const login = await derive(next, salt, KDF_DEFAULTS);
      await api.vault.recover({
        email: address,
        recoveryProof,
        newAuthKey: login.authKey,
        salt: b64u(salt),
        kdf: KDF_DEFAULTS,
        wrappedPassword: await wrapSecret(secret, login.passwordKek),
        vaultProof: (await vaultProof(secret)).proof,
      });
      stage = "signing";
      const userId = await signIn(address, login.authKey);
      authKey = login.authKey;
      next = "";
      recovery = "";
      await keys.init(userId, address);
      await keys.unlockWithKeys(await openVault(secret));
      const info = await api.vault.get();
      keys.observe(info.mode);
      if (info.mode === "standard" || !info.wrappedPassword) return void (await finish(info));
      fresh = newRecoveryKey();
      confirm = "";
      stage = "rekey";
    } catch (err) {
      if (secret) wipe(secret);
      secret = null;
      error = err instanceof Error && !err.message.startsWith("kdf") ? err.message : "Could not reset your password. Try again.";
      stage = "idle";
    } finally {
      wipe(key);
    }
  }

  async function store() {
    if (stage !== "rekey" || !confirmed || !secret) return;
    error = null;
    stage = "storing";
    try {
      const key = parseRecoveryKey(fresh);
      let rk: Awaited<ReturnType<typeof recoveryKeys>>;
      try {
        rk = await recoveryKeys(key);
      } finally {
        wipe(key);
      }
      const info = await api.vault.recoveryKey({
        authKey,
        wrappedRecovery: await wrapSecret(secret, rk.recoveryKek),
        recoveryProofHash: await proofHash(rk.recoveryProof),
        vaultProof: (await vaultProof(secret)).proof,
      });
      await finish(info);
    } catch (err) {
      error = err instanceof Error ? err.message : "Could not save the new recovery key. Try again.";
      stage = "rekey";
    }
  }
</script>

<svelte:head><title>Recover · Okane</title></svelte:head>

{#if stage === "rekey" || stage === "storing"}
  <Card.Root>
    <Card.Header>
      <Card.Title>Save your new recovery key</Card.Title>
      <Card.Description>
        Your password is reset and the old recovery key no longer works. Save this new one: Okane can't show it again.
      </Card.Description>
    </Card.Header>
    <Card.Content class="grid gap-4">
      <RecoveryKey value={fresh} email={norm(email)} />
      <div class="grid gap-2">
        <Label for="rekey_confirm">
          Type the last group, <span class="font-mono">{lastGroup}</span>, to confirm you saved it
        </Label>
        <Input id="rekey_confirm" autocomplete="off" spellcheck={false} class="font-mono uppercase" bind:value={confirm} />
      </div>
      {#if error}
        <p class="text-destructive text-sm" role="alert">{error}</p>
      {/if}
    </Card.Content>
    <Card.Footer class="mt-6 grid gap-4">
      <Button class="w-full" onclick={store} disabled={stage !== "rekey" || !confirmed}>
        {stage === "storing" ? "Saving…" : "Use this recovery key"}
      </Button>
    </Card.Footer>
  </Card.Root>
{:else}
  <Card.Root>
    <Card.Header>
      <Card.Title>Reset with your recovery key</Card.Title>
      <Card.Description>
        For accounts with encryption on. Your data stays, every device is signed out, and you get a new recovery key.
      </Card.Description>
    </Card.Header>
    <form onsubmit={submit}>
      <Card.Content class="grid gap-4">
        <div class="grid gap-2">
          <Label for="email">Email</Label>
          <Input id="email" type="email" autocomplete="email" required bind:value={email} />
        </div>
        <div class="grid gap-2">
          <Label for="recovery">Recovery key</Label>
          <Input
            id="recovery"
            autocomplete="off"
            spellcheck={false}
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
            class="font-mono text-[0.9375rem]"
            required
            bind:value={recovery}
          />
        </div>
        <div class="grid gap-2">
          <Label for="new_password">New password</Label>
          <Input id="new_password" type="password" autocomplete="new-password" minlength={8} required bind:value={next} />
          <p class="text-muted-foreground text-xs">At least 8 characters.</p>
        </div>
        <Label class="flex items-center gap-2 text-sm font-normal">
          <Checkbox bind:checked={remember} />
          Remember this device
        </Label>
        {#if error}
          <p class="text-destructive text-sm" role="alert">{error}</p>
        {/if}
      </Card.Content>
      <Card.Footer class="mt-6 grid gap-4">
        <Button type="submit" class="w-full" disabled={stage !== "idle"}>
          {stage === "checking" ? "Checking…" : stage === "saving" ? "Saving…" : stage === "signing" ? "Signing in…" : "Set new password"}
        </Button>
        <a href="/login" class="text-muted-foreground hover:text-foreground text-center text-sm"> Back to sign in </a>
      </Card.Footer>
    </form>
  </Card.Root>
{/if}
