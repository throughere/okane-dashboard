<script lang="ts">
  import { tick, untrack } from "svelte";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import ArrowLeftRightIcon from "@lucide/svelte/icons/arrow-left-right";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import SlidersIcon from "@lucide/svelte/icons/sliders-horizontal";
  import TagsIcon from "@lucide/svelte/icons/tags";
  import { beforeNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { Action } from "#lib/client/action.svelte.ts";
  import { setCategory, withCategory } from "#lib/client/commands/index.ts";
  import { Draft } from "#lib/client/draft.svelte.ts";
  import { hash } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import type { Option } from "#lib/components/app/app-select.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import FilterButton from "#lib/components/app/filter-button.svelte";
  import type { ChoiceGroup } from "#lib/components/app/filter-menu.svelte";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import SearchField from "#lib/components/app/search-field.svelte";
  import CategorisePopup from "#lib/components/categorise-popup.svelte";
  import TransactionsGrid from "#lib/components/transactions-grid.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { bankHref, bundleDaily, NO_CATEGORY, pages, type ListRow } from "#lib/engine/index.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import CashDialog from "./cash-dialog.svelte";
  import FilterBar from "./filter-bar.svelte";
  import PhoneFilters from "./phone-filters.svelte";
  import PhoneList from "./phone-list.svelte";
  import TransactionDialog from "./transaction-dialog.svelte";
  import { activeCount, drillLabel, remembered, restore, set, type Row } from "./filters.svelte.ts";

  const all = $derived(pages.transactionRows(db.ledger));
  let popped = $state(false);
  beforeNavigate((nav) => {
    popped = nav.type === "popstate";
  });
  const params = $derived(hash.size || popped ? hash : remembered());
  const data = $derived(pages.transactions(db.ledger, { search: params }));
  const found = $derived(pages.searchTransactions(db.ledger, all, data));
  const unfolded = new SvelteSet<string>();
  const lines = $derived(bundleDaily(found.rows, data.filter.sort, unfolded));

  const low = new MediaQuery("(max-height: 26rem) and (orientation: landscape)");
  let width = $state(0);
  const list = $derived(width > 0 && (width < 800 || low.current));
  const search = new Draft(() => data.filter.find.description, (v) => set.find("description", v));
  let opened = $state.raw<Row | null>(null);
  const fresh = $derived(opened && (all.find((r) => r.id === opened?.id) ?? opened));
  let picking = $state<{ row: Row; cell: HTMLElement } | null>(null);
  $effect(() => {
    if (list) picking = null;
  });
  $effect(() => {
    if (page.route.id === "/(app)/transactions" && !hash.size && !popped) untrack(restore);
  });
  let made = $state("");
  let grid = $state<TransactionsGrid>();
  let adding = $state(false);
  let filtersOpen = $state(false);
  let categorising = $state(false);
  const uncategorised = $derived(all.reduce((n, r) => n + (r.category ? 0 : 1), 0));
  let searching = $state(false);

  const active = $derived(activeCount(data));
  const filtered = $derived(!!(active || data.filter.find.description || data.drill));
  const named = $derived(!!data.drill && !searching && !search.text);
  const inFilters = $derived(active + (!data.drill ? 0 : !named ? 1 : data.filter.period.key === "all" ? 0 : -1));
  const scrollKey = $derived(params.toString());

  const looks = $derived(Object.fromEntries(data.categories.map((c) => [c.name, { icon: c.icon, color: c.color }])));
  const pickOptions = $derived<Option[]>([
    { value: "", label: "Uncategorised" },
    ...data.categories.map((c) => ({ value: c.name, label: c.icon ? `${c.icon} ${c.name}` : c.name, group: c.group ?? "No group" })),
  ]);

  const optionsFor = ({ category }: Pick<Row, "category">) =>
    !category || pickOptions.some((o) => o.value === category) ? pickOptions : [...pickOptions, { value: category, label: category, group: "Not in your list" }];

  const accountGroups = $derived<ChoiceGroup[]>(
    data.connections.map((c) => ({ key: c.id, label: c.label, bank: c.provider, items: c.accounts.map((a) => ({ value: a.id, label: a.label })) })),
  );
  const categoryGroups = $derived.by<ChoiceGroup[]>(() => {
    const by = new Map<string, ChoiceGroup>();
    for (const c of data.categories) {
      const label = c.group ?? "No group";
      if (!by.has(label)) by.set(label, { key: label, label, items: [] });
      by.get(label)!.items.push({ value: c.name, label: c.name, icon: c.icon, color: c.color });
    }
    const known = new Set(data.categories.map((c) => c.name));
    const gone = [...new Set([...all.map((r) => r.category), ...data.filter.categories])].filter((c): c is string => !!c && c !== NO_CATEGORY && !known.has(c)).map((c) => ({ value: c, label: c }));
    return [
      { key: NO_CATEGORY, label: null, items: [{ value: NO_CATEGORY, label: "Uncategorised", icon: "?" }] },
      ...by.values(),
      ...(gone.length ? [{ key: "gone", label: "Not in your list", items: gone }] : []),
    ];
  });

  function open(row: ListRow) {
    if (!row.bundle) opened = row;
    else if (!unfolded.delete(row.id)) unfolded.add(row.id);
  }

  async function closed(id: string) {
    picking = null;
    opened = null;
    await tick();
    grid?.focusRow(id);
  }

  async function recategorise(category: string) {
    const row = picking?.row, added = made;
    if (row) await new Action(true).run((l) => withCategory(l, added, setCategory(l, { id: row.id, category })));
  }
</script>

<svelte:head><title>Transactions · Okane</title></svelte:head>

<PageChrome
  title="Transactions"
  controls={!all.length ? undefined : list ? phoneBar : bar}
  fillControls
  help={list ? undefined : { title: "Transactions", body: ["Press a row to edit it, or only its category. Search amounts by number or currency, like 1250 or eur."] }}
>
  {#snippet actions()}
    {#if all.length && data.manualAccounts.length}
      <Button size="sm" class="gap-1.5" onclick={() => (adding = true)}><PlusIcon class="size-4" /> Cash entry</Button>
    {/if}
  {/snippet}
</PageChrome>

{#snippet phoneBar()}
  {#if data.drill && named}
    <FilterButton label={drillLabel(data)} name={drillLabel(data)} hint={data.drill.label} active class="max-w-none flex-1" onclear={() => set.drill()} />
  {/if}
  <SearchField bind:value={() => search.text, (v) => search.type(v, v ? 100 : 0)} label="Search transactions" placeholder={named ? "" : "Search"} class={named ? "w-9 min-w-0 flex-none sm:w-9" : uncategorised && !filtered ? "min-w-24 basis-0 sm:w-44" : "sm:w-44"} onfocus={() => (searching = true)} onblur={() => (searching = false)} />
  <Button variant="outline" size="sm" class="shrink-0 gap-1.5" onclick={() => (filtersOpen = true)}>
    <SlidersIcon class="size-3.5" /> <span class={named ? "max-sm:sr-only" : ""}>Filters</span>{#if inFilters}<span class="bg-primary text-primary-foreground num -mr-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs">{inFilters}</span>{/if}
  </Button>
  {#if uncategorised && !filtered}
    <Button variant="outline" size="sm" class="shrink-0 gap-1.5" aria-label="Categorise {uncategorised}" onclick={() => (categorising = true)}>
      <TagsIcon class="size-3.5 min-[24rem]:max-sm:hidden" /> <span class="max-[24rem]:hidden">Categorise</span><span class="bg-muted num -mr-1 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs">{formatNumber(uncategorised)}</span>
    </Button>
  {/if}
  {#if active && !data.drill}
    <Button variant="ghost" size="sm" class="text-muted-foreground shrink-0 px-2" onclick={set.all}>Clear</Button>
  {/if}
{/snippet}

{#snippet bar()}
  <FilterBar {data} {found} accounts={accountGroups} categories={categoryGroups} {filtered} />
{/snippet}

{#snippet nothing()}
  <EmptyState icon={SearchXIcon} title="Nothing found">
    {#snippet action()}<Button variant="outline" onclick={set.all}>Clear filters</Button>{/snippet}
  </EmptyState>
{/snippet}

<div bind:clientWidth={width}></div>
{#if !all.length}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={ArrowLeftRightIcon} title="No transactions yet">
      {#snippet action()}
        <Button href={bankHref(db.ledger)}>Import a statement</Button>
        {#if data.manualAccounts.length}<Button variant="outline" onclick={() => (adding = true)}><PlusIcon class="size-4" /> Cash entry</Button>{/if}
      {/snippet}
    </EmptyState>
  </Panel>
{:else if list}
  <div class="bg-card -m-4 flex flex-1 flex-col md:-m-6">
    {#if found.rows.length}
      <PhoneList {found} {lines} {looks} resetKey={scrollKey} onopen={open} />
    {:else}
      {@render nothing()}
    {/if}
  </div>
{:else if width}
  <div class="bg-card relative min-h-96 flex-1 overflow-hidden rounded-xs border">
    <div class="absolute inset-0">
      <TransactionsGrid
        bind:this={grid}
        rows={lines}
        totals={found.totals}
        show={found.show}
        find={data.filter.find}
        sort={data.filter.sort}
        {looks}
        {scrollKey}
        onopen={open}
        oncategory={(row, cell) => (picking = { row, cell })}
        onsort={set.sort}
        onfind={set.find}
        onscroll={() => (picking = null)}
      />
    </div>
    {#if !found.rows.length}
      <div class="pointer-events-none absolute inset-x-0 top-20 bottom-11 flex *:pointer-events-auto">{@render nothing()}</div>
    {/if}
  </div>
{/if}

{#if picking}
  {#key picking}
    <AppCombobox options={optionsFor(picking.row)} value={picking.row.category ?? ""} anchor={picking.cell} contentClass="w-72" add="Category" bind:made onchange={recategorise} onclose={() => picking && closed(picking.row.id)} />
  {/key}
{/if}

{#if fresh}
  {#key fresh.id}
    <TransactionDialog row={fresh} categories={optionsFor(fresh)} onclosed={() => opened && closed(opened.id)} />
  {/key}
{/if}

{#if adding}
  <CashDialog accounts={data.manualAccounts} categories={pickOptions} onadded={(id) => found.rows.slice(0, 12).some((r) => r.id === id) || notice.say("Cash entry added")} onclosed={() => (adding = false)} />
{/if}

{#if categorising}
  <CategorisePopup onclosed={() => (categorising = false)} />
{/if}

<PhoneFilters bind:open={filtersOpen} {data} {found} accounts={accountGroups} categories={categoryGroups} />
