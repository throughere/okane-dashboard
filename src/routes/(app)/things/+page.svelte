<script lang="ts">
  import { count } from "#lib/count.ts";
  import GridIcon from "@lucide/svelte/icons/layout-grid";
  import PackageIcon from "@lucide/svelte/icons/package";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import RowsIcon from "@lucide/svelte/icons/rows-3";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { keepPlace } from "#lib/client/place.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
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
  import { formatMoney } from "#lib/currency.ts";
  import { pages, sumThings, type Thing } from "#lib/engine/index.ts";
  import { hasWords } from "#lib/fold.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { fitColumns, roomFor } from "#lib/fit-columns.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import Photo from "./photo.svelte";
  import { Photos } from "./photos.svelte.ts";
  import ThingPopup from "./thing-popup.svelte";

  type Sum = "price" | "current" | "used" | "left" | "sold";
  type Column = "name" | "bought" | Sum;

  const LABEL: Record<Column, string> = { name: "Thing", bought: "Bought", price: "Price", current: "New today", used: "Used today", left: "Left to pay", sold: "Sold for" };
  const TONE = { price: "plain", current: "plain", used: "plain", left: "expense", sold: "income" } as const;
  const MANY = 10;

  const data = $derived(pages.things(db.ledger, { search: hash }));
  const photos = new Photos(() => data.items);
  const compact = new IsMobile(1024);
  const place = keepPlace("things");

  const VIEW = "okane-things";
  let view = $state<"photos" | "table">(localStorage.getItem(VIEW) === "table" ? "table" : "photos");

  let opened = $state.raw<Thing | "new" | null>(null);
  let width = $state(0);
  const find = $state({ name: "", bought: "" });

  const many = $derived(data.items.length > MANY);
  const searching = $derived(view === "photos" || compact.current);
  const visible = $derived(
    many ? data.items.filter((i) => hasWords(`${i.name} ${i.note ?? ""}`, find.name) && hasWords(i.boughtOn ? showDay(i.boughtOn) : "", searching ? "" : find.bought)) : data.items,
  );
  const all = $derived(sumThings(data.items));
  const total = $derived(sumThings(visible));
  const second = $derived(data.second && sumThings(data.second.items.filter((i) => visible.some((v) => v.id === i.id))));
  const sums = $derived((["price", "current", "used", "left", "sold"] as const).filter((k) => (k !== "left" && k !== "sold") || all[k].count));
  const columns = $derived<Column[]>(["name", "bought", ...sums]);

  const percent = (part: number, whole: number) => Math.round((part / whole - 1) * 100);
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatNumber(Math.abs(n))}%`;
  const known = (k: Sum, s: typeof all) => {
    const owned = s.price.count - s.sold.count;
    return k !== "sold" && s[k].count < owned ? `${s[k].count} of ${owned} · ` : "";
  };

  const fit = $derived(
    fitColumns(width, [columns], 1, (k, whole) => {
      if (k === "name") return 220;
      const note = k === "bought" || k === "left" || !all[k].price ? "" : known(k, all) + signed(percent(all[k].amount, all[k].price));
      const least = Math.max(k === "sold" ? 165 : 115, width / 10, roomFor([note], 0) * 0.9);
      return k === "bought" ? least : roomFor([...data.items.map((i) => sumThings([i])), all].map((s) => formatMoney(s[k].amount, data.show, whole)), least);
    }),
  );
  const table = $derived(!compact.current && (fit.fits || !width));
  const sections = $derived(
    [
      { title: "What you have", list: visible.filter((i) => i.soldPrice == null) },
      { title: "Sold", list: visible.filter((i) => i.soldPrice != null) },
    ].filter((g) => g.list.length),
  );
  const figured = $derived(sums.slice(1).filter((k) => total[k].count));

  const LINES = "grid grid-cols-[minmax(min-content,1fr)_auto] content-start gap-x-2 text-xs";

  const setCurrency = (code: string) => {
    const p = hash.copy();
    p.set("c", code);
    return goto(hashHref(page.url.pathname, p), { replace: true, reset: false });
  };
</script>

<svelte:head><title>Things · Okane</title></svelte:head>

<PageChrome title="Things" controls={data.items.length ? controls : undefined} actions={data.items.length ? actions : undefined} fillControls={many && searching} />

{#snippet controls()}
  {#if many && searching}<SearchField bind:value={find.name} label="Search things" />{/if}
  <CurrencyPicker value={String(data.show)} pinned={data.currencies} class="w-20 shrink-0" onchange={setCurrency} />
  <Segmented label="View" items={[{ value: "photos", label: "Photos", icon: GridIcon }, { value: "table", label: "Table", icon: RowsIcon }]} bind:value={view} onchange={(v) => localStorage.setItem(VIEW, v)} />
{/snippet}

{#snippet actions()}
  <Button size="sm" class="gap-1.5" onclick={() => (opened = "new")}><PlusIcon class="size-4" /> Thing</Button>
{/snippet}

{#snippet change(value: number, price: number)}
  {#if price}{@const n = percent(value, price)}<span class={n > 0 ? "text-[var(--viz-income)]" : n < 0 ? "text-[var(--viz-expense)]" : ""}>{signed(n)}</span>{/if}
{/snippet}

{#snippet detail(k: Sum, s: typeof total, one: Thing | null)}
  {#if k === "left"}
    {#if one}{Math.floor(((one.price - one.left) * 100) / one.price)}% paid{/if}
  {:else if k !== "price"}
    {#if k === "sold"}
      {#if one?.soldOn && table && view === "table"}{showDay(one.soldOn)} · {/if}
    {/if}
    {known(k, s)}{@render change(s[k].amount, s[k].price)}
  {/if}
{/snippet}

{#snippet figures(s: typeof total, one: Thing | null)}
  {#each sums as k (k)}
    <td class="{one ? 'py-1' : 'py-0 leading-5'} text-right whitespace-nowrap last:pr-4">
      {#if s[k].count}
        <Money value={s[k].amount} currency={data.show} tone={TONE[k]} whole={fit.whole} class="block {one?.soldShown != null && k === 'price' ? 'text-muted-foreground!' : ''}" />
        {#if !one && second}<SecondTotal value={second[k].amount} currency={db.ledger.second!} whole={fit.whole} />{/if}
        <span class="num text-muted-foreground block text-xs font-normal empty:hidden {one ? '' : 'leading-tight'}">{@render detail(k, s, one)}</span>
      {/if}
    </td>
  {/each}
{/snippet}

{#snippet widths()}
  <colgroup>{#each columns as k (k)}<col style={fit.share(k)} />{/each}</colgroup>
{/snippet}

{#snippet nothing()}<EmptyState icon={SearchXIcon} title="Nothing found" />{/snippet}

{#snippet lines(shown: Sum[], s: typeof total, one: Thing | null)}
  {#each shown as k (k)}
    <span class="text-muted-foreground flex flex-wrap gap-x-2"><span class="min-w-19 whitespace-nowrap max-[22rem]:min-w-0">{LABEL[k]}</span><span class="num">{@render detail(k, s, one)}</span></span>
    <Money value={s[k].amount} currency={data.show} tone={TONE[k]} size="xs" class="text-right" />
  {/each}
{/snippet}

{#snippet entry(one: Thing)}
  {@const s = sumThings([one])}
  {@const gone = one.soldShown != null}
  <div class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] content-start gap-x-3 {gone ? 'text-muted-foreground' : ''}">
    <button type="button" class="focus-visible:after:ring-ring line-clamp-2 text-left leading-5 font-medium wrap-anywhere outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset" title={one.name}
      onclick={() => (opened = one)}>{one.name}</button>
    <Money value={s.price.amount} currency={data.show} tone="plain" class="text-right leading-5 font-medium {gone ? 'text-muted-foreground!' : ''}" />
    <div class="text-muted-foreground grid min-w-0 content-start text-xs max-sm:col-span-2">
      <span class="num flex flex-wrap gap-x-3">
        {#if one.boughtOn}<span>Bought {showDay(one.boughtOn)}</span>{/if}
        {#if one.soldOn}<span>Sold {showDay(one.soldOn)}</span>{/if}
      </span>
      {#if one.note}<span class="line-clamp-2 wrap-anywhere">{one.note}</span>{/if}
    </div>
    <div class="{LINES} max-sm:col-span-2 sm:w-64">{@render lines(sums.slice(1).filter((k) => s[k].count), s, one)}</div>
  </div>
{/snippet}

{#snippet card(one: Thing)}
  {@const s = sumThings([one])}
  {@const gone = one.soldPrice != null}
  <li class="bg-card hover:border-foreground/25 group relative flex min-w-0 flex-col overflow-hidden rounded-xs border transition-colors">
    <Photo src={photos.of(one)} waiting={photos.waits(one)} large class="aspect-[4/3] w-full rounded-none border-0 border-b {gone ? 'opacity-60 grayscale' : ''}" />
    <div class="flex flex-1 flex-col gap-1 p-4 pt-3 max-sm:p-3 max-[22rem]:p-2">
      <button type="button" class="focus-visible:after:ring-ring line-clamp-2 text-left leading-5 font-medium wrap-anywhere outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset" title={one.name}
        onclick={() => (opened = one)}>{one.name}</button>
      <div>
        <Money value={s.price.amount} currency={data.show} tone="plain" class="block text-lg font-semibold {gone ? 'text-muted-foreground!' : ''}" />
        {#each sums.slice(1).filter((k) => s[k].count) as k (k)}
          <p class="flex flex-wrap items-baseline gap-x-2 text-xs leading-5">
            <span class="text-muted-foreground mr-auto">{LABEL[k]}</span>
            <span class="flex items-baseline gap-2 max-[22rem]:flex-wrap max-[22rem]:gap-x-1.5 max-[22rem]:gap-y-0">
              <Money value={s[k].amount} currency={data.show} tone={TONE[k]} size="xs" whole={k === "current" || k === "used"} />
              {#if k !== "left"}<span class="num text-muted-foreground min-w-10 text-right max-[22rem]:min-w-0">{@render detail(k, s, one)}</span>{/if}
            </span>
          </p>
        {/each}
        {#if s.left.count}
          {@const paid = Math.floor(((one.price - one.left) * 100) / one.price)}
          <div class="bg-muted mt-2 h-1.5 overflow-hidden rounded-full" role="progressbar" aria-valuenow={paid} aria-valuemin={0} aria-valuemax={100} aria-label="Paid"><div class="h-full bg-[var(--viz-income)]" style="width: {paid}%"></div></div>
          <p class="text-muted-foreground num mt-1 text-xs">{paid}% paid</p>
        {/if}
      </div>
      {#if one.boughtOn}<p class="text-muted-foreground text-xs">Bought <span class="num">{showDay(one.boughtOn)}</span></p>{/if}
      {#if one.soldOn}<p class="text-muted-foreground text-xs">Sold <span class="num">{showDay(one.soldOn)}</span></p>{/if}
      {#if one.note}<p class="text-muted-foreground line-clamp-2 text-xs wrap-anywhere">{one.note}</p>{/if}
    </div>
  </li>
{/snippet}

{#snippet summed()}
  {#if data.items.length > 1}
    {#if figured.length}
      <div class="bg-card flex border-t px-4 py-2.5 md:px-6"><div class="{LINES} max-sm:flex-1 sm:ml-auto sm:w-80">{@render lines(figured, total, null)}</div></div>
    {/if}
    <div class="bg-card sticky bottom-0 pb-[env(safe-area-inset-bottom)] font-semibold">
      <div class="bg-muted/50 flex min-h-11 items-center justify-between gap-3 border-t px-4 py-1 md:px-6">
        <span class="min-w-0 truncate">Total <span class="text-muted-foreground num ml-2 font-normal">{count(visible.length, "thing")}</span></span>
        <span class="text-right whitespace-nowrap">
          <Money value={total.price.amount} currency={data.show} tone="plain" class="block" />
          {#if second}<SecondTotal value={second.price.amount} currency={db.ledger.second!} />{/if}
        </span>
      </div>
    </div>
  {/if}
{/snippet}

<div bind:clientWidth={width}></div>
{#if data.missingRates && (table || view === "photos" || !data.items.length)}<NoRates class="mb-4" />{/if}

{#if !data.items.length}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={PackageIcon} title="No things yet">
      {#snippet action()}<Button onclick={() => (opened = "new")}><PlusIcon /> Thing</Button>{/snippet}
    </EmptyState>
  </Panel>
{:else if view === "photos"}
  <div class="flex flex-1 flex-col text-[0.9375rem] {compact.current ? '-m-4 md:-m-6' : ''}">
    <div class="flex flex-1 flex-col gap-6 {compact.current ? 'p-4 md:p-6' : 'pb-4'}">
      {#each sections as g (g.title)}
        <section class="grid gap-3">
          {#if sections.length > 1}<h2 class="font-semibold">{g.title} <span class="text-muted-foreground num ml-1 text-xs font-normal">{g.list.length}</span></h2>{/if}
          <ul class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(max(15rem,12vw),1fr))] sm:gap-4">
            {#each g.list as i (i.id)}{@render card(i)}{/each}
          </ul>
        </section>
      {:else}
        {@render nothing()}
      {/each}
    </div>
    {#if compact.current}
      {@render summed()}
    {:else if data.items.length > 1}
      <dl class="bg-card after:bg-background sticky bottom-6 z-10 grid auto-cols-auto grid-flow-col divide-x rounded-xs border after:absolute after:-inset-x-px after:top-full after:mt-px after:h-6 after:border-0">
        <div class="bg-muted/50 flex items-center gap-3 px-4 py-2 font-semibold"><dt>Total</dt><dd class="text-muted-foreground num font-normal">{count(visible.length, "thing")}</dd></div>
        {#each sums.filter((k) => k === "price" || total[k].count) as k (k)}
          <div class="bg-muted/50 flex min-w-0 px-4 py-2 {width && width < 928 ? 'flex-col items-end' : 'items-center justify-between gap-3'}">
            <dt class="text-muted-foreground">{LABEL[k]}</dt>
            <dd class="text-right leading-5">
              <Money value={total[k].amount} currency={data.show} tone={TONE[k]} class="block font-semibold" />
              {#if second}<SecondTotal value={second[k].amount} currency={db.ledger.second!} />{/if}
              <span class="num text-muted-foreground block text-xs empty:hidden">{@render detail(k, total, null)}</span>
            </dd>
          </div>
        {/each}
      </dl>
    {/if}
  </div>
{:else if table}
  <Panel flush class="min-h-96 flex-1 low:min-h-0" bodyClass="relative">
    <div {@attach place} class="absolute inset-0 flex flex-col overflow-auto low:static low:overflow-visible">
      <table class="table-lines w-full table-fixed text-[0.9375rem]">
        {@render widths()}
        <thead class="bg-card sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)]">
          {#if many}
            <tr class="h-10 shadow-[inset_0_-1px_0_var(--border)]">
              <ColumnSearch bind:value={find.name} label="thing" class="pr-3 pl-4" />
              <ColumnSearch bind:value={find.bought} label="bought" class="px-3 text-right" />
              {#each sums as k (k)}<td></td>{/each}
            </tr>
          {/if}
          <tr class="th h-10">
            {#each columns as k (k)}<th class="font-medium {k === 'name' ? 'pl-4' : 'text-right last:pr-4'}">{LABEL[k]}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each visible as i (i.id)}
            <tr class="hover:bg-muted/50 h-16 cursor-pointer border-b transition-colors {i.soldPrice == null ? '' : 'text-muted-foreground'}" onclick={() => (opened = i)}>
              <td class="py-1.5 pl-4">
                <button type="button" class="focus-visible:ring-ring flex w-full min-w-0 cursor-pointer items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset">
                  <Photo src={photos.of(i)} waiting={photos.waits(i)} class="size-11 {i.soldPrice == null ? '' : 'opacity-60'}" />
                  <span class="grid min-w-0">
                    <span class="truncate font-medium" title={i.name}>{i.name}</span>
                    {#if i.note}<span class="text-muted-foreground truncate text-xs" title={i.note}>{i.note}</span>{/if}
                  </span>
                </button>
              </td>
              <td class="num text-muted-foreground text-right">{i.boughtOn ? showDay(i.boughtOn) : ""}</td>
              {@render figures(sumThings([i]), i)}
            </tr>
          {/each}
        </tbody>
      </table>
      {#if visible.length}
        <table class="table-lines -mt-px w-full flex-1 table-fixed" aria-hidden="true">
          {@render widths()}
          <tbody><tr>{#each columns as k (k)}<td></td>{/each}</tr></tbody>
        </table>
      {:else}
        {@render nothing()}
      {/if}
      {#if data.items.length > 1}
        <div class="bg-card sticky bottom-0 z-10 border-t">
          <table class="table-lines w-full table-fixed text-[0.9375rem]" aria-label="Total">
            {@render widths()}
            <tfoot>
              <tr class="bg-muted/50 h-11 font-semibold">
                <th scope="row" class="pl-4 text-left font-semibold">Total</th>
                <td class="num text-muted-foreground text-right font-normal">{count(visible.length, "thing")}</td>
                {@render figures(total, null)}
              </tr>
            </tfoot>
          </table>
        </div>
      {/if}
    </div>
  </Panel>
{:else}
  <div class="bg-card -m-4 flex flex-1 flex-col text-[0.9375rem] md:-m-6">
    {#if data.missingRates}<NoRates class="border-b px-4 py-2.5 md:px-6" />{/if}
    <ul class="-mb-px">
      {#each visible as i (i.id)}
        <li class="active:bg-muted/50 relative flex gap-3 border-b px-4 py-2.5 md:px-6">
          <Photo src={photos.of(i)} waiting={photos.waits(i)} class="size-10 {i.soldPrice == null ? '' : 'opacity-60'}" />
          {@render entry(i)}
        </li>
      {/each}
    </ul>
    {#if !visible.length}{@render nothing()}{/if}
    <div class="mt-auto"></div>
    {@render summed()}
  </div>
{/if}

{#if opened}
  {@const was = opened === "new" ? null : opened}
  {@const thing = was && (data.items.find((i) => i.id === was.id) ?? was)}
  {#key opened}
    <ThingPopup {thing} photo={thing && photos.of(thing)} purchases={data.purchases} currencies={data.currencies} onclosed={() => (opened = null)} />
  {/key}
{/if}
