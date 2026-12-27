<script lang="ts">
  import CalendarIcon from "@lucide/svelte/icons/calendar-sync";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { keepPlace } from "#lib/client/place.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import ColumnSearch from "#lib/components/app/column-search.svelte";
  import SecondTotal from "#lib/components/app/second-total.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import Money from "#lib/components/app/money.svelte";
  import NoRates from "#lib/components/app/no-rates.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import SearchField from "#lib/components/app/search-field.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { count } from "#lib/count.ts";
  import { formatMoney } from "#lib/currency.ts";
  import { EVERY_LABEL, pages, type Regular, type RegularState } from "#lib/engine/index.ts";
  import { fitColumns, roomFor } from "#lib/fit-columns.ts";
  import { hasWords } from "#lib/fold.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import NewPopup from "./new-popup.svelte";
  import RegularPopup from "./regular-popup.svelte";

  type Column = "day" | "payee" | "category" | "account" | "every" | "amount" | "month" | "year";

  const COLUMNS: Column[] = ["day", "payee", "category", "account", "every", "amount", "month", "year"];
  const WORDS = ["day", "payee", "category", "account", "every"] as const;
  const ROOM = { day: 130, payee: 230, category: 180, account: 180, every: 150 };
  const MANY = 10;

  const data = $derived(pages.regular(db.ledger, { search: hash }));
  const compact = new IsMobile(1024);
  const place = keepPlace("regular");

  let view = $state<RegularState>("active");
  let chosen = $state.raw<Regular | null>(null);
  let adding = $state(false);
  let width = $state(0);
  let search = $state("");
  const find = $state({ day: "", payee: "", category: "", account: "", every: "" });

  const inView = (v: RegularState) => data.items.filter((r) => r.state === v);
  const views = $derived(
    ([["active", "Active"], ["stopped", "Stopped"]] as const)
      .map(([value, label]) => ({ value, label, count: inView(value).length }))
      .filter((v) => v.count || v.value === "active" || v.value === view),
  );
  const list = $derived(inView(view));
  const opened = $derived(chosen && (data.items.find((r) => r.id === chosen!.id) ?? chosen));
  const many = $derived(data.items.length > MANY);

  const LABEL = $derived<Record<Column, string>>({
    day: view === "active" ? "Next payment" : "Last payment", payee: "Payee", category: "Category", account: "Account", every: "How often",
    amount: "Amount", month: "Per month", year: "Per year",
  });
  const dayOf = (r: Regular) => showDay(r.next ?? r.last);
  const text = (r: Regular) => ({ day: dayOf(r), payee: r.payee, category: r.category ?? "Uncategorised", account: r.account.label, every: EVERY_LABEL[r.every] });
  const money = (r: Regular, whole = false) => formatMoney(r.amount, r.currency, whole);

  const total = (of: Regular[]) => ({ month: of.reduce((n, r) => n + r.perMonth, 0), year: of.reduce((n, r) => n + r.perYear, 0) });
  const fit = $derived(
    fitColumns(width, [COLUMNS], 1, (k, whole) => {
      if (k === "amount") return roomFor(data.items.map((r) => `${r.change ? "+100% " : ""}${money(r, whole)}`), 130);
      if (k === "month" || k === "year") return roomFor([formatMoney(total(list)[k], data.show, whole)], 130);
      return ROOM[k];
    }),
  );
  const table = $derived(!compact.current && (fit.fits || !width));
  const visible = $derived(
    !many ? list : list.filter((r) => {
      const t = text(r);
      return table ? WORDS.every((k) => hasWords(t[k], find[k])) : hasWords(Object.values(t).join(" "), search);
    }),
  );
  const sum = $derived(total(visible));
  const second = $derived(data.second && total(data.second.items.filter((r) => visible.some((v) => v.id === r.id))));

  const setCurrency = (code: string) => {
    const p = hash.copy();
    p.set("c", code);
    return goto(hashHref(page.url.pathname, p), { replace: true, reset: false });
  };
</script>

