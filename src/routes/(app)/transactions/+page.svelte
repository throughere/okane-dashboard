<script lang="ts">
  import ArrowLeftRightIcon from "@lucide/svelte/icons/arrow-left-right";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchIcon from "@lucide/svelte/icons/search";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import SlidersIcon from "@lucide/svelte/icons/sliders-horizontal";
  import XIcon from "@lucide/svelte/icons/x";
  import { Action } from "#lib/client/action.svelte.ts";
  import { setCategory } from "#lib/client/commands/index.ts";
  import { Draft } from "#lib/client/draft.svelte.ts";
  import { hash } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import type { Option } from "#lib/components/app/app-select.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import type { ChoiceGroup } from "#lib/components/app/filter-menu.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import TransactionsGrid from "#lib/components/transactions-grid.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { NO_CATEGORY, pages } from "#lib/engine/index.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import CashDialog from "./cash-dialog.svelte";
  import FilterBar from "./filter-bar.svelte";
  import PhoneFilters from "./phone-filters.svelte";
  import PhoneList from "./phone-list.svelte";
  import TransactionDialog from "./transaction-dialog.svelte";
  import { activeCount, set, type Row } from "./filters.svelte.ts";

  const all = $derived(pages.transactionRows(db.ledger));
  const data = $derived(pages.transactions(db.ledger, { search: hash }));
  const found = $derived(pages.searchTransactions(db.ledger, all, data));

  const act = new Action();
  const mobile = new IsMobile(1152);
  const search = new Draft(() => data.filter.find.description, (v) => set.find("description", v));
  let openId = $state<string | null>(null);
  const opened = $derived(found.rows.find((r) => r.id === openId) ?? null);
  let picking = $state<{ row: Row; cell: HTMLElement } | null>(null);
  let adding = $state(false);
  let filtersOpen = $state(false);

  const active = $derived(activeCount(data));
  const filtered = $derived(!!(active || data.filter.find.description || data.drill));
  const scrollKey = $derived(hash.toString());

  const looks = $derived(Object.fromEntries(data.categories.map((c) => [c.name, { icon: c.icon, color: c.color }])));
  const pickOptions = $derived<Option[]>([
    { value: "", label: "Uncategorised" },
    ...data.categories.map((c) => ({ value: c.name, label: c.icon ? `${c.icon} ${c.name}` : c.name, group: c.group ?? "Other" })),
  ]);

  const accountGroups = $derived<ChoiceGroup[]>(
    data.connections.map((c) => ({ key: c.id, label: c.label, bank: c.provider, items: c.accounts.map((a) => ({ value: a.id, label: a.label })) })),
  );
  const categoryGroups = $derived.by<ChoiceGroup[]>(() => {
    const by = new Map<string, ChoiceGroup>();
    for (const c of data.categories) {
      const label = c.group ?? "Other";
      if (!by.has(label)) by.set(label, { key: label, label, items: [] });
      by.get(label)!.items.push({ value: c.name, label: c.name, icon: c.icon, color: c.color });
    }
    const known = new Set(data.categories.map((c) => c.name));
    const gone = [...new Set(all.map((r) => r.category))].filter((c): c is string => !!c && !known.has(c)).map((c) => ({ value: c, label: c }));
    return [
      { key: NO_CATEGORY, label: null, items: [{ value: NO_CATEGORY, label: "Uncategorised", icon: "?" }] },
      ...by.values(),
      ...(gone.length ? [{ key: "gone", label: "Not in your list", items: gone }] : []),
    ];
  });

  async function recategorise(category: string) {
    const row = picking?.row;
    if (row) await act.run((l) => setCategory(l, { id: row.id, category }));
  }
</script>

<svelte:head><title>Transactions · Okane</title></svelte:head>

<PageChrome
  title="Transactions"
  controls={!all.length ? undefined : mobile.current ? phoneBar : bar}
  wideControls
  help={{
    title: "Transactions",
    body: [
      "All money in and out, newest first. Press a row to edit it, or its category to change just that.",
      "Search under each column: dates take a day, month or year (2026.12), amounts a figure or a currency (1250 or eur).",
      "With several currencies the total is converted; point at it to see exact amounts.",
      "Your edits stay when you import again. Open the transaction to undo them.",
    ],
  }}
