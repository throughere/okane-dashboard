<script lang="ts">
  import { loginPath } from "#lib/next-path.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import KeyIcon from "@lucide/svelte/icons/key-round";
  import LockIcon from "@lucide/svelte/icons/lock";
  import LockOpenIcon from "@lucide/svelte/icons/lock-open";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import { goto } from "$app/navigation";
  import { onMount, type Snippet } from "svelte";
  import {
    newRecoveryKey,
    newVaultSecret,
    openVault,
    wipe,
  } from "#lib/crypto/index.ts";
  import { api, Forbidden, offline, Unauthorized, type State, type VaultInfo } from "#lib/client/api.ts";
  import { keys, KeyError } from "#lib/client/keys.svelte.ts";
  import { errorMessage } from "#lib/client/action.svelte.ts";
  import Popup from "#lib/components/app/popup.svelte";
  import Field from "#lib/components/app/field.svelte";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import { FormError, passwordRule } from "./form-error.svelte.ts";
  import { derive, vaultInfo } from "./session.ts";
  import { saved } from "#lib/client/saved.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import { GOAL, saveRecovery, startOpening, startSealing, unwrap, type Login } from "./switch.ts";
  import { migration } from "./migration.svelte.ts";
  import RecoveryKey from "./recovery-key.svelte";

  let { email }: { email: string } = $props();

  const ONLY_YOU = "Only you can read your data. Lose your password and your recovery key, and it’s gone.";

  type Flow = "on" | "off" | "rekey";

  const WORDS: Record<Flow, { title: string; button: string }> = {
    on: { title: "Turn on encryption", button: "Turn on encryption" },
    off: { title: "Turn off encryption?", button: "Turn off encryption" },
    rekey: { title: "New recovery key", button: "Use this key" },
  };

  let flow = $state<Flow>("on");
  let step = $state<"password" | "key">("password");
  let open = $state(false);
  let busy = $state(false);
  let password = $state("");
  let remember = $state(false);
  let confirm = $state("");
  let recovery = $state("");
  let replaces = $state(false);
  let info = $state.raw<VaultInfo | null>(null);

  const error = new FormError();
  let secret: Uint8Array | null = null;
  let creds: Login | null = null;

  const mode = $derived(keys.mode);
  const foreign = $derived(mode === "decrypting" && !keys.decrypting);
  const running = $derived(migration.running);
  const paused = $derived(!running && !foreign && (mode === "encrypting" || mode === "decrypting"));
  const noRecovery = $derived(!!info && !info.hasRecovery);
  const lastGroup = $derived(recovery.split("-").at(-1) ?? "");
  const confirmed = $derived(confirm.trim().toUpperCase() === lastGroup);
  const left = $derived(mode === "encrypting" ? migration.left("sealed") : mode === "decrypting" ? migration.left("readable") : 0);
  const pct = $derived(migration.total ? Math.min(100, Math.round((migration.done / migration.total) * 100)) : 0);

  function reset() {
    if (secret) wipe(secret);
    secret = null;
    creds = null;
    password = "";
    remember = false;
    confirm = "";
    recovery = "";
    step = "password";
  }

  onMount(() => {
    if (saved.encrypt && !keys.encrypted) start("on");
    saved.encrypt = false;
    vaultInfo()
      .then((v) => {
        info = v;
        keys.observe(v.mode);
      })
      .catch(() => undefined);
    return reset;
  });

  function start(f: Flow) {
    reset();
    error.clear();
    flow = f;
    open = true;
  }

  async function guard(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error.clear();
    try {
      await fn();
    } catch (e) {
      if (e instanceof Unauthorized) return void (await goto(loginPath(location)));
      const text = step === "key" && open && offline(e) ? "No internet. Keep this key and try again." : errorMessage(e);
      await error.show(text, /password/.test(text) ? "vault_password" : null);
    } finally {
      busy = false;
    }
  }

  async function check() {
    info = await vaultInfo();
    const login = await derive(password, info.salt, info.kdf);
    if (flow === "rekey") secret = await unwrap(info, login.passwordKek);
    else {
      await api.vault.check(login.authKey);
      if (info.mode === "encrypted" || info.mode === "decrypting") {
        const own = await unwrap(info, login.passwordKek);
        return enter(info, own);
      }
      secret ??= newVaultSecret();
    }
    creds = login;
    replaces = info.hasRecovery;
    recovery ||= newRecoveryKey();
    confirm = "";
    step = "key";
  }

  async function enter(v: VaultInfo, own: Uint8Array) {
    try {
      await keys.unlockWithKeys(await openVault(own));
    } finally {
      wipe(own);
    }
    keys.observe(v.mode);
    if (remember) await keys.remember(v.epoch).catch(() => undefined);
    info = v;
    open = false;
    if (v.mode !== "decrypting") await migrate("sealed");
  }

  async function turnOn() {
    if (!secret || !creds || !confirmed) return;
    const { info: v, secret: own } = await startSealing(api, creds, secret, recovery).catch((e) => {
      if (!(e instanceof Forbidden)) throw e;
      step = "password";
      password = "";
      creds = null;
      throw new KeyError("Wrong password. The recovery key stays the same.");
    });
    await enter(v, own);
  }

  async function saveKey() {
    if (!secret || !creds || !confirmed) return;
    info = await saveRecovery(api, creds, secret, recovery);
    if (keys.remembered) await keys.remember(info.epoch).catch(() => undefined);
    open = false;
    notice.say("Recovery key changed");
  }

  async function turnOff() {
    const before = await vaultInfo();
    keys.observe(before.mode);
    const v = await startOpening(api, await derive(password, before.salt, before.kdf), before);
    keys.observe(v.mode);
    info = v;
    if (v.mode === "standard") {
      open = false;
      if (!keys.downgrade) await done("readable");
      return;
    }
    if (v.mode !== "decrypting") throw new KeyError("Couldn’t turn encryption off. Try again.");
    keys.approveDecrypt();
    open = false;
    await migrate("readable");
  }

  async function migrate(to: State) {
    const v = await migration.run(to);
    if (!v) throw migration.error;
    info = v;
    if (v.mode === GOAL[to]) await done(to);
  }

  async function done(to: State) {
    if (to === "readable") await keys.forget();
    await migration.catchUp(to);
    notice.say(to === "readable" ? "Encryption is off" : "Encryption is on");
  }

  const next = (e: SubmitEvent) => {
    e.preventDefault();
    if (step === "password" && !error.check(passwordRule("vault_password", password))) return;
    return guard(flow === "off" ? turnOff : step === "password" ? check : flow === "on" ? turnOn : saveKey);
  };

  const resume = () => guard(() => migrate(mode === "decrypting" ? "readable" : "sealed"));
