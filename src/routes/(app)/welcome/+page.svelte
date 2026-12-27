<script lang="ts">
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import PlugIcon from "@lucide/svelte/icons/plug";
  import WalletIcon from "@lucide/svelte/icons/wallet";
  import ArrowLeftRightIcon from "@lucide/svelte/icons/arrow-left-right";
  import WandIcon from "@lucide/svelte/icons/wand-sparkles";
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import PackageIcon from "@lucide/svelte/icons/package";
  import LockIcon from "@lucide/svelte/icons/lock";
  import LockOpenIcon from "@lucide/svelte/icons/lock-open";
  import { beforeNavigate, goto } from "$app/navigation";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { saved } from "#lib/client/saved.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { markWelcomeSeen, setSettings } from "#lib/client/commands/index.ts";
  import { countryCurrency } from "#lib/countries.ts";
  import { needsWelcome, pages } from "#lib/engine/index.ts";
  import CountryPicker from "#lib/components/app/country-picker.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import Field from "#lib/components/app/field.svelte";

  const act = new Action(true);
  const choosing = new Action(true);
  const currency = $derived(db.ledger.settings?.body.currency);
  const country = $derived(db.ledger.country);
  let asked = $state(false);

  async function leave(href: string, encrypt = false) {
    asked = currency == null;
    if (asked) return document.getElementById("currency")?.focus();
    if (!(await act.run(markWelcomeSeen))) return;
    saved.encrypt = encrypt;
    await goto(href);
  }

  function pickCountry(next: string) {
    const free = currency == null || (country && currency === countryCurrency(country));
    void choosing.run((l) => setSettings(l, { country: next, currency: free ? countryCurrency(next) : undefined }));
  }

  beforeNavigate(() => {
    if (!act.pending && !keys.locked && needsWelcome(db.ledger)) db.run(markWelcomeSeen).catch(() => undefined);
  });

  const PARTS = [
    { icon: PlugIcon, name: "Connection", line: "A bank, or cash. Add its statement files." },
    { icon: WalletIcon, name: "Account", line: "A card, jar, deposit or wallet." },
    { icon: ArrowLeftRightIcon, name: "Transaction", line: "Money that came in or went out." },
    { icon: WandIcon, name: "Category and rule", line: "What the money was for. Rules fill it in." },
    { icon: LayoutIcon, name: "Dashboard and widget", line: "Your charts." },
    { icon: PackageIcon, name: "Thing", line: "Something you own and what it’s worth." },
  ];

  const CHOICES = [
    { on: false, icon: LockOpenIcon, name: "Off", line: "Whoever runs this site can read your data." },
    { on: true, icon: LockIcon, name: "On", line: "Only you can read your data. Lose your password and your recovery key, and it’s gone." },
  ];
</script>

<svelte:head><title>Welcome · Okane</title></svelte:head>

<PageChrome title="Welcome" />

{#snippet tile(Icon: typeof PlugIcon)}
  <span class="bg-muted text-muted-foreground grid size-9 shrink-0 place-items-center rounded-md"><Icon class="size-4" /></span>
{/snippet}

<div class="touch-size m-auto grid w-full max-w-4xl gap-4">
  <Panel bodyClass="grid items-start gap-4 sm:grid-cols-2">
    <Field label="Country" for="country">
      <CountryPicker id="country" value={country ?? ""} onchange={pickCountry} />
    </Field>
    <Field label="Main currency" for="currency">
      <CurrencyPicker id="currency" value={currency == null ? "" : String(currency)} pinned={pages.currencyChoices(db.ledger)}
        onchange={(v) => choosing.run((l) => setSettings(l, { currency: v }))} />
      {#if asked && currency == null}<p class="text-destructive text-sm" role="alert">Choose your main currency</p>{/if}
    </Field>
  </Panel>

  <Panel flush>
    <ul class="bg-border grid gap-px sm:grid-cols-2">
      {#each PARTS as p (p.name)}
        <li class="bg-card flex items-center gap-3 px-4 py-2.5 sm:py-3.5">
          {@render tile(p.icon)}
          <div class="min-w-0">
            <h2 class="text-sm font-medium">{p.name}</h2>
            <p class="text-muted-foreground text-xs text-balance">{p.line}</p>
          </div>
        </li>
      {/each}
    </ul>
  </Panel>

  <Panel title="Encryption" flush>
    {#snippet meta()}<span class="truncate max-[23rem]:hidden">Change it any time in Settings</span>{/snippet}
    <ul class="bg-border grid gap-px sm:grid-cols-2">
      {#each CHOICES as c (c.name)}
        <li class="bg-card flex gap-3 px-4 py-3 sm:py-3.5">
          {@render tile(c.icon)}
          <div class="min-w-0">
            <h2 class="flex items-center gap-2 text-sm font-medium">
              {c.name}
              {#if c.on === keys.encrypted}<Badge variant="secondary">Now</Badge>{/if}
            </h2>
            <p class="text-muted-foreground text-xs text-balance">{c.line}</p>
            {#if c.on && !keys.encrypted}
              <Button variant="outline" class="mt-2.5" disabled={act.pending} onclick={() => leave("/settings#s-encryption", true)}>Turn on encryption</Button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </Panel>

  <div class="flex justify-end gap-2">
    <Button variant="ghost" disabled={act.pending} onclick={() => leave("/")}>Add a bank later</Button>
    <Button disabled={act.pending} onclick={() => leave("/connections#new")}>Add a connection</Button>
  </div>
</div>
