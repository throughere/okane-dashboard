<script lang="ts">
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import PlugIcon from "@lucide/svelte/icons/plug";
  import WalletIcon from "@lucide/svelte/icons/wallet";
  import ArrowLeftRightIcon from "@lucide/svelte/icons/arrow-left-right";
  import WandIcon from "@lucide/svelte/icons/wand-sparkles";
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import PiggyBankIcon from "@lucide/svelte/icons/piggy-bank";
  import PackageIcon from "@lucide/svelte/icons/package";
  import MonitorIcon from "@lucide/svelte/icons/monitor";
  import ServerIcon from "@lucide/svelte/icons/server";
  import LockIcon from "@lucide/svelte/icons/lock";
  import FileTextIcon from "@lucide/svelte/icons/file-text";
  import { beforeNavigate, goto } from "$app/navigation";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { markWelcomeSeen } from "#lib/client/commands/index.ts";
  import { needsWelcome } from "#lib/engine/index.ts";

  const act = new Action();

  async function leave(href: string) {
    if (await act.run(markWelcomeSeen)) await goto(href);
  }

  beforeNavigate(() => {
    if (!act.pending && !keys.locked && needsWelcome(db.ledger)) db.run(markWelcomeSeen).catch(() => undefined);
  });

  const PARTS = [
    { icon: PlugIcon, name: "Connection", line: "A bank, or cash. Upload the statement files the bank's app gives you; importing again only adds what's new." },
    { icon: WalletIcon, name: "Account", line: "A card, jar, deposit or cash wallet inside a connection, with its own currency and balance." },
    { icon: ArrowLeftRightIcon, name: "Transaction", line: "One movement of money. Importing again never overwrites your edits." },
    { icon: WandIcon, name: "Categories & rules", line: "What money was for, like Groceries or Rent. Rules set it for you, and a change by hand always wins." },
    { icon: LayoutIcon, name: "Dashboards & widgets", line: "Charts and numbers from your transactions. Press one to see what is behind it." },
    { icon: PiggyBankIcon, name: "Jars, deposits & bonds", line: "Money you move there is still yours, so it isn't spending." },
    { icon: PackageIcon, name: "Things", line: "Big purchases you own: what you paid and what they are worth now." },
  ];

  const MODES = [
    { sealed: false, name: "Standard", line: "Stored readable, like in most apps. Whoever runs the server could read it." },
    { sealed: true, name: "Encrypted", line: "Your browser locks everything before saving it, so the server can't read it. If you lose both your password and the recovery key, nobody can get it back." },
  ];
</script>

<svelte:head><title>Welcome · Okane</title></svelte:head>

<PageChrome title="Welcome" />

<div class="mx-auto grid w-full max-w-4xl grid-cols-[minmax(0,1fr)] gap-12 pb-10">
  <section class="grid gap-2 pt-2">
    <h2 class="text-2xl font-semibold tracking-[-0.02em]">Welcome to Okane</h2>
    <p class="text-muted-foreground text-[1.0625rem] leading-relaxed">All your banks and wallets in one place, sorted into categories.</p>
  </section>

  <section class="grid gap-4" aria-labelledby="w-parts">
    <h3 id="w-parts" class="text-base font-medium">What is what</h3>
    <ul class="bg-card divide-y overflow-hidden rounded-lg border">
      {#each PARTS as p (p.name)}
        <li class="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:px-5">
          <span class="flex items-center gap-2.5 text-sm font-medium"><p.icon class="text-muted-foreground size-4 shrink-0" />{p.name}</span>
          <span class="text-muted-foreground text-sm leading-relaxed">{p.line}</span>
        </li>
      {/each}
    </ul>
  </section>

  <section class="grid gap-4" aria-labelledby="w-storage">
    <div class="grid gap-1">
      <h3 id="w-storage" class="text-base font-medium">How your data is stored</h3>
      <p class="text-muted-foreground text-sm">You can switch at any time in Settings → Encryption.</p>
    </div>

    <div class="grid gap-3 md:grid-cols-2">
      {#each MODES as { sealed, name, line } (name)}
        <div class="bg-card grid content-start gap-4 rounded-lg border p-4 sm:p-5">
          <div class="flex items-center gap-2">
            <span class="text-sm font-medium">{name}</span>
            {#if sealed === keys.encrypted}<span class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[0.8125rem] font-medium">Current</span>{/if}
          </div>

          <div class="flex min-w-0 items-center gap-1.5 text-xs sm:gap-2" aria-hidden="true">
            <span class="bg-background flex items-center gap-1.5 rounded-md border px-1.5 py-1.5 whitespace-nowrap sm:px-2"><MonitorIcon class="size-3.5" />Browser</span>
            <svg viewBox="0 0 64 16" class="text-muted-foreground/70 h-4 min-w-3 flex-1" preserveAspectRatio="none">
              <path d="M2 8h58m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
            </svg>
            <span class="flex items-center gap-1.5 rounded-md border border-dashed px-1.5 py-1.5 whitespace-nowrap sm:px-2 {sealed ? 'font-mono tracking-tight' : ''}">
              {#if sealed}<LockIcon class="size-3.5" />x9#Lq…{:else}<FileTextIcon class="size-3.5" />Coffee 85 ₴{/if}
            </span>
            <svg viewBox="0 0 64 16" class="text-muted-foreground/70 h-4 min-w-3 flex-1" preserveAspectRatio="none">
              <path d="M2 8h58m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
            </svg>
            <span class="bg-background flex items-center gap-1.5 rounded-md border px-1.5 py-1.5 whitespace-nowrap sm:px-2"><ServerIcon class="size-3.5" />Server</span>
          </div>

          <p class="text-muted-foreground text-sm leading-relaxed">{line}</p>
        </div>
      {/each}
    </div>

    <p class="text-muted-foreground text-sm leading-relaxed">
      In both, your password never leaves this browser. The server always sees your email, sign-ins and devices, how many records you have and
      how they link, when they were saved and their rough size.
    </p>
  </section>

  <section class="bg-card flex flex-wrap items-center gap-x-6 gap-y-4 rounded-lg border p-4 sm:p-5">
    <div class="grid min-w-0 flex-1 basis-72 gap-1">
      <p class="text-sm font-medium">Where to start</p>
      <p class="text-muted-foreground text-sm">
        Add a connection first. Everything else is built from its transactions.
      </p>
      {#if act.error}<p class="text-destructive text-sm" role="alert">{act.error}</p>{/if}
    </div>
    <div class="flex flex-wrap gap-2">
      <Button variant="ghost" disabled={act.pending} onclick={() => leave("/")}>Skip for now</Button>
      <Button disabled={act.pending} onclick={() => leave("/connections")} class="gap-1.5"><PlugIcon class="size-4" />Start with a connection</Button>
    </div>
  </section>
</div>
