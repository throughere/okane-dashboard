<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.ts";
  import * as Collapsible from "#lib/components/ui/collapsible/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Separator } from "#lib/components/ui/separator/index.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import AlertCircleIcon from "@lucide/svelte/icons/circle-alert";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import SmartphoneIcon from "@lucide/svelte/icons/smartphone";
  import TabletIcon from "@lucide/svelte/icons/tablet";
  import TerminalIcon from "@lucide/svelte/icons/terminal";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import { describeDevice, deviceKind } from "#lib/user-agent.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Encryption from "#lib/components/vault/encryption.svelte";
  import { keys, moveAccount, norm } from "#lib/client/keys.svelte.ts";
  import { api, Forbidden } from "#lib/client/api.ts";
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "$app/forms";
  import { refreshAll } from "$app/navigation";
  import {
    KDF_DEFAULTS,
    assertKdfFloor,
    b64u,
    deriveLogin,
    deriveMaster,
    fromB64u,
    randomSalt,
    unwrapSecret,
    vaultProof,
    wipe,
    wrapSecret,
  } from "#lib/crypto/index.ts";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import { Action } from "#lib/client/action.svelte.ts";
  import { setDateFormat } from "#lib/client/commands/index.ts";
  import { showDeviceDay, showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { DATE_FORMATS, formatDate } from "#lib/dates.ts";
  import { localDay } from "#lib/time.ts";
  import type { Snippet } from "svelte";
  import type { PageProps } from "./$types";

  let { data, form }: PageProps = $props();

  let pending = $state<string | null>(null);
  let armed = $state(false);
  let local = $state<{ section: string; error?: string; success?: string } | null>(null);
  let pw = $state({ current: "", next: "" });
  let deletePassword = $state("");
  let emailPassword = $state("");

  const feedback = (s: string) => (local ? (local.section === s ? local : null) : form?.section === s ? form : null);

  const submit = (section: string, clearOnSuccess = false): SubmitFunction => () => {
    local = null;
    pending = section;
    return async ({ update }) => {
      await update({ reset: clearOnSuccess });
      pending = null;
    };
  };

  const dates = new Action();
  const today = localDay(new Date());
  const dateOptions = DATE_FORMATS.map((f) => ({ value: f, label: formatDate(today, f), hint: f }));

  const nav = [
    { id: "s-profile", label: "Profile" },
    { id: "s-dates", label: "Date format" },
    { id: "s-email", label: "Email" },
    { id: "s-password", label: "Password" },
    { id: "s-encryption", label: "Encryption" },
    { id: "s-sessions", label: "Sessions" },
    { id: "s-cli", label: "Command line & AI" },
    { id: "s-danger", label: "Delete account" },
  ];

  const loginCommand = "node okane.mjs login";
  let copied = $state(false);
  const copyLogin = async () => {
    await navigator.clipboard.writeText(loginCommand);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  };

  let active = $state("s-profile");
  let pinnedUntil = 0;
  const pick = (id: string) => {
    active = id;
    pinnedUntil = Date.now() + 1200;
  };
  $effect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        if (Date.now() < pinnedUntil) return;
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (seen[0]) active = seen[0].target.id;
      },
      { rootMargin: "-56px 0px -60% 0px" },
    );
    for (const n of nav) {
      const el = document.getElementById(n.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  });

  async function loadVault() {
    const v = await api.vault.get();
    assertKdfFloor(v.kdf);
    return v;
  }

  async function keysFor(password: string, salt: Uint8Array, kdf: { m: number; t: number; p: number }) {
    const master = await deriveMaster(password, salt, kdf);
    try {
      return await deriveLogin(master);
    } finally {
      wipe(master);
    }
  }

  async function changePassword(e: SubmitEvent) {
    e.preventDefault();
    local = null;
    const { current, next } = pw;
    if (next.length < 8) return void (local = { section: "password", error: "New password must be at least 8 characters." });
    if (next === current) return void (local = { section: "password", error: "New password must be different." });
    pending = "password";
    try {
      const v = await loadVault();
      const old = await keysFor(current, fromB64u(v.salt), v.kdf);
      const salt = randomSalt();
      const fresh = await keysFor(next, salt, KDF_DEFAULTS);
      let wrappedPassword: string | null = null;
      let proof: string | undefined;
      if (v.wrappedPassword) {
        let secret: Uint8Array;
        try {
          secret = await unwrapSecret(v.wrappedPassword, old.passwordKek);
        } catch {
          throw new Error("Current password is incorrect.");
        }
        try {
          wrappedPassword = await wrapSecret(secret, fresh.passwordKek);
          proof = (await vaultProof(secret)).proof;
        } finally {
          wipe(secret);
        }
      }
      let out: Awaited<ReturnType<typeof api.vault.password>>;
      try {
        out = await api.vault.password({
          authKey: old.authKey,
          newAuthKey: fresh.authKey,
          salt: b64u(salt),
          kdf: KDF_DEFAULTS,
          wrappedPassword,
          ...(proof ? { vaultProof: proof } : {}),
        });
      } catch (err) {
        throw err instanceof Forbidden ? new Error("Current password is incorrect.") : err;
      }
      if (keys.remembered) await keys.remember(out.epoch).catch(() => keys.forget());
      pw = { current: "", next: "" };
      local = { section: "password", success: "Password changed and other devices signed out." };
      await refreshAll();
    } catch (err) {
      local = { section: "password", error: err instanceof Error ? err.message : "Could not change your password." };
    } finally {
      pending = null;
    }
  }

  const deleteAccount: SubmitFunction = async ({ formData, cancel }) => {
    local = null;
    pending = "danger";
    try {
      const v = await loadVault();
      const { authKey } = await keysFor(deletePassword, fromB64u(v.salt), v.kdf);
      formData.set("authKey", authKey);
    } catch (err) {
      local = { section: "danger", error: err instanceof Error ? err.message : "Could not delete your account." };
      pending = null;
      cancel();
      return;
    }
    return async ({ result, update }) => {
      if (result.type === "redirect") await keys.forget();
      await update();
      pending = null;
    };
  };

  const changeEmail: SubmitFunction = async ({ formData, cancel }) => {
    local = null;
    pending = "email";
    const from = data.user.email;
    const to = norm(String(formData.get("email") ?? ""));
    try {
      const v = await loadVault();
      const { authKey } = await keysFor(emailPassword, fromB64u(v.salt), v.kdf);
      formData.set("authKey", authKey);
    } catch (err) {
      local = { section: "email", error: err instanceof Error ? err.message : "Could not change your email." };
      pending = null;
      cancel();
      return;
    }
    return async ({ result, update }) => {
      if (result.type === "success") {
        moveAccount(from, to);
        emailPassword = "";
      }
      await update({ reset: result.type === "success" });
      pending = null;
    };
  };

  const signIn = $derived(
    data.providers.includes("credential") ? "Password" : data.providers.join(", ") || "—",
  );
