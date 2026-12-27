<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { wantedPath } from "#lib/next-path.ts";
  import { onMount } from "svelte";
  import Field from "#lib/components/app/field.svelte";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import { BadRequest, api, type VaultInfo } from "#lib/client/api.ts";
  import { KeyError, keys, norm } from "#lib/client/keys.svelte.ts";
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
  import { FormError, emailRule, newPasswordRules } from "#lib/components/vault/form-error.svelte.ts";
  import { derive, signIn } from "#lib/components/vault/session.ts";
  import RecoveryKey from "#lib/components/vault/recovery-key.svelte";

  const WRONG = "Wrong email or recovery key";

  let stage = $state<"idle" | "working" | "rekey" | "storing">("idle");
  let email = $state("");
  let recovery = $state("");
  let next = $state("");
  let remember = $state(false);
  let fresh = $state("");
  let confirm = $state("");

  const error = new FormError();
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
    await goto(wantedPath(page.url), { refreshAll: true });
  }

  function typedKey() {
    try {
      return parseRecoveryKey(recovery);
    } catch {
      return null;
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (stage !== "idle") return;
    const address = norm(email);
    const key = typedKey();
    if (!error.check(emailRule("email", email), ["recovery", key, "Enter the recovery key, 40 letters and digits"], ...newPasswordRules("new_password", next)) || !key)
      return void (key && wipe(key));
    stage = "working";
    try {
      const r = await api.vault.recovery(address).catch((e) => {
        throw e instanceof BadRequest ? new KeyError("Enter a valid email") : e;
      });
      assertKdfFloor(r.kdf);
      const { recoveryKek, recoveryProof } = await recoveryKeys(key);
      try {
        secret = await unwrapSecret(r.wrappedRecovery, recoveryKek);
      } catch {
        throw new KeyError(WRONG);
      }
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
      stage = "idle";
      const text = errorMessage(err);
      await error.show(text, text === WRONG ? "recovery" : /email/.test(text) ? "email" : null);
    } finally {
      wipe(key);
    }
  }

  const enterSends = (e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.currentTarget.form?.requestSubmit();
  };

  async function store(e: SubmitEvent) {
    e.preventDefault();
    if (stage !== "rekey" || !confirmed || !secret) return;
    error.clear();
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
      stage = "rekey";
      await error.show(errorMessage(err));
    }
  }
</script>

<svelte:head><title>Forgot password · Okane</title></svelte:head>

{#if stage === "rekey" || stage === "storing"}
  <Card.Root>
    <Card.Header>
      <Card.Title><h1>Save your recovery key</h1></Card.Title>
      <Card.Description class="text-pretty">Password changed. The old key stops working. You won’t see this one again.</Card.Description>
    </Card.Header>
    <form onsubmit={store}>
      <Card.Content class="grid gap-4">
        <RecoveryKey value={fresh} email={norm(email)} />
        <Field label="Type {lastGroup} to confirm" for="rekey_confirm">
          <Input id="rekey_confirm" autocomplete="off" autocapitalize="characters" spellcheck={false} class="font-mono uppercase" bind:value={confirm} />
        </Field>
      </Card.Content>
      <Card.Footer class="mt-6 flex-col gap-3">
        <Button type="submit" class="w-full" disabled={stage !== "rekey" || !confirmed}>Use this key</Button>
        {#if error.text}<p class="text-destructive w-full text-sm" role="alert">{error.text}</p>{/if}
      </Card.Footer>
    </form>
  </Card.Root>
{:else}
  <Card.Root>
    <Card.Header>
      <Card.Title><h1>Forgot password</h1></Card.Title>
      <Card.Description>Works only if you turned encryption on.</Card.Description>
    </Card.Header>
    <form onsubmit={submit} oninput={() => error.clear()} novalidate>
      <Card.Content class="grid gap-4">
        <Field label="Email" for="email">
          <!-- svelte-ignore a11y_autofocus -->
          <Input id="email" type="email" autocomplete="email" required autofocus aria-invalid={error.field === "email"} bind:value={email} />
        </Field>
        <Field label="Recovery key" for="recovery">
          <Textarea id="recovery" rows={2} autocomplete="off" autocapitalize="characters" spellcheck={false} class="resize-none font-mono text-[0.9375rem]" required aria-invalid={error.field === "recovery"} bind:value={recovery} onkeydown={enterSends} />
        </Field>
        <Field label="New password" for="new_password" hint="At least 8 characters">
          <Input id="new_password" type="password" autocomplete="new-password" required aria-invalid={error.field === "new_password"} bind:value={next} />
        </Field>
        <Label class="flex items-center gap-2 text-sm font-normal">
          <Checkbox bind:checked={remember} />
          Remember this device
        </Label>
      </Card.Content>
      <Card.Footer class="mt-6 flex-col gap-3">
        <Button type="submit" class="w-full" disabled={stage !== "idle"}>Set new password</Button>
        {#if error.text}<p class="text-destructive w-full text-sm" role="alert">{error.text}</p>{/if}
      </Card.Footer>
    </form>
  </Card.Root>
  <div class="flex px-4 text-sm">
    <a href="/login{page.url.search}{page.url.hash}" class="text-muted-foreground hover:text-foreground -mx-2 rounded-md px-2 py-2">Sign in</a>
  </div>
{/if}