</script>

{#snippet row(Icon: typeof KeyIcon, name: string, line: string, action: Snippet, bad = false)}
  <li class="flex items-center gap-3 p-4 max-sm:flex-wrap max-sm:items-start">
    <span class="bg-muted text-muted-foreground grid size-9 shrink-0 place-items-center rounded-md"><Icon class="size-4" /></span>
    <div class="min-w-0 flex-1 max-sm:basis-[calc(100%-3rem)]">
      <p class="text-sm font-medium">{name}</p>
      <p class="text-xs text-pretty {bad ? 'text-destructive' : 'text-muted-foreground'}">{line}</p>
    </div>
    <div class="max-sm:ml-12">{@render action()}</div>
  </li>
{/snippet}

{#snippet turnOnButton()}<Button onclick={() => start("on")} aria-label="Turn on encryption">Turn on</Button>{/snippet}
{#snippet turnOffButton()}<Button variant="outline" disabled={busy} onclick={() => start("off")} aria-label="Turn off encryption">Turn off</Button>{/snippet}
{#snippet rekeyButton()}<Button variant={noRecovery ? "default" : "outline"} disabled={busy} onclick={() => start("rekey")}>New recovery key</Button>{/snippet}
{#snippet deviceButton()}
  {#if keys.remembered}
    <Button variant="outline" disabled={busy} onclick={() => guard(() => keys.forget())}>Forget this device</Button>
  {:else}
    <Button variant="outline" disabled={busy} onclick={() => guard(() => keys.remember())}>Remember this device</Button>
  {/if}
{/snippet}

<div class="rounded-xs border">
  {#if error.text && !open}<p class="text-destructive border-b px-4 py-2.5 text-sm" role="alert">{error.text}</p>{/if}
  {#if running}
    <div class="grid gap-2.5 p-4" role="status" aria-live="polite">
      <div class="flex items-baseline justify-between gap-4 text-sm">
        <span class="font-medium">{running === "sealed" ? "Encrypting your data" : "Turning encryption off"}</span>
        <span class="text-muted-foreground num">{formatNumber(migration.done)} of {formatNumber(migration.total)}</span>
      </div>
      <div class="bg-muted h-1.5 overflow-hidden rounded-full">
        <div class="bg-primary h-full rounded-full transition-[width] duration-300" style:width="{pct}%"></div>
      </div>
      <p class="text-muted-foreground text-xs">Keep this tab open</p>
    </div>
  {:else if foreign}
    <div class="grid justify-items-start gap-4 p-4">
      <p class="text-sm" role="alert">
        <span class="font-medium">Encryption is being turned off on another device.</span>
        <span class="text-muted-foreground">If that wasn’t you, sign out and open Okane on a device you trust.</span>
      </p>
      <Button variant="outline" onclick={() => start("off")}>Turn off encryption</Button>
    </div>
  {:else if paused}
    <div class="grid gap-4 p-4">
      <p class="text-sm">
        <span class="font-medium">{mode === "encrypting" ? "Turning encryption on is paused" : "Turning encryption off is paused"}</span>
        <span class="text-muted-foreground">· {formatNumber(left)} left</span>
      </p>
      <div class="flex flex-wrap gap-2">
        <Button onclick={resume} disabled={busy}>Continue</Button>
        {#if mode === "encrypting"}<Button variant="ghost" disabled={busy} onclick={() => start("off")}>Turn off encryption</Button>{/if}
      </div>
    </div>
  {:else if mode === "standard"}
    <ul>{@render row(LockOpenIcon, "Off", "Whoever runs this site can read your data", turnOnButton)}</ul>
  {:else}
    <ul class="divide-y">
      {@render row(LockIcon, "On", "Only you can read your data", turnOffButton)}
      {@render row(KeyIcon, "Recovery key", noRecovery ? "You have no recovery key. If you forget your password, your data is gone." : "The only way back in if you forget your password", rekeyButton, noRecovery)}
      {@render row(MonitorIcon, "This device", keys.remembered ? "Opens without a password" : "Asks for your password when you open Okane", deviceButton)}
    </ul>
  {/if}
</div>

<Popup
  bind:open
  {busy}
  title={step === "key" ? "Save your recovery key" : WORDS[flow].title}
  error={open ? error.text : null}
  onsubmit={next}
  onclosed={reset}
  interactOutsideBehavior={step === "key" ? "ignore" : "close"}
>
  {#if step === "password"}
    {#if flow === "on"}<p class="text-pretty">{ONLY_YOU}</p>{:else if flow === "off"}<p class="text-pretty">Whoever runs this site can read your data. Your recovery key stops working.</p>{/if}
    <Field label="Password" for="vault_password">
      <Input id="vault_password" type="password" autocomplete="current-password" aria-required="true" aria-invalid={error.field === "vault_password"} bind:value={password} oninput={() => error.clear()} />
    </Field>
    {#if flow === "on"}
      <Label class="flex items-center gap-2 text-sm font-normal">
        <Checkbox bind:checked={remember} />
        Remember this device
      </Label>
    {/if}
  {:else}
    <p class="text-pretty">{replaces ? "The old key stops working. You won’t see this one again." : "You need it if you forget your password. You won’t see it again."}</p>
    <RecoveryKey value={recovery} {email} />
    <Field label="Type {lastGroup} to confirm" for="vault_confirm">
      <Input id="vault_confirm" autocomplete="off" autocapitalize="characters" spellcheck={false} class="font-mono uppercase" bind:value={confirm} />
    </Field>
  {/if}
  {#snippet footer()}
    <Button variant="ghost" disabled={busy} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" variant={flow === "off" ? "destructive" : "default"} disabled={busy || (step === "key" && !confirmed)}>
      {flow !== "off" && step === "password" ? "Continue" : WORDS[flow].button}
    </Button>
  {/snippet}
</Popup>
