<script lang="ts">
  import { loginPath } from "#lib/next-path.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import SmartphoneIcon from "@lucide/svelte/icons/smartphone";
  import TabletIcon from "@lucide/svelte/icons/tablet";
  import TerminalIcon from "@lucide/svelte/icons/terminal";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import DownloadIcon from "@lucide/svelte/icons/download";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import { describeDevice, deviceKind } from "#lib/user-agent.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Encryption from "#lib/components/vault/encryption.svelte";
  import { FormError, emailRule, nameRule, newPasswordRules, passwordRule } from "#lib/components/vault/form-error.svelte.ts";
  import { derive, vaultInfo } from "#lib/components/vault/session.ts";
  import { KeyError, keys, moveAccount, norm } from "#lib/client/keys.svelte.ts";
  import { api, Unauthorized } from "#lib/client/api.ts";
  import { enhance } from "$app/forms";
  import type { SubmitFunction } from "$app/forms";
  import { goto, refreshAll } from "$app/navigation";
  import { KDF_DEFAULTS, b64u, randomSalt, unwrapSecret, vaultProof, wipe, wrapSecret } from "#lib/crypto/index.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import CountryPicker from "#lib/components/app/country-picker.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import { Action, errorMessage } from "#lib/client/action.svelte.ts";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import { ignoreRegular, restoreRegular, setSettings } from "#lib/client/commands/index.ts";
  import { showDeviceDay, showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { formatMoney } from "#lib/currency.ts";
  import { DATE_FORMATS, formatDate, WEEK_STARTS, weekdayName } from "#lib/dates.ts";
  import { pages } from "#lib/engine/index.ts";
  import { listRegular } from "#lib/engine/regular.ts";
  import { initials } from "#lib/initials.ts";
  import { NUMBER_FORMATS } from "#lib/numbers.ts";
  import { localDay } from "#lib/time.ts";
  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import { untrack, type Snippet } from "svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  type Form = "profile" | "email" | "password" | "devices" | "delete";

  let pending = $state<Form | null>(null);
  let shown = $state<Form | null>(null);
  const saved = $derived(data.user.name);
  let name = $derived(saved);
  let email = $state({ next: "", password: "" });
  let pw = $state({ current: "", next: "", repeat: "" });
  let deleting = $state({ open: false, password: "" });

  const error = new FormError();
  const problem = (form: Form) => (shown === form ? error.text : null);

  const PASSWORD_FIELD: Partial<Record<Form, string>> = { email: "email_password", password: "current_password", delete: "delete_password" };

  function check(form: Form, ...rules: Parameters<FormError["check"]>) {
    shown = form;
    return error.check(...rules);
  }

  function refuse(form: Form, text: string) {
    shown = form;
    const field = /password$/i.test(text) ? PASSWORD_FIELD[form] : form === "email" && /email|exists/i.test(text) ? "email" : null;
    return error.show(text, field);
  }

  async function failed(form: Form, e: unknown) {
    if (e instanceof Unauthorized) return void (await goto(loginPath(location)));
    await refuse(form, errorMessage(e));
  }

  const withPassword = async (form: FormData, password: string) => {
    const v = await vaultInfo();
    form.set("authKey", (await derive(password, v.salt, v.kdf)).authKey);
  };

  const send =
    (id: Form, opts: { rules?: () => Parameters<FormError["check"]>; before?: (form: FormData) => Promise<unknown>; done?: () => unknown; said?: string } = {}): SubmitFunction =>
    async ({ formData, cancel }) => {
      if (pending || !check(id, ...(opts.rules?.() ?? []))) return cancel();
      pending = id;
      try {
        await opts.before?.(formData);
      } catch (e) {
        pending = null;
        await failed(id, e);
        return cancel();
      }
      return async ({ result, update }) => {
        if (result.type === "success" || result.type === "redirect") {
          await opts.done?.();
          await (result.type === "success" ? refreshAll() : update({ reset: false }));
          if (opts.said && result.type === "success") notice.say(opts.said);
        }
        pending = null;
        if (result.type === "failure") await refuse(id, String(result.data?.error));
        else if (result.type === "error") await refuse(id, navigator.onLine ? "Something went wrong. Try again." : "No internet. Try again.");
      };
    };

  const saveProfile = send("profile", {
    rules: () => [nameRule("name", name)],
    said: "Saved",
  });

  const changeEmail = send("email", {
    rules: () => [emailRule("email", email.next), passwordRule("email_password", email.password)],
    before: (form) => withPassword(form, email.password),
    done: () => {
      moveAccount(data.user.email, norm(email.next));
      email = { next: "", password: "" };
    },
    said: "Email changed",
  });

  const deleteAccount = send("delete", {
    rules: () => [passwordRule("delete_password", deleting.password)],
    before: (form) => withPassword(form, deleting.password),
    done: () => keys.forget(),
  });

  async function changePassword(e: SubmitEvent) {
    e.preventDefault();
    const { current, next, repeat } = pw;
    if (
      pending ||
      !check("password", passwordRule("current_password", current), ...newPasswordRules("new_password", next), ["new_password", next !== current, "Choose a different password"], ["repeat_password", next === repeat, "The passwords don’t match"])
    )
      return;
    pending = "password";
    try {
      const v = await vaultInfo();
      const old = await derive(current, v.salt, v.kdf);
      const salt = randomSalt();
      const fresh = await derive(next, salt, KDF_DEFAULTS);
      let wrappedPassword: string | null = null;
      let proof: string | undefined;
      if (v.wrappedPassword) {
        const secret = await unwrapSecret(v.wrappedPassword, old.passwordKek).catch(() => {
          throw new KeyError("Wrong password");
        });
        try {
          wrappedPassword = await wrapSecret(secret, fresh.passwordKek);
          proof = (await vaultProof(secret)).proof;
        } finally {
          wipe(secret);
        }
      }
      const out = await api.vault.password({
        authKey: old.authKey,
        newAuthKey: fresh.authKey,
        salt: b64u(salt),
        kdf: KDF_DEFAULTS,
        wrappedPassword,
        ...(proof ? { vaultProof: proof } : {}),
      });
      if (keys.remembered) await keys.remember(out.epoch).catch(() => keys.forget());
      pw = { current: "", next: "", repeat: "" };
      notice.say("Password changed");
      await refreshAll();
      pending = null;
    } catch (err) {
      pending = null;
      await failed("password", err);
    }
  }

  function askDelete() {
    error.clear();
    deleting = { open: true, password: "" };
  }

  const example = `${localDay(new Date()).slice(0, 4)}-12-31`;
  const dateOptions = DATE_FORMATS.map((f) => ({ value: f, label: formatDate(example, f) }));
  const numberOptions = NUMBER_FORMATS.map((f) => ({ value: f, label: f }));
  const weekOptions = WEEK_STARTS.map((d) => ({ value: String(d), label: weekdayName(d) }));

  const chosen = new Action(true);

  const ignoring = new Action();
  const regular = $derived(listRegular(db.ledger, db.ledger.currency));
  const payees = $derived([...new Set([...regular.items.map((r) => r.payee), ...regular.free])].filter((p) => !regular.ignored.some((i) => i.payee === p && i.amount == null)));
  let payee = $state("");

  async function ignore(e: SubmitEvent) {
    e.preventDefault();
    if (await ignoring.run((l) => ignoreRegular(l, { payee, amount: null, currency: null }))) payee = "";
  }

  const nav = [
    { id: "s-profile", label: "Profile" },
    { id: "s-currency", label: "Country and currency" },
    { id: "s-formats", label: "Formats" },
    { id: "s-ignored", label: "Ignored payments" },
    { id: "s-email", label: "Email" },
    { id: "s-password", label: "Password" },
    { id: "s-encryption", label: "Encryption" },
    { id: "s-devices", label: "Devices" },
    { id: "s-terminal", label: "Terminal" },
    { id: "s-delete", label: "Delete account" },
  ];

  let active = $state(nav.find((n) => `#${n.id}` === location.hash)?.id ?? nav[0].id);
  let heldUntil = 0;
  const hold = (id: string) => {
    active = id;
    heldUntil = Date.now() + 1200;
  };
  $effect(() => {
    if (location.hash) {
      const id = untrack(() => active);
      hold(id);
      document.getElementById(id)?.scrollIntoView();
    }
    const near = new Set<string>();
    const watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) near[e.isIntersecting ? "add" : "delete"](e.target.id);
        const first = nav.find((n) => near.has(n.id));
        if (first && Date.now() > heldUntil) active = first.id;
      },
      { rootMargin: "-96px 0px -60% 0px" },
    );
    for (const n of nav) watch.observe(document.getElementById(n.id)!);
    return () => watch.disconnect();
  });

  const ICONS = { phone: SmartphoneIcon, tablet: TabletIcon, desktop: MonitorIcon, cli: TerminalIcon };

  const loginCommand = "node okane.mjs login";
  let copied = $state(false);
  const copyLogin = async () => {
    await navigator.clipboard.writeText(loginCommand);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  };