<svelte:head><title>Regular payments · Okane</title></svelte:head>

<PageChrome
  title="Regular payments"
  controls={data.items.length ? controls : undefined}
  actions={data.items.length && data.free.length ? actions : undefined}
  fillControls={many && !table}
/>

{#snippet controls()}
  {#if many && !table}<SearchField bind:value={search} label="Search regular payments" />{/if}
  <CurrencyPicker value={String(data.show)} pinned={data.currencies} class="w-20 shrink-0" onchange={setCurrency} />
  {#if views.length > 1}<Segmented label="Show" items={views} bind:value={view} />{/if}
{/snippet}

{#snippet actions()}
  <Button size="sm" class="gap-1.5" onclick={() => (adding = true)}><PlusIcon class="size-4" /> Payment</Button>
{/snippet}

{#snippet summed(k: "month" | "year", whole = false)}
  <Money value={sum[k]} currency={data.show} {whole} class="block" />
  {#if second}<SecondTotal value={second[k]} currency={db.ledger.second!} {whole} />{/if}
{/snippet}

{#snippet widths()}
  <colgroup>{#each COLUMNS as k (k)}<col style={fit.share(k)} />{/each}</colgroup>
{/snippet}

{#snippet nothing()}
  {#if list.length}<EmptyState icon={SearchXIcon} title="Nothing found" />{:else}<EmptyState icon={CalendarIcon} title={view === "active" ? "No active payments" : "No stopped payments"} />{/if}
{/snippet}

{#snippet change(r: Regular)}
  {#if r.change}
    {@const by = Math.round((r.change.to / r.change.from - 1) * 100)}
    <span class="num mr-1.5 text-xs {by > 0 ? 'text-[var(--viz-expense)]' : 'text-[var(--viz-income)]'}" title="{formatMoney(r.change.from, r.change.currency)} before {showDay(r.change.day)}">{by > 0 ? "+" : "−"}{Math.abs(by)}%</span>
  {/if}
{/snippet}

<div bind:clientWidth={width}></div>
{#if data.missingRates && (table || !data.items.length)}<NoRates class="mb-4" />{/if}

{#if !data.items.length}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={CalendarIcon} title="No regular payments yet">
      {#snippet action()}{#if data.free.length}<Button onclick={() => (adding = true)}><PlusIcon /> Payment</Button>{/if}{/snippet}
    </EmptyState>
  </Panel>
{:else if table}
  <Panel flush class="min-h-96 flex-1 low:min-h-0" bodyClass="relative">
    <div {@attach place} class="absolute inset-0 flex flex-col overflow-auto low:static low:overflow-visible">
      <table class="table-lines w-full table-fixed text-[0.9375rem]">
        {@render widths()}
        <thead class="bg-card sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)]">
          {#if many}
            <tr class="h-10 shadow-[inset_0_-1px_0_var(--border)]">
              {#each WORDS as k (k)}<ColumnSearch bind:value={find[k]} label={LABEL[k].toLowerCase()} class={k === "day" ? "pr-3 pl-4" : "px-3"} />{/each}
              <td></td><td></td><td></td>
            </tr>
          {/if}
          <tr class="th h-10">
            {#each COLUMNS as k (k)}<th class="font-medium {k === 'day' ? 'pl-4' : ''} {k === 'amount' || k === 'month' || k === 'year' ? 'text-right last:pr-4' : 'text-left'}">{LABEL[k]}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each visible as r (r.id)}
            <tr class="hover:bg-muted/50 h-10 cursor-pointer border-b transition-colors" onclick={() => (chosen = r)}>
              <td class="num pl-4">{dayOf(r)}{#if r.late}<span class="text-muted-foreground ml-2 text-xs">Late</span>{/if}</td>
              <td><button type="button" class="focus-visible:ring-ring block max-w-full cursor-pointer truncate rounded-sm text-left font-medium outline-none focus-visible:ring-2" title={r.payee}>{r.payee}</button></td>
              <td><CategoryBadge name={r.category} icon={r.icon} color={r.color} class="max-w-full" /></td>
              <td><span class="flex min-w-0 items-center gap-2"><BankLogo provider={r.account.provider} class="size-6" /><span class="truncate" title={r.account.label}>{r.account.label}</span></span></td>
              <td class="truncate">{EVERY_LABEL[r.every]}</td>
              <td class="text-right whitespace-nowrap">{@render change(r)}<Money value={r.amount} currency={r.currency} whole={fit.whole} /></td>
              <td class="text-right whitespace-nowrap"><Money value={r.perMonth} currency={data.show} whole={fit.whole} /></td>
              <td class="pr-4 text-right whitespace-nowrap"><Money value={r.perYear} currency={data.show} whole={fit.whole} /></td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if visible.length}
        <table class="table-lines -mt-px w-full flex-1 table-fixed" aria-hidden="true">
          {@render widths()}
          <tbody><tr>{#each COLUMNS as k (k)}<td></td>{/each}</tr></tbody>
        </table>
      {:else}
        {@render nothing()}
      {/if}
      <div class="bg-card sticky bottom-0 z-10 border-t">
        <table class="table-lines w-full table-fixed text-[0.9375rem]" aria-label="Total">
          {@render widths()}
          <tfoot>
            <tr class="bg-muted/50 h-11 font-semibold">
              <th scope="row" class="pl-4 text-left font-semibold">Total</th>
              <td class="num text-muted-foreground font-normal">{count(visible.length, "payment")}</td>
              <td></td><td></td><td></td><td></td>
              <td class="py-1 text-right whitespace-nowrap">{@render summed("month", fit.whole)}</td>
              <td class="py-1 pr-4 text-right whitespace-nowrap">{@render summed("year", fit.whole)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </Panel>
{:else}
  <div class="bg-card -m-4 flex flex-1 flex-col text-[0.9375rem] md:-m-6">
    {#if data.missingRates}<NoRates class="border-b px-4 py-2.5 md:px-6" />{/if}
    {#each visible as r (r.id)}
      <button type="button" class="active:bg-muted/50 focus-visible:ring-ring grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset md:px-6" onclick={() => (chosen = r)}>
        <CategoryBadge name={r.category} icon={r.icon} color={r.color} bare />
        <span class="grid min-w-0">
          <span class="truncate leading-5">{r.payee}</span>
          <span class="num text-muted-foreground truncate text-xs">{dayOf(r)}{r.late ? " · Late" : ""} · {EVERY_LABEL[r.every]}</span>
        </span>
        <span class="grid text-right whitespace-nowrap">
          <span class="leading-5">{@render change(r)}<Money value={r.amount} currency={r.currency} /></span>
          {#if r.currency !== data.show}<span class="num text-muted-foreground text-xs">{formatMoney(r.shown, data.show)}</span>{/if}
        </span>
      </button>
    {/each}
    {#if !visible.length}{@render nothing()}{/if}
    <div class="bg-card sticky bottom-0 mt-auto">
      <div class="bg-muted/50 border-t px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:px-6">
        <div class="flex items-baseline justify-between gap-3 font-semibold">
          <span class="min-w-0 truncate">Total <span class="text-muted-foreground num ml-2 font-normal">{count(visible.length, "payment")}</span></span>
          <span class="whitespace-nowrap"><span class="text-muted-foreground mr-2 text-xs font-normal">per month</span><Money value={sum.month} currency={data.show} /></span>
        </div>
        <div class="flex items-baseline justify-end gap-2 whitespace-nowrap"><span class="text-muted-foreground text-xs">per year</span><Money value={sum.year} currency={data.show} /></div>
      </div>
    </div>
  </div>
{/if}

{#if opened}
  {#key chosen}<RegularPopup regular={opened} show={data.show} onclosed={() => (chosen = null)} />{/key}
{/if}
{#if adding}
  <NewPopup payees={data.free} onadded={(payee) => (view = data.items.find((r) => !r.found && r.payee === payee)?.state ?? "active")} onclosed={() => (adding = false)} />
{/if}
