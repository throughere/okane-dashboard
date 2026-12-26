<script lang="ts">
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import WidgetBody from "#lib/components/app/widget-body.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import DatePicker from "#lib/components/app/date-picker.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import { chartIcon } from "#lib/components/app/chart-icons.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import Conditions, { type ValueOption } from "./conditions.svelte";
  import Recipes, { type Recipe } from "./recipes.svelte";
  import Summary from "./summary.svelte";
  import { UrlState, type Patch } from "./url-state.svelte.ts";
    import { FILTER_FIELDS, live, type FilterCond, type FilterField } from "#lib/filters.ts";
  import { CHARTS, RANGE_PRESETS, WIDTHS, rangeKey } from "#lib/catalog.ts";
  import { pickMetric } from "#lib/stat.ts";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import XIcon from "@lucide/svelte/icons/x";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import ChevronIcon from "@lucide/svelte/icons/chevron-right";
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import { onMount } from "svelte";
  import { currencyAlpha } from "#lib/currency.ts";
  import { page, navigating } from "$app/state";
  import { goto } from "$app/navigation";
  import { drillHref as drillLink, drillSpec } from "#lib/drill.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { deleteWidget, saveReport, unplaceWidget } from "#lib/client/commands/index.ts";
  import { pages } from "#lib/engine/index.ts";

  type View = ReturnType<typeof pages.report>;

  const url = new UrlState();
  const set = (patch: Patch) => url.set(patch);

  let shown: View | undefined;
  const loaded = $derived.by(() => {
    try {
      return (shown = pages.report(db.ledger, { id: page.params.id, search: url.params }));
    } catch (e) {
      if (e instanceof pages.Redirect) return e;
      throw e;
    }
  });
  const view = $derived((loaded instanceof pages.Redirect ? shown : loaded)!);
  let leaving = $state(false);
  $effect(() => {
    if (loaded instanceof pages.Redirect && !leaving) goto(loaded.location, { replace: true });
  });
  const c = $derived(view?.config);

  let name = $state("");
  let nameTouched = $state(false);
  $effect(() => {
    if (!view) return;
    const suggested = view.name || view.suggestedName;
    if (!nameTouched) name = suggested;
  });
  const previewDrill = (key: string | null) =>
    key === "__other" ? undefined
      : drillLink(drillSpec(c, view.window, name || "Widget", key, key === null ? undefined : view.data.rows.find((r) => r.key === key)?.label, view.data.currency));

  const act = new Action();
  const saving = $derived(act.pending);
  const updating = $derived(navigating.to?.url.pathname === page.url.pathname);

  async function leave(fn: Parameters<Action["run"]>[0], to: string) {
    leaving = true;
    if (await act.run(fn)) await goto(to);
    leaving = false;
  }
  const save = () =>
    leave((l) => saveReport(l, { id: page.params.id ?? "new", name, dashboardId: view.dashboardId, config: c, w: width }), `/d/${view.dashboardId}`);
  const unplace = (e: SubmitEvent) => {
    e.preventDefault();
    const on = view.dashboardId;
    return leave((l) => unplaceWidget(l, { widgetId: page.params.id, dashboardId: on }), on ? `/d/${on}` : "/d");
  };
  const remove = (e: SubmitEvent) => {
    e.preventDefault();
    const on = view.dashboardId;
    return leave((l) => deleteWidget(l, { widgetId: page.params.id }), on ? `/d/${on}` : "/widgets");
  };

  const label = (k: string) => view.groupLabels[k as keyof typeof view.groupLabels] ?? k;
  const metricOptions = $derived<Option[]>(view.metrics.map((m) => ({ value: m.id, label: m.label })));
  const groupOptions = $derived<Option[]>([
    ...["month", "year", "weekday", "day"].map((k) => ({ value: k, label: label(k), group: "Time" })),
    ...["category", "categoryGroup", "description", "mcc"].map((k) => ({ value: k, label: label(k), group: "What" })),
    ...["account", "provider", "currency"].map((k) => ({ value: k, label: label(k), group: "Where" })),
  ]);
  const boardCurrency = $derived<Option[]>([{ value: "board", label: `Dashboard (${currencyAlpha(view.dashboardCurrency)})` }]);
  const RANGE_OPTIONS: Option[] = [
    { value: "inherit", label: "Dashboard range" },
    ...RANGE_PRESETS.flatMap((p) => (p.value === "lastmonth" ? [p, { value: "month", label: "Pick a month…" }] : [p])),
    { value: "custom", label: "Custom…" },
  ];
  const range = $derived.by(() => {
    const key = rangeKey(c.range);
    return key.startsWith("m:") ? "month" : key;
  });

  let shiftStart = $state(0);
  let shiftEnd = $state(0);
  $effect(() => {
    if (!c) return;
    shiftStart = c.offset?.start ?? 0;
    shiftEnd = c.offset?.end ?? 0;
  });
  const whole = (v: number) => String(Math.trunc(Number(v)) || 0);
  const writeShift = () => set({ offS: whole(shiftStart), offE: whole(shiftEnd) });
  const shifted = $derived(!!(c.offset?.start || c.offset?.end));
  let monthStart = $state(0);
  let monthEnd = $state(0);
  $effect(() => {
    if (!c) return;
    monthStart = c.monthShift?.start ?? 0;
    monthEnd = c.monthShift?.end ?? 0;
  });
  const writeMonthShift = () => set({ mS: whole(monthStart), mE: whole(monthEnd) });
  const byMonth = $derived(c.group === "month" || c.group === "year");
  const monthSpan = $derived.by(() => {
    const s = c.monthShift?.start ?? 0, e = c.monthShift?.end ?? 0;
    if (!s && !e) return null;
    const D = 86_400_000;
    const now = new Date();
    const y = now.getUTCFullYear(), m = now.getUTCMonth();
    const first = c.group === "year" ? Date.UTC(y, 0, 1) : Date.UTC(y, m, 1);
    const next = c.group === "year" ? Date.UTC(y + 1, 0, 1) : Date.UTC(y, m + 1, 1);
    const end = Math.min(next + (e - 1) * D, next + (s - 1) * D);
    const f = (t: number) => showDay(new Date(t).toISOString().slice(0, 10));
    return `${f(first + s * D)} – ${f(end)}`;
  });
  const day = (iso: string | null) =>
    iso ? showDay(iso) : "…";

  const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const monthOptions = $derived.by<Option[]>(() => {
    const out: Option[] = [];
    const now = new Date();
    for (let y = now.getFullYear(); y >= view.firstYear; y--) {
      for (let m = y === now.getFullYear() ? now.getMonth() + 1 : 12; m >= 1; m--) {
        out.push({ value: `${y}-${String(m).padStart(2, "0")}`, label: `${MONTH_NAMES[m - 1]} ${y}`, group: String(y) });
      }
    }
    return out;
  });
  const picked = $derived(c.range.mode === "month" ? c.range.month : "");
  const pickMonth = (ym: string) => set({ range: `m:${ym}`, from: null, to: null });
  const lastMonth = () => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };

  let customOpen = $state(false);
  const showCustom = $derived(range === "custom" || customOpen);
  let from = $state("");
  let to = $state("");
  $effect(() => {
    if (c?.range.mode === "static") { from = c.range.from; to = c.range.to; }
  });
  const writeCustom = () => from && to && set({ from, to, range: null });

  const limitOptions: Option[] = [
    { value: "", label: "Show all" },
    ...[5, 8, 10, 12, 15, 20, 30].map((n) => ({ value: String(n), label: `Top ${n}` })),
  ];

  type Kind = "inc" | "exc";
  function condsFrom(k: Kind, saved: FilterCond[] | undefined): FilterCond[] {
    const raw = url.params.get(k);
    if (raw === null) return saved ?? [];
    try {
      const v = JSON.parse(raw || "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  const include = $derived(condsFrom("inc", c.filters.include));
  const exclude = $derived(condsFrom("exc", c.filters.exclude));
  const write = (k: Kind, conds: FilterCond[]) => set({ [k]: conds.length ? JSON.stringify(conds) : "" });
  const fieldsFor = (k: Kind) =>
    FILTER_FIELDS.filter((f) => c.metric !== "balance" || k === "exc" || f.id === "provider" || f.id === "account");
  const applies = (cnd: FilterCond, k: Kind) => fieldsFor(k).some((f) => f.id === cnd.field);
  const activeFilters = $derived(
    (c.filters.search ? 1 : 0) + live(include).filter((x) => applies(x, "inc")).length + live(exclude).filter((x) => applies(x, "exc")).length,
  );

  const valueOptions = $derived<Record<FilterField, ValueOption[]>>({
    category: [
      ...view.categories.map((x) => ({ value: x.name, label: x.name, group: x.group ?? "No group" })),
      { value: "", label: "Uncategorised", group: "Other" },
    ],
    categoryGroup: [
      ...[...new Set(view.categories.map((x) => x.group).filter((g): g is string => !!g))].map((g) => ({ value: g, label: g })),
      { value: "", label: "No group" },
    ],
    provider: view.facets.providers.map((p) => ({ value: p, label: view.providerLabels[p] ?? p })),
    account: view.facets.accounts.map((a) => ({
      value: a.id,
      label: a.label,
      hint: currencyAlpha(a.currency),
      group: view.providerLabels[a.provider] ?? a.provider,
    })),
  });

  const TIME = ["month", "year", "weekday", "day"];
  function pickChart(id: string) {
    if (id === "stacked" && !c.split) {
      return TIME.includes(c.group)
        ? set({ chart: id, split: "categoryGroup" })
        : set({ chart: id, group: "month", split: c.group });
    }
    if (id === "area" && !TIME.includes(c.group)) return set({ chart: id, group: "month", split: c.split ?? c.group, limit: "" });
    if (id === "heatmap") return set({ chart: id, group: TIME.includes(c.group) ? c.group : "day", limit: "" });
    if ((id === "treemap" || id === "split") && TIME.includes(c.group)) return set({ chart: id, group: "category" });
    set({ chart: id });
  }

  let numbersOpen = $state(true);
  onMount(() => { numbersOpen = matchMedia("(min-width: 1024px)").matches; });

  const overTime = $derived(["month", "day", "year"].includes(c.group));
  const showRows = $derived(!["heatmap", "stat"].includes(c.chart));
  const showSort = $derived(["ranked", "donut", "split", "treemap", "table"].includes(c.chart));
  const sortItems = $derived(
    overTime ? [{ value: "date", label: "Date" }, { value: "value", label: "Value" }] : [{ value: "value", label: "Value" }, { value: "label", label: "Name" }],
  );
  const sortBy = $derived(overTime ? (c.sort.by === "value" ? "value" : "date") : c.sort.by === "label" ? "label" : "value");
  const orderItems = $derived(
    sortBy === "date" ? [{ value: "asc", label: "Oldest" }, { value: "desc", label: "Newest" }]
      : sortBy === "label" ? [{ value: "desc", label: "A → Z" }, { value: "asc", label: "Z → A" }]
      : [{ value: "desc", label: "Largest" }, { value: "asc", label: "Smallest" }],
  );
  const showRunning = $derived(["line", "area", "bars", "table"].includes(c.chart));
  const paired = $derived(c.chart === "bars" && c.metric === "net" && !c.display.single && !c.cumulative);
  const showLabels = $derived((c.chart === "bars" && !paired) || c.chart === "stacked");

  const widthItems = WIDTHS.map((o) => ({ value: String(o.w), label: o.short }));
  let width = $state(6);
  let widthTouched = $state(false);
  $effect(() => { if (view && !widthTouched) width = view.width; });

  function useRecipe(r: Recipe | null) {
    const p = new URLSearchParams({ on: view.dashboardId ?? "" });
    if (r) {
      for (const [k, v] of Object.entries(r.params)) p.set(k, v);
      p.set("name", r.title);
    } else p.set("chart", "ranked");
    url.replace(p);
  }

  let confirmDelete = $state(false);

  const isCount = $derived(c.metric === "count");
  const metricLabel = $derived(view.metrics.find((m) => m.id === c.metric)?.label ?? "");
  const hero = $derived(view.data.totals ? pickMetric(view.data.totals, c.metric) : 0);
</script>

<svelte:head>{#if view}<title>{view.isNew ? "New widget" : view.name} · Okane</title>{/if}</svelte:head>

{#if view}

<PageChrome
  title={view.isNew ? "New widget" : view.name}
  parent={{ label: view.dashboardName, href: `/d/${view.dashboardId}` }}
>
  {#snippet actions()}
    {#if !view.isNew}
      <Button size="sm" variant="ghost" class="text-muted-foreground hover:text-destructive h-8 max-sm:hidden" onclick={() => (confirmDelete = true)}>Delete…</Button>
      <Button size="icon" variant="ghost" class="text-muted-foreground hover:text-destructive size-8 sm:hidden" aria-label="Delete" onclick={() => (confirmDelete = true)}><TrashIcon class="size-4" /></Button>
    {/if}
    <Button href="/d/{view.dashboardId}" size="sm" variant="outline" class="h-8 max-sm:hidden">Cancel</Button>
    <Button href="/d/{view.dashboardId}" size="icon" variant="ghost" class="text-muted-foreground size-8 sm:hidden" aria-label="Cancel"><XIcon class="size-4" /></Button>
    <Button size="sm" class="h-8" disabled={saving || updating} onclick={save}>
      {saving ? "Saving…" : view.isNew ? "Add" : "Save"}<span class="max-sm:hidden">{view.isNew ? ` to ${view.dashboardName}` : ""}</span>
    </Button>
  {/snippet}
</PageChrome>

{#snippet row(labelText: string)}
  <span class="text-muted-foreground text-[0.9375rem]">{labelText}</span>
{/snippet}

<div class="grid min-h-0 lg:h-[calc(100svh-3.5rem)] lg:grid-cols-[19rem_minmax(0,1fr)] 2xl:grid-cols-[19rem_minmax(0,1fr)_17rem]">
  <aside class="bg-card min-h-0 overflow-y-auto max-lg:border-b lg:border-r">
    {#if !view.start}
    <section class="grid gap-3 border-b px-5 py-5 [&>*]:min-w-0">
      <h2 class="eyebrow">Look</h2>
      <div class="grid grid-cols-4 gap-1.5 max-lg:sm:grid-cols-5" role="radiogroup" aria-label="Chart type">
        {#each CHARTS as ch (ch.id)}
          {@const Icon = chartIcon(ch.id)}
          {@const on = c.chart === ch.id}
          <button
            type="button"
            role="radio"
            aria-checked={on}
            class="grid h-14 min-w-0 place-items-center content-center gap-1 rounded-md border text-[0.8125rem] font-medium transition-colors {on
              ? 'border-foreground/70 bg-accent text-foreground'
              : 'text-muted-foreground hover:text-foreground hover:bg-accent/50 border-transparent'}"
            onclick={() => pickChart(ch.id)}
          >
            <Icon class="size-4" /><span class="max-w-full truncate px-0.5">{ch.label}</span>
          </button>
        {/each}
      </div>
    </section>
    {/if}
    <section class="grid gap-3 border-b px-5 py-5 [&>*]:min-w-0">
      <h2 class="eyebrow">Data</h2>
      <div class="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5">
        {@render row("Measure")}
        <AppSelect
          options={metricOptions}
          value={c.metric}
          onchange={(v) => set(v === "balance" ? { metric: v, group: "month", chart: c.chart === "ranked" ? "line" : c.chart } : { metric: v })}
        />
        {#if c.metric === "balance"}
          {@render row("Group by")}
          <AppSelect options={groupOptions.filter((o) => ["day", "month", "year"].includes(o.value))} value={c.group} onchange={(v) => set({ group: v })} />
        {:else}
          {@render row("Group by")}
          <AppSelect
            options={groupOptions}
            value={c.group}
            onchange={(v) => {
              const toTime = ["month", "day", "year"].includes(v);
              set(toTime === overTime ? { group: v } : { group: v, sortBy: toTime ? "date" : "value", sortDir: toTime ? "asc" : "desc" });
            }}
          />
          {#if c.chart === "stacked" || c.chart === "area"}
            {@render row("Split by")}
            <AppSelect
              options={[{ value: "", label: "Nothing" }, ...groupOptions.filter((o) => o.value !== c.group)]}
              value={c.split ?? ""}
              onchange={(v) => set({ split: v })}
            />
          {/if}
        {/if}
        {@render row("Currency")}
        <CurrencyPicker extra={boardCurrency} pinned={view.currencies} value={String(c.display.currency ?? "board")} onchange={(v) => set({ currency: v })} />
      </div>
    </section>

    <section class="grid gap-3 border-b px-5 py-5 [&>*]:min-w-0">
      <h2 class="eyebrow">Period</h2>
      <div class="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5">
        {@render row("Range")}
        <AppSelect
          options={RANGE_OPTIONS}
          value={showCustom ? "custom" : range}
          onchange={(v) => {
            if (v === "custom") customOpen = true;
            else if (v === "month") { customOpen = false; pickMonth(picked || lastMonth()); }
            else { customOpen = false; set({ range: v, from: null, to: null }); }
          }}
        />
        {#if range === "month" && !showCustom}
          {@render row("Month")}
          <AppSelect options={monthOptions} value={picked} onchange={pickMonth} />
        {/if}
        {#if showCustom}
          {@render row("From")}
          <DatePicker bind:value={from} onchange={writeCustom} />
          {@render row("To")}
          <DatePicker bind:value={to} onchange={writeCustom} />
        {/if}
        {@render row("Period start shift")}
        <label class="relative">
          <Input type="number" step="1" bind:value={shiftStart} onchange={writeShift} aria-label="Period start shift, days" class="num h-8 pr-11 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
          <span class="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">days</span>
        </label>
        {@render row("Period end shift")}
        <label class="relative">
          <Input type="number" step="1" bind:value={shiftEnd} onchange={writeShift} aria-label="Period end shift, days" class="num h-8 pr-11 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
          <span class="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">days</span>
        </label>
        {#if byMonth}
          {@const unit = c.group === "year" ? "Year" : "Month"}
          {@render row(`${unit} start shift`)}
          <label class="relative">
            <Input type="number" step="1" bind:value={monthStart} onchange={writeMonthShift} aria-label="{unit} start shift, days" class="num h-8 pr-11 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
            <span class="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">days</span>
          </label>
          {@render row(`${unit} end shift`)}
          <label class="relative">
            <Input type="number" step="1" bind:value={monthEnd} onchange={writeMonthShift} aria-label="{unit} end shift, days" class="num h-8 pr-11 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
            <span class="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">days</span>
          </label>
        {/if}
        {@render row("Compare")}
        <AppSelect
          options={[{ value: "none", label: "No comparison" }, { value: "prev", label: "Previous period" }, { value: "yoy", label: "Same period last year" }]}
          value={c.compare}
          onchange={(v) => set({ compare: v })}
        />
      </div>
      {#if range === "inherit" || shifted || (byMonth && monthSpan)}
        <p class="text-muted-foreground text-xs">
          {#if range === "inherit"}Follows the dashboard: {view.dashboardRangeLabel}{shifted ? ", shifted" : ""}.{/if}
          {#if shifted && (view.window.from || view.window.to)}Covers <span class="text-foreground num">{day(view.window.from)} – {day(view.window.to)}</span>.{/if}
          {#if byMonth && monthSpan}This {c.group} runs <span class="text-foreground num">{monthSpan}</span>.{/if}
        </p>
      {/if}
    </section>

    <section class="grid gap-3 border-b px-5 py-5 [&>*]:min-w-0">
      <div class="flex items-center justify-between">
        <h2 class="eyebrow">Filters</h2>
        {#if activeFilters}
          <button class="text-muted-foreground hover:text-foreground text-xs" onclick={() => set({ inc: "", exc: "", q: null })}>
            Clear {activeFilters}
          </button>
        {/if}
      </div>
      <div class="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3">
        {@render row("Payee")}
        <Input value={c.filters.search ?? ""} placeholder="contains…" class="h-8" onchange={(e) => set({ q: e.currentTarget.value })} />
      </div>
      <Conditions title="Include" conds={include} fields={fieldsFor("inc")} options={valueOptions} onchange={(v) => write("inc", v)} />
      <Conditions title="Exclude" conds={exclude} fields={fieldsFor("exc")} options={valueOptions} orByDefault onchange={(v) => write("exc", v)} />
    </section>

    {#if c.metric !== "balance" && (showRows || showSort || showRunning || showLabels)}
    <section class="grid gap-3 px-5 py-5 [&>*]:min-w-0">
      <h2 class="eyebrow">Display</h2>
      <div class="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5">
        {#if showRows}
          {@render row("Rows")}
          <AppSelect options={limitOptions} value={c.limit ? String(c.limit) : ""} onchange={(v) => set({ limit: v })} />
        {/if}
        {#if showSort}
          {@render row("Sort by")}
          <Segmented size="xs" full items={sortItems} value={sortBy} onchange={(v) => set({ sortBy: v, sortDir: v === "date" ? "asc" : "desc" })} />
          {@render row("Order")}
          <Segmented size="xs" full items={orderItems} value={c.sort.dir} onchange={(v) => set({ sortDir: v })} />
        {/if}
        {#if showRunning}
          {@render row("Running total")}
          <div class="flex justify-end"><Switch checked={c.cumulative} onCheckedChange={(v) => set({ cum: v ? "1" : "0" })} aria-label="Running total" /></div>
        {/if}
        {#if c.chart === "bars" && c.metric === "net" && !c.cumulative}
          {@render row("Bars")}
          <Segmented size="xs" full items={[{ value: "0", label: "Both" }, { value: "1", label: "Saved" }]} value={c.display.single ? "1" : "0"} onchange={(v) => set({ single: v })} />
        {/if}
        {#if showLabels}
          {@render row("Amounts")}
          <div class="flex justify-end"><Switch checked={!!c.display.labels} onCheckedChange={(v) => set({ labels: v ? "1" : "0" })} aria-label="Amounts on columns" /></div>
        {/if}
      </div>
    </section>
    {/if}
  </aside>

  <div class="flex min-h-0 min-w-0 flex-col overflow-y-auto max-lg:order-first">
    {#if view.start}
      <Recipes onpick={useRecipe} />
    {:else}
    <div class="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
      <h2 class="eyebrow flex items-center gap-2">
        Preview
        {#if updating}<LoaderIcon class="text-muted-foreground size-3.5 animate-spin" aria-label="Updating" />{/if}
      </h2>
      <div class="flex items-center gap-2 max-lg:hidden">
        <span class="text-muted-foreground text-xs">Width</span>
        <Segmented size="xs" items={widthItems} value={String(width)} onchange={(v) => { width = Number(v); widthTouched = true; }} />
      </div>
    </div>
    {#if act.error}<p class="text-destructive px-6 pb-3 text-sm" role="alert">{act.error}</p>{/if}
    {#if view.alsoOn.length}
      <p class="text-muted-foreground flex items-center gap-1.5 px-6 pb-3 text-xs">
        <LayersIcon class="size-3.5" /> Also on {view.alsoOn.join(", ")} — saving changes it there too.
      </p>
    {/if}
    <div class="grid gap-4 px-6 pb-6">
      <section
        class="bg-card @container flex min-w-0 flex-col rounded-xs border shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-[width,opacity] max-lg:!w-full {updating ? 'opacity-60' : ''}"
        style="width: max(min(100%, 19rem), {(width / 12) * 100}%)"
      >
        <header class="grid gap-0.5 px-5 pt-4 pb-3">
          <input
            bind:value={name}
            oninput={() => (nameTouched = true)}
            placeholder="Name this widget"
            aria-label="Widget name"
            class="placeholder:text-muted-foreground/70 hover:bg-muted/60 focus:bg-muted/60 -mx-1.5 min-w-0 rounded px-1.5 py-0.5 bg-transparent text-[1.0625rem] font-semibold outline-none"
          />
          <span class="text-muted-foreground truncate text-xs">
            {#if c.chart !== "stat" && view.data.totals}
              {#if isCount}<span class="num">{hero.toLocaleString("en-GB")}</span> transactions{:else}<Money value={hero} currency={view.data.currency} tone={c.metric === "balance" ? "plain" : "auto"} class="!text-xs" /> {c.metric === "balance" ? "now" : "total"}{/if} ·
            {/if}
            {label(c.group)} · {view.rangeLabel}
          </span>
        </header>
        <div class="flex min-h-0 flex-col px-5 pb-5">
          <WidgetBody data={view.data} chart={c.chart} metric={c.metric} group={c.group} groupLabel={label(c.group)} height={width >= 8 ? 340 : 260} showValues={!!c.display.labels} single={!!c.display.single} cumulative={c.cumulative} detailed drillHref={previewDrill} />
        </div>
      </section>

      {#if c.chart !== "table" && view.data.rows.length}
        <details bind:open={numbersOpen} class="bg-card group/n rounded-xs border">
          <summary class="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-[0.9375rem] font-semibold select-none [&::-webkit-details-marker]:hidden">
            <ChevronIcon class="text-muted-foreground size-4 transition-transform group-open/n:rotate-90" />
            The numbers
            <span class="text-muted-foreground num ml-auto text-xs font-normal">{view.data.rows.length} {view.data.rows.length === 1 ? "row" : "rows"}</span>
          </summary>
          <div class="border-t px-4 py-3">
            <WidgetBody data={view.data} chart="table" metric={c.metric} groupLabel={label(c.group)} valueLabel={metricLabel} cumulative={c.cumulative} detailed drillHref={previewDrill} />
          </div>
        </details>
      {/if}
    </div>
    {/if}
  </div>

  <Summary data={view.data} config={c} {metricLabel} rangeLabel={view.rangeLabel} groupLabel={label(c.group)} />
</div>

<Dialog.Root bind:open={confirmDelete}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>Delete “{view.name}”?</Dialog.Title>
      <Dialog.Description>
        {#if view.alsoOn.length}It is also on {view.alsoOn.join(", ")}.{:else}It is only on {view.dashboardName}.{/if}
      </Dialog.Description>
    </Dialog.Header>
    <div class="grid gap-2">
      {#if view.onThisBoard}
        <form onsubmit={unplace}>
          <Button type="submit" disabled={saving} variant="outline" class="h-auto w-full flex-col items-start gap-0.5 py-2.5 text-left">
            <span class="font-medium">Remove from {view.dashboardName}</span>
            <span class="text-muted-foreground text-xs font-normal">It stays in your widget library.</span>
          </Button>
        </form>
      {/if}
      <form onsubmit={remove}>
        <Button type="submit" disabled={saving} variant="outline" class="text-destructive hover:text-destructive h-auto w-full flex-col items-start gap-0.5 py-2.5 text-left">
          <span class="font-medium">Delete everywhere</span>
          <span class="text-muted-foreground text-xs font-normal">From every dashboard and the library.</span>
        </Button>
      </form>
    </div>
  </Dialog.Content>
</Dialog.Root>
{/if}