</script>

<svelte:head><title>Settings · Okane</title></svelte:head>

<PageChrome title="Settings" />

{#snippet foot(form: Form, label: string)}
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
    <Button type="submit" disabled={pending === form}>{label}</Button>
    {#if problem(form)}<p class="text-destructive text-sm" role="alert">{problem(form)}</p>{/if}
  </div>
{/snippet}

{#snippet tile(Icon: typeof MonitorIcon)}
  <span class="bg-muted text-muted-foreground grid size-9 shrink-0 place-items-center rounded-md"><Icon class="size-4" /></span>
{/snippet}

{#snippet section(id: string, title: string, about: string, body: Snippet, klass = "")}
  <section {id} class="grid gap-x-16 gap-y-5 border-b py-10 last:border-b-0 max-sm:py-7 lg:grid-cols-[18rem_minmax(0,1fr)] {klass}">
    <div>
      <h2 class="text-base font-medium">{title}</h2>
      <p class="text-muted-foreground mt-1.5 text-sm leading-relaxed text-pretty">{about}</p>
    </div>
    <div class="min-w-0">{@render body()}</div>
  </section>
{/snippet}

{#snippet profile()}
  <form method="POST" action="?/profile" use:enhance={saveProfile} oninput={() => error.clear()} class="grid max-w-xl gap-5" novalidate>
    <Field label="Name" for="name">
      <Input id="name" name="name" autocomplete="name" maxlength={80} required aria-invalid={error.field === "name"} bind:value={name} />
    </Field>
    {@render foot("profile", "Save")}
  </form>
{/snippet}

{#snippet currencies()}
  <div class="grid max-w-xl gap-5 sm:grid-cols-2">
    <Field label="Country" for="country" class="sm:col-span-2">
      <CountryPicker id="country" value={db.ledger.country ?? ""} onchange={(country) => chosen.run((l) => setSettings(l, { country }), "Saved")} />
    </Field>
    <Field label="Main currency" for="currency">
      <CurrencyPicker id="currency" value={String(db.ledger.currency)} pinned={pages.currencyChoices(db.ledger)} onchange={(v) => chosen.run((l) => setSettings(l, { currency: v }), "Saved")} />
    </Field>
    <Field label="Second currency" for="second_currency">
      <CurrencyPicker id="second_currency" value={String(db.ledger.second ?? "")} extra={[{ value: "", label: "None" }]} pinned={pages.currencyChoices(db.ledger)} exclude={[db.ledger.currency]}
        onchange={(v) => chosen.run((l) => setSettings(l, { secondCurrency: v }), "Saved")} />
    </Field>
  </div>
{/snippet}

{#snippet formats()}
  <div class="grid max-w-xl gap-5 sm:grid-cols-3">
    <Field label="Dates" for="date_format">
      <AppSelect id="date_format" options={dateOptions} value={db.dateFormat} onchange={(dateFormat) => chosen.run((l) => setSettings(l, { dateFormat }), "Saved")} />
    </Field>
    <Field label="Numbers" for="number_format">
      <AppSelect id="number_format" options={numberOptions} value={db.numberFormat} onchange={(numberFormat) => chosen.run((l) => setSettings(l, { numberFormat }), "Saved")} />
    </Field>
    <Field label="Week starts on" for="week_start">
      <AppSelect id="week_start" options={weekOptions} value={String(db.weekStart)} onchange={(v) => chosen.run((l) => setSettings(l, { weekStart: Number(v) }), "Saved")} />
    </Field>
  </div>
{/snippet}

{#snippet ignored()}
  <div class="grid max-w-xl gap-5">
    <form onsubmit={ignore} class="flex items-end gap-2" novalidate>
      <Field label="Payee" for="ignored-payee" class="min-w-0 flex-1">
        <AppCombobox id="ignored-payee" options={payees.map((p) => ({ value: p, label: p }))} bind:value={payee} onchange={() => ignoring.reset()} />
      </Field>
      <Button type="submit" disabled={ignoring.pending}>Ignore</Button>
    </form>
    {#if ignoring.error}<p class="text-destructive text-sm" role="alert">{ignoring.error}</p>{/if}
    {#if regular.ignored.length}
      <ul class="divide-y rounded-xs border">
        {#each regular.ignored as i (i.id)}
          <li class="flex items-center gap-3 py-2 pr-2 pl-4">
            <span class="min-w-0 flex-1 truncate text-sm" title={i.payee}>{i.payee}{#if i.amount != null}<span class="num text-muted-foreground ml-2">{formatMoney(-i.amount, i.currency!)}</span>{/if}</span>
            <Button variant="ghost" disabled={ignoring.pending} onclick={() => ignoring.run((l) => restoreRegular(l, { id: i.id }))}>Bring back</Button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/snippet}

{#snippet emails()}
  <form method="POST" action="?/email" use:enhance={changeEmail} oninput={() => error.clear()} class="grid gap-5" novalidate>
    <Field label="New email" for="email" class="max-w-xl">
      <Input id="email" name="email" type="email" autocomplete="email" required aria-invalid={error.field === "email"} bind:value={email.next} />
    </Field>
    <Field label="Password" for="email_password" class="max-w-xl">
      <Input id="email_password" type="password" autocomplete="current-password" required aria-invalid={error.field === "email_password"} bind:value={email.password} />
    </Field>
    {@render foot("email", "Change email")}
  </form>
{/snippet}

{#snippet passwords()}
  <form onsubmit={changePassword} oninput={() => error.clear()} class="grid gap-5" novalidate>
    <div class="grid max-w-xl gap-5 sm:grid-cols-2">
      <Field label="Current password" for="current_password" class="sm:col-span-2">
        <Input id="current_password" type="password" autocomplete="current-password" required aria-invalid={error.field === "current_password"} bind:value={pw.current} />
      </Field>
      <Field label="New password" for="new_password" hint="At least 8 characters">
        <Input id="new_password" type="password" autocomplete="new-password" required aria-invalid={error.field === "new_password"} bind:value={pw.next} />
      </Field>
      <Field label="Repeat password" for="repeat_password">
        <Input id="repeat_password" type="password" autocomplete="new-password" required aria-invalid={error.field === "repeat_password"} bind:value={pw.repeat} />
      </Field>
    </div>
    {@render foot("password", "Change password")}
  </form>
{/snippet}

{#snippet encryption()}<Encryption email={data.user.email} />{/snippet}

{#snippet devices()}
  <div class="grid gap-5">
    <ul class="divide-y rounded-xs border">
      {#each data.devices as d (d.id)}
        <li class="flex items-center gap-3 p-4">
          {@render tile(ICONS[deviceKind(d.userAgent)])}
          <div class="grid min-w-0 flex-1 gap-0.5">
            <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
              <span class="truncate">{describeDevice(d.userAgent)}</span>
              {#if d.current}<Badge variant="secondary">This device</Badge>{/if}
            </span>
            <span class="text-muted-foreground text-xs">{[`Since ${showDeviceTime(d.createdAt)}`, d.ipAddress].filter(Boolean).join(" · ")}</span>
          </div>
          {#if !d.current}
            <form method="POST" action="?/signOutDevice" use:enhance={send("devices")} class="shrink-0">
              <input type="hidden" name="id" value={d.id} />
              <Button type="submit" variant="ghost" disabled={pending === "devices"}>Sign out</Button>
            </form>
          {/if}
        </li>
      {/each}
    </ul>
    {#if problem("devices")}<p class="text-destructive text-sm" role="alert">{problem("devices")}</p>{/if}
    {#if data.devices.length > 1}
      <form method="POST" action="?/signOutOthers" use:enhance={send("devices")}>
        <Button type="submit" variant="outline" disabled={pending === "devices"}>Sign out the others</Button>
      </form>
    {/if}
  </div>
{/snippet}

{#snippet download(Icon: typeof MonitorIcon, name: string, about: Snippet, file: string)}
  <li class="flex flex-wrap items-center gap-x-3 gap-y-3 p-4">
    {@render tile(Icon)}
    <div class="grid min-w-0 flex-1 basis-40 gap-0.5">
      <span class="text-sm font-medium">{name}</span>
      <span class="text-muted-foreground text-xs">{@render about()}</span>
    </div>
    <Button href="/api/cli/{file}" download variant="outline" class="ml-auto"><DownloadIcon />{file}</Button>
  </li>
{/snippet}
{#snippet node()}Needs Node 20 or newer{/snippet}
{#snippet unzip()}Unzip into <span class="font-mono whitespace-nowrap">~/.claude/skills/</span>{/snippet}

{#snippet terminal()}
  <div class="grid gap-5">
    <ul class="divide-y rounded-xs border">
      {@render download(TerminalIcon, "Okane for the terminal", node, "okane.mjs")}
      {@render download(SparklesIcon, "Skill for Claude", unzip, "okane-skill.zip")}
    </ul>
    <div class="grid gap-2">
      <p class="text-sm font-medium">Sign in for 30 days</p>
      <div class="bg-muted/50 flex items-center gap-2 rounded-xs border py-1.5 pr-1.5 pl-3">
        <code class="min-w-0 flex-1 font-mono text-xs">{loginCommand}</code>
        <Button variant="ghost" size="icon-sm" onclick={copyLogin} aria-label="Copy" title="Copy">
          {#if copied}<CheckIcon />{:else}<CopyIcon />{/if}
        </Button>
      </div>
    </div>
  </div>
{/snippet}

{#snippet removal()}
  <div class="border-destructive/30 bg-destructive/5 flex flex-wrap items-center justify-between gap-4 rounded-xs border p-4">
    <p class="text-sm">This can’t be undone</p>
    <Button variant="outline" class="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" onclick={askDelete}>Delete account</Button>
  </div>
{/snippet}

<div class="touch-size flex w-full max-w-[82rem] gap-12">
  <nav class="sticky top-[calc(5rem+1px)] -ml-3 hidden h-fit w-48 shrink-0 xl:block" aria-label="Settings">
    <ul class="grid gap-0.5">
      {#each nav as item (item.id)}
        <li>
          <a href="#{item.id}" aria-current={active === item.id ? "true" : undefined} onclick={() => hold(item.id)}
            class="block rounded-md px-3 py-1.5 text-sm transition-colors {active === item.id ? 'bg-accent text-foreground font-medium' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}">{item.label}</a>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="min-w-0 max-w-5xl flex-1">
    <div class="bg-card flex flex-wrap items-center gap-x-5 gap-y-4 rounded-xs border p-6 max-sm:p-4">
      <Avatar.Root class="size-14 rounded-lg after:rounded-lg">
        {#if data.user.image}<Avatar.Image src={data.user.image} alt="" class="rounded-lg [image-rendering:pixelated]" />{/if}
        <Avatar.Fallback class="rounded-lg text-xl">{initials(data.user.name)}</Avatar.Fallback>
      </Avatar.Root>
      <div class="grid min-w-0 flex-1 gap-1">
        <span class="truncate text-base font-semibold" title={data.user.name}>{data.user.name}</span>
        <span class="text-muted-foreground truncate text-sm" title={data.user.email}>{data.user.email}</span>
      </div>
      <dl class="text-muted-foreground flex flex-wrap items-center gap-x-6 gap-y-2 text-sm max-lg:w-full max-lg:border-t max-lg:pt-4 lg:border-l lg:pl-6">
        <div class="flex items-center gap-2"><dt>Member since</dt><dd class="text-foreground num font-medium">{showDeviceDay(data.user.createdAt)}</dd></div>
        <div class="flex items-center gap-2"><dt>Devices</dt><dd class="text-foreground num font-medium">{data.devices.length}</dd></div>
      </dl>
    </div>

    <div class="mt-4 max-sm:mt-0">
      {@render section("s-profile", "Profile", "The name you see in Okane.", profile)}
      {@render section("s-currency", "Country and currency", "Your country’s banks come first. The second currency is small, under the totals.", currencies)}
      {@render section("s-formats", "Formats", "On all your devices.", formats)}
      {@render section("s-ignored", "Ignored payments", "Not shown in Regular payments.", ignored)}
      {@render section("s-email", "Email", "You sign in with it.", emails)}
      {@render section("s-password", "Password", "Changing it signs out your other devices.", passwords)}
      {@render section("s-encryption", "Encryption", "Locks your data with your password.", encryption)}
      {@render section("s-devices", "Devices", "Where you’re signed in. Sign out anything you don’t recognise.", devices)}
      {@render section("s-terminal", "Terminal", "Use Okane from a terminal or through Claude.", terminal, "max-sm:hidden")}
      {@render section("s-delete", "Delete account", "Deletes your account and all your data.", removal)}
    </div>
  </div>
</div>

<form id="delete_form" method="POST" action="?/deleteAccount" use:enhance={deleteAccount} novalidate hidden></form>

<Popup bind:open={deleting.open} busy={pending === "delete"} title="Delete account?" error={problem("delete")}>
  <p>This can’t be undone.</p>
  <Field label="Password" for="delete_password">
    <Input id="delete_password" form="delete_form" type="password" autocomplete="current-password" required aria-invalid={error.field === "delete_password"} bind:value={deleting.password} oninput={() => error.clear()} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={pending === "delete"} onclick={() => (deleting.open = false)}>Cancel</Button>
    <Button type="submit" form="delete_form" variant="destructive" disabled={pending === "delete"}>Delete account</Button>
  {/snippet}
</Popup>