>
  {#snippet actions()}
    {#if data.manualAccounts.length}
      <Button size="sm" class="gap-1.5" onclick={() => (adding = true)}><PlusIcon class="size-4" /> Cash entry</Button>
    {/if}
  {/snippet}
</PageChrome>

{#snippet phoneBar()}
  <div class="relative min-w-24 flex-1">
    <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
    <Input value={search.text} oninput={(e) => search.type(e.currentTarget.value)} placeholder="Search payee or note" aria-label="Search transactions" class="h-8 pr-7 pl-8" />
    {#if search.text}
      <button type="button" class="text-muted-foreground hover:text-foreground absolute top-0 right-0 grid h-8 w-7 place-items-center" aria-label="Clear search" onclick={() => search.type("", 0)}><XIcon class="size-3.5" /></button>
    {/if}
  </div>
  <Button variant="outline" size="sm" class="h-8 shrink-0 gap-1.5" onclick={() => (filtersOpen = true)}>
    <SlidersIcon class="size-3.5" /> Filters{#if active}<span class="bg-primary text-primary-foreground num -mr-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs">{active}</span>{/if}
  </Button>
  {#if filtered}
    <Button variant="ghost" size="sm" class="text-muted-foreground shrink-0 px-2" onclick={set.all}>Clear</Button>
  {/if}
{/snippet}

{#if act.error}
  <p class="text-destructive mb-3 text-sm" role="alert">{act.error}</p>
{/if}

{#snippet bar()}
  <FilterBar {data} {found} accounts={accountGroups} categories={categoryGroups} {filtered} />
{/snippet}

{#snippet drill()}
  {#if data.drill}
    <div class="bg-muted/50 flex min-w-0 shrink-0 items-center gap-2 border-b py-1.5 pr-2 pl-4 text-[0.9375rem]">
      <span class="text-muted-foreground shrink-0">From your dashboard:</span>
      <span class="min-w-0 truncate font-medium">{data.drill.label}</span>
      <Button variant="ghost" size="sm" class="text-muted-foreground ml-auto h-7 shrink-0 gap-1 px-2" onclick={set.drill}><XIcon class="size-3.5" /> Show all</Button>
    </div>
  {/if}
{/snippet}

{#snippet nothing()}
  <div class="grid flex-1 place-items-center px-4 py-10">
    <EmptyState icon={SearchXIcon} title="Nothing matches" body="No transaction fits these filters together.">
      {#snippet action()}<Button variant="outline" onclick={set.all}>Clear filters</Button>{/snippet}
    </EmptyState>
  </div>
{/snippet}

{#if !all.length}
  <div class="bg-card grid flex-1 place-items-center rounded-xs border border-dashed">
    <EmptyState icon={ArrowLeftRightIcon} title="No transactions yet" body="Import a statement, or add cash spending by hand.">
      {#snippet action()}
        <div class="flex flex-wrap justify-center gap-2">
          <Button href="/connections">Add a connection</Button>
          {#if data.manualAccounts.length}<Button variant="outline" onclick={() => (adding = true)}>Add a cash entry</Button>{/if}
        </div>
      {/snippet}
    </EmptyState>
  </div>
{:else if mobile.current}
  <div class="bg-card -m-4 flex flex-1 flex-col md:-m-6">
    {@render drill()}
    {#if found.rows.length}
      <PhoneList {found} {looks} resetKey={scrollKey} onopen={(r) => (openId = r.id)} />
    {:else}
      {@render nothing()}
    {/if}
  </div>
{:else}
  <div class="bg-card flex h-[calc(100svh-9.5625rem)] min-h-96 flex-col overflow-hidden rounded-xs border 2xl:h-[calc(100svh-6.5625rem)]">
    {@render drill()}
    <div class="relative min-h-0 flex-1">
      <TransactionsGrid
        rows={found.rows}
        totals={found.totals}
        show={found.show}
        find={data.filter.find}
        sort={data.filter.sort}
        {looks}
        {scrollKey}
        onopen={(r) => (openId = r.id)}
        oncategory={(row, cell) => (picking = { row, cell })}
        onsort={set.sort}
        onfind={set.find}
        onscroll={() => (picking = null)}
      />
      {#if !found.rows.length}
        <div class="pointer-events-none absolute inset-x-0 top-20 bottom-11 grid *:pointer-events-auto">{@render nothing()}</div>
      {/if}
    </div>
  </div>
{/if}

{#if picking}
  {#key picking}
    <AppCombobox options={pickOptions} value={picking.row.category ?? ""} anchor={picking.cell} contentClass="w-72" searchPlaceholder="Find a category" onchange={recategorise} onclose={() => (picking = null)} />
  {/key}
{/if}

{#if opened}
  {#key opened.id}
    <TransactionDialog row={opened} categories={pickOptions} onclose={() => (openId = null)} />
  {/key}
{/if}

{#if adding}
  <CashDialog accounts={data.manualAccounts} categories={pickOptions} onclose={() => (adding = false)} />
{/if}

<PhoneFilters bind:open={filtersOpen} {data} {found} accounts={accountGroups} categories={categoryGroups} />