</script>

<svelte:head><title>Settings · Okane</title></svelte:head>

<PageChrome
  title="Settings"
  help={{
    title: "Encryption",
    body: [
      "Standard: the server can read your records. Encrypted: this browser locks them first, so it can't.",
      "Your password never leaves the browser. Keep the recovery key safe: without it and the password, the data is gone.",
    ],
  }}
/>

{#snippet message(section: string)}
  {@const f = feedback(section)}
  {#if f?.error}
    <p class="text-destructive flex items-start gap-1.5 text-sm" role="alert">
      <AlertCircleIcon class="mt-0.5 size-3.5 shrink-0" />
      {f.error}
    </p>
  {:else if f?.success}
    <p class="text-muted-foreground flex items-start gap-1.5 text-sm" role="status">
      <CheckIcon class="mt-0.5 size-3.5 shrink-0" />
      {f.success}
    </p>
  {/if}
{/snippet}

{#snippet section(id: string, title: string, description: string, body: Snippet)}
  <section
    {id}
    class="grid scroll-mt-20 gap-x-16 gap-y-6 border-b py-10 last:border-b-0 lg:grid-cols-[18rem_minmax(0,1fr)]"
  >
    <div>
      <h2 class="text-base font-medium">{title}</h2>
      <p class="text-muted-foreground mt-1.5 text-sm leading-relaxed">{description}</p>
    </div>
    <div class="min-w-0">
      {@render body()}
    </div>
  </section>
{/snippet}

<div class="flex w-full max-w-[82rem] gap-12">
  <nav class="sticky top-20 -ml-3 hidden h-fit w-44 shrink-0 xl:block" aria-label="Settings sections">
    <p class="text-muted-foreground px-3 pb-2 text-xs font-medium tracking-wide uppercase">
      Settings
    </p>
    <ul class="grid gap-0.5">
      {#each nav as item (item.id)}
        <li>
          <a
            href="#{item.id}"
            aria-current={active === item.id ? "true" : undefined}
            onclick={() => pick(item.id)}
            class="block rounded-md px-3 py-1.5 text-sm transition-colors {active === item.id
              ? 'bg-accent text-foreground font-medium'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'}"
          >
            {item.label}
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="min-w-0 max-w-5xl flex-1">
    <Card.Root class="py-6">
      <Card.Content class="flex flex-wrap items-center gap-x-5 gap-y-4 px-6">
        <img
          src={data.user.image}
          alt=""
          class="bg-muted size-14 shrink-0 rounded-lg [image-rendering:pixelated]"
        />
        <div class="grid min-w-0 gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="truncate text-base font-semibold">{data.user.name}</span>
            {#if data.user.emailVerified}
              <Badge variant="secondary">Verified</Badge>
            {:else}
              <Badge variant="outline" class="text-muted-foreground">Unverified</Badge>
            {/if}
          </div>
          <span class="text-muted-foreground truncate text-sm">{data.user.email}</span>
        </div>

        <dl
          class="text-muted-foreground flex w-full flex-wrap items-center gap-x-6 gap-y-2 border-t pt-4 text-sm sm:ms-auto sm:w-auto sm:border-t-0 sm:border-l sm:ps-6 sm:pt-0"
        >
          <div class="flex items-center gap-2">
            <dt>Member since</dt>
            <dd class="text-foreground font-medium">
              {showDeviceDay(data.user.createdAt)}
            </dd>
          </div>
          <div class="flex items-center gap-2">
            <dt>Sign-in</dt>
            <dd class="text-foreground font-medium">{signIn}</dd>
          </div>
          <div class="flex items-center gap-2">
            <dt>Sessions</dt>
            <dd class="text-foreground font-medium">{data.sessionCount}</dd>
          </div>
        </dl>
      </Card.Content>
    </Card.Root>

    <div class="mt-4">
      {#snippet profileBody()}
        <form method="POST" action="?/profile" use:enhance={submit("profile")} class="grid gap-5">
          <div class="grid max-w-xl gap-2">
            <Label for="name">Display name</Label>
            <Input id="name" name="name" value={data.user.name} autocomplete="name" required />
          </div>
          {@render message("profile")}
          <div>
            <Button type="submit" disabled={pending === "profile"}>
              {pending === "profile" ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
      {/snippet}
      {@render section(
        "s-profile",
        "Profile",
        "The name shown across Okane and on anything you export.",
        profileBody,
      )}

      {#snippet datesBody()}
        <div class="grid max-w-sm gap-2">
          <Label for="date_format">Show dates as</Label>
          <AppSelect id="date_format" options={dateOptions} value={db.ledger.dateFormat} onchange={(v) => dates.run((l) => setDateFormat(l, v))} />
          {#if dates.error}
            <p class="text-destructive text-sm" role="alert">{dates.error}</p>
          {:else if dates.success}
            <p class="text-muted-foreground flex items-center gap-1.5 text-sm" role="status"><CheckIcon class="size-3.5" /> {dates.success}</p>
          {/if}
        </div>
      {/snippet}
      {@render section(
        "s-dates",
        "Date format",
        "How dates look everywhere in Okane, on all your devices.",
        datesBody,
      )}

      {#snippet emailBody()}
        <form method="POST" action="?/email" use:enhance={changeEmail} class="grid gap-5">
          <div class="grid max-w-xl gap-2">
            <Label for="email">New email address</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autocomplete="email"
              placeholder="new@address.com"
              required
            />
            <p class="text-muted-foreground text-xs">
              Currently <span class="text-foreground">{data.user.email}</span>.
              {#if !data.user.emailVerified}
                Unverified, so it switches at once.
              {/if}
            </p>
          </div>
          <div class="grid max-w-sm gap-2">
            <Label for="email_password">Current password</Label>
            <Input id="email_password" type="password" autocomplete="current-password" required bind:value={emailPassword} />
          </div>
          {@render message("email")}
          <div>
            <Button type="submit" disabled={pending === "email"}>
              {pending === "email" ? "Updating…" : "Change email"}
            </Button>
          </div>
        </form>
      {/snippet}
      {@render section(
        "s-email",
        "Email",
        "Used to sign in and to reach you about your account.",
        emailBody,
      )}

      {#snippet passwordBody()}
        <form onsubmit={changePassword} class="grid gap-5">
          <div class="grid max-w-sm gap-5 sm:max-w-xl sm:grid-cols-2">
            <div class="grid content-start gap-2">
              <Label for="current_password">Current password</Label>
              <Input
                id="current_password"
                type="password"
                autocomplete="current-password"
                required
                bind:value={pw.current}
              />
            </div>
            <div class="grid content-start gap-2">
              <Label for="new_password">New password</Label>
              <Input
                id="new_password"
                type="password"
                autocomplete="new-password"
                minlength={8}
                required
                bind:value={pw.next}
              />
              <p class="text-muted-foreground text-xs">At least 8 characters.</p>
            </div>
          </div>
          <p class="text-muted-foreground max-w-xl text-xs">
            Other devices are signed out. Your data stays as it is.
          </p>
          {@render message("password")}
          <div>
            <Button type="submit" disabled={pending === "password"}>
              {pending === "password" ? "Unlocking…" : "Change password"}
            </Button>
          </div>
        </form>
      {/snippet}
      {@render section(
        "s-password",
        "Password",
        "Choose something you don't use anywhere else.",
        passwordBody,
      )}

      {#snippet encryptionBody()}
        <Encryption email={data.user.email} />
      {/snippet}
      {@render section(
        "s-encryption",
        "Encryption",
        "Keep your finance data unreadable to anyone but you, including the server.",
        encryptionBody,
      )}

      {#snippet sessionsBody()}
        <div class="grid gap-5">
          <ul class="divide-y rounded-lg border">
            {#each data.sessions as s (s.id)}
              {@const kind = deviceKind(s.userAgent)}
              <li class="flex items-center gap-3 p-4">
                <span
                  class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md"
                >
                  {#if kind === "phone"}
                    <SmartphoneIcon class="size-4" />
                  {:else if kind === "tablet"}
                    <TabletIcon class="size-4" />
                  {:else if kind === "cli"}
                    <TerminalIcon class="size-4" />
                  {:else}
                    <MonitorIcon class="size-4" />
                  {/if}
                </span>
                <div class="grid min-w-0 gap-0.5">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="truncate text-sm font-medium">{describeDevice(s.userAgent)}</span>
                    {#if s.current}
                      <Badge variant="secondary">This device</Badge>
                    {/if}
                  </div>
                  <span class="text-muted-foreground truncate text-xs">
                    {s.ipAddress ?? "No IP recorded"} · since
                    {showDeviceTime(s.createdAt)}
                  </span>
                </div>
                {#if !s.current}
                  <form method="POST" action="?/revokeSession" use:enhance={submit("sessions")} class="ms-auto shrink-0">
                    <input type="hidden" name="id" value={s.id} />
                    <Button type="submit" variant="ghost" size="sm" disabled={pending === "sessions"}>Sign out</Button>
                  </form>
                {/if}
              </li>
            {/each}
          </ul>
          {@render message("sessions")}
          {#if data.sessionCount > 1}
            <form method="POST" action="?/revokeOthers" use:enhance={submit("sessions")}>
              <Button type="submit" variant="outline" disabled={pending === "sessions"}>
                {pending === "sessions" ? "Signing out…" : "Sign out other devices"}
              </Button>
            </form>
          {/if}
        </div>
      {/snippet}
      {@render section(
        "s-sessions",
        "Active sessions",
        "Devices currently signed in. Sign out anything you don't recognise.",
        sessionsBody,
      )}

      {#snippet cliBody()}
        <div class="grid gap-5">
          <ul class="divide-y rounded-lg border">
            <li class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <span
                class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md"
              >
                <SparklesIcon class="size-4" />
              </span>
              <div class="grid min-w-0 flex-1 basis-64 gap-0.5">
                <span class="text-sm font-medium">Skill for Claude</span>
                <span class="text-muted-foreground text-xs leading-relaxed">
                  Unzip it into <span class="font-mono">~/.claude/skills/</span>. Includes the command-line tool.
                </span>
              </div>
              <Button href="/api/cli/okane-skill.zip" download variant="outline" class="ms-13 shrink-0 sm:ms-0">
                <DownloadIcon />
                okane-skill.zip
              </Button>
            </li>
            <li class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <span
                class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md"
              >
                <TerminalIcon class="size-4" />
              </span>
              <div class="grid min-w-0 flex-1 basis-64 gap-0.5">
                <span class="text-sm font-medium">Command-line tool</span>
                <span class="text-muted-foreground text-xs leading-relaxed">
                  Needs Node 20 or newer. <span class="font-mono">node okane.mjs --help</span> lists the commands.
                </span>
              </div>
              <Button href="/api/cli/okane.mjs" download variant="outline" class="ms-13 shrink-0 sm:ms-0">
                <DownloadIcon />
                okane.mjs
              </Button>
            </li>
          </ul>
          <div class="grid gap-2">
            <p class="text-sm font-medium">Then sign in from your terminal</p>
            <div class="bg-muted/50 flex items-start gap-2 rounded-lg border py-2 ps-3 pe-2">
              <code class="min-w-0 flex-1 py-1 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">{loginCommand}</code>
              <Button variant="ghost" size="icon" class="size-7 shrink-0" onclick={copyLogin} aria-label="Copy command">
                {#if copied}<CheckIcon />{:else}<CopyIcon />{/if}
              </Button>
            </div>
            <p class="text-muted-foreground text-xs leading-relaxed">
              It opens this site, you allow it, and it stays signed in for 30 days. Sign it out under Active sessions.
            </p>
          </div>
        </div>
      {/snippet}
      {@render section(
        "s-cli",
        "Command line & AI",
        "Use Okane from a terminal or through an AI assistant. Works with encryption on.",
        cliBody,
      )}

      {#snippet dangerBody()}
        <div class="border-destructive/30 bg-destructive/5 rounded-lg border p-5">
          <Collapsible.Root bind:open={armed}>
            <div class="flex flex-wrap items-center justify-between gap-4">
              <p class="text-muted-foreground text-sm">
                You'll be asked for your password to confirm.
              </p>
              {#if !armed}
                <Collapsible.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant="outline"
                      class="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive shrink-0"
                    >
                      Delete account…
                    </Button>
                  {/snippet}
                </Collapsible.Trigger>
              {/if}
            </div>

            <Collapsible.Content>
              <Separator class="bg-destructive/20 my-5" />
              <form
                method="POST"
                action="?/deleteAccount"
                use:enhance={deleteAccount}
                class="grid gap-5"
              >
                <div class="grid max-w-sm gap-5 sm:max-w-xl sm:grid-cols-2">
                  <div class="grid content-start gap-2">
                    <Label for="delete_password">Confirm your password</Label>
                    <Input
                      id="delete_password"
                      type="password"
                      autocomplete="current-password"
                      required
                      bind:value={deletePassword}
                    />
                  </div>
                  <div class="grid content-start gap-2">
                    <Label for="confirm">Type <span class="font-mono">DELETE</span></Label>
                    <Input id="confirm" name="confirm" autocomplete="off" required />
                  </div>
                </div>
                {@render message("danger")}
                <div class="flex flex-wrap items-center gap-3">
                  <Button type="submit" variant="destructive" disabled={pending === "danger"}>
                    {pending === "danger" ? "Deleting…" : "Delete my account"}
                  </Button>
                  <Button type="button" variant="ghost" onclick={() => (armed = false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            </Collapsible.Content>
          </Collapsible.Root>
        </div>
      {/snippet}
      {@render section(
        "s-danger",
        "Delete account",
        "Permanently removes your account, sessions and sign-in methods. This cannot be undone.",
        dangerBody,
      )}
    </div>
  </div>
</div>
