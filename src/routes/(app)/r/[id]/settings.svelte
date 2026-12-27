<script lang="ts">
  import { onDestroy } from "svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import DatePicker from "#lib/components/app/date-picker.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { chartIcon } from "#lib/components/app/chart-icons.ts";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { radioKeys } from "#lib/client/radio-keys.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { CHARTS, RANGE_PRESETS, WIDTHS, rangeKey } from "#lib/catalog.ts";
  import { canCompare, canDraw, canLimit, canRun, canSort, canSplit, groupsFor, isPaired, isPeriod, sortsFor, splitsFor } from "#lib/choices.ts";
  import { FILTER_FIELDS, live, type FilterCond, type FilterField } from "#lib/filters.ts";
  import { currencyAlpha } from "#lib/currency.ts";
  import type { pages } from "#lib/engine/index.ts";
  import Conditions, { type ValueOption } from "./conditions.svelte";
  import Days from "./days.svelte";
  import type { Patch } from "./url-state.svelte.ts";

  let {
    view,
    set,
    name = $bindable(),
    width = $bindable(),
    nameError = false,
    onenter,
  }: {
    view: ReturnType<typeof pages.report>;
    set: (patch: Patch) => void;
    name: string;
    width: number;
    nameError?: boolean;
    onenter: () => void;
  } = $props();

  const c = $derived(view.config);
  const balance = $derived(c.metric === "balance");

  const SECTIONS: Record<string, string> = {
    month: "Time", year: "Time", weekday: "Time", day: "Time",
    category: "Details", categoryGroup: "Details", description: "Details", mcc: "Details",
    account: "Accounts", provider: "Accounts", currency: "Accounts",
  };
  function asOptions(keys: readonly string[]): Option[] {
    const several = new Set(keys.map((k) => SECTIONS[k])).size > 1;
    return keys.map((k) => ({ value: k, label: view.groupLabels[k as keyof typeof view.groupLabels], group: several ? SECTIONS[k] : undefined }));
  }
  const metricLabel = $derived(view.metrics.find((m) => m.id === c.metric)!.label);
  const groups = $derived(asOptions([...groupsFor(c.metric, c.chart), ...(c.group === "mcc" ? ["mcc"] : [])]));
  const splits = $derived(asOptions(splitsFor(c.group)));

  const longDates = $derived(c.range.mode === "inherit" && view.dashboardDates);
  const ranges = $derived<Option[]>([
    { value: "inherit", label: view.dashboardDates ? "Same as dashboard" : `Dashboard · ${view.dashboardRangeLabel}` },
    ...RANGE_PRESETS.flatMap((p) => (p.value === "lastmonth" ? [p, { value: "month", label: "One month" }] : [p])),
    { value: "custom", label: "Custom" },
  ]);
  const range = $derived.by(() => {
    const key = rangeKey(c.range);
    return key.startsWith("m:") ? "month" : key;
  });
  const today = $derived(view.today);
  function pickRange(v: string) {
    if (v === "month") {
      const [y, m] = (view.window.to && view.window.to < today ? view.window.to : today).split("-");
      set({ range: `m:${y}-${m}`, from: null, to: null });
    } else if (v === "custom") {
      const { from, to } = view.window;
      set({ range: null, from: from ?? `${view.firstYear}-01-01`, to: to && to < today ? to : today });
    } else set({ range: v, from: null, to: null });
  }
  const months = $derived.by<Option[]>(() => {
    const out: Option[] = [];
    const [year, month] = today.split("-").map(Number);
    for (let y = year; y >= view.firstYear; y--)
      for (let m = y === year ? month : 12; m >= 1; m--)
        out.push({
          value: `${y}-${String(m).padStart(2, "0")}`,
          label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
          group: String(y),
        });
    return out;
  });

  const monthMoves = $derived(!balance && c.chart !== "stat" && (c.group === "month" || c.group === "year"));
  const rangeMoves = $derived(!!(view.window.from || view.window.to));
  const moved = $derived(!!(c.offset || (monthMoves && c.monthShift)));
  let moving = $state(false);
  const shiftOf = $derived({ from: c.offset?.start ?? 0, to: c.offset?.end ?? 0, start: c.monthShift?.start ?? 0, end: c.monthShift?.end ?? 0 });
  const monthSpan = $derived.by(() => {
    const DAY = 86_400_000;
    const [y, m] = today.split("-").map(Number);
    const yearly = c.group === "year";
    const first = Date.UTC(y, yearly ? 0 : m - 1, 1), next = yearly ? Date.UTC(y + 1, 0, 1) : Date.UTC(y, m, 1);
    const day = (t: number) => new Date(t).toISOString().slice(0, 10);
    return { from: day(first + shiftOf.start * DAY), to: day(next + (Math.min(shiftOf.start, shiftOf.end) - 1) * DAY) };
  });

  type Kind = "include" | "exclude";
  const FIELDS = { include: "inc", exclude: "exc" } as const;
  const write = (k: Kind, conds: FilterCond[]) => set({ [FIELDS[k]]: JSON.stringify(conds) });
  const fieldsFor = (k: Kind) => FILTER_FIELDS.filter((f) => !balance || k === "exclude" || f.id === "provider" || f.id === "account");
  const include = $derived(c.filters.include ?? []);
  const exclude = $derived(c.filters.exclude ?? []);
  const active = $derived(
    (!balance && !!c.filters.search) || live(exclude).length > 0 || live(include).some((x) => fieldsFor("include").some((f) => f.id === x.field)),
  );
  const grouped = $derived(view.categories.some((x) => x.group));
  const values = $derived<Record<FilterField, ValueOption[]>>({
    category: [
      { value: "", label: "Uncategorised" },
      ...view.categories.map((x) => ({ value: x.name, label: x.name, group: x.group ?? (grouped ? "No group" : undefined) })),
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

  let timer: ReturnType<typeof setTimeout> | undefined;
  function findPayee(text: string, wait = 250) {
    clearTimeout(timer);
    timer = setTimeout(() => set({ q: text }), wait);
  }
  onDestroy(() => clearTimeout(timer));

  const LIMITS: Option[] = [{ value: "0", label: "Show all" }, ...[5, 8, 10, 12, 15, 20, 30].map((n) => ({ value: String(n), label: `Top ${n}` }))];
  const limits = $derived(c.limit && !LIMITS.some((o) => o.value === String(c.limit)) ? [...LIMITS, { value: String(c.limit), label: `Top ${c.limit}` }] : LIMITS);
  const sorts = $derived(sortsFor(c, db.weekStart).map((s) => ({ value: `${s.by}:${s.dir}`, label: s.label })));

  const compares = $derived<Option[]>([
    { value: "none", label: "None" },
    ...(balance ? [{ value: "prev", label: "Start of period" }] : [{ value: "prev", label: "Previous period" }, { value: "yoy", label: "Last year" }]),
  ]);

  const sized = $derived(view.isNew || view.onThisBoard);
  const extras = $derived(canLimit(c) || canSort(c) || canRun(c) || c.chart === "stacked" || c.chart === "bars");

  const SECTION = "border-b px-4 py-4 max-lg:last:border-b-0";
  const FORM = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-2.5";
</script>

{#snippet label(text: string, id?: string)}
  <label for={id} class="text-muted-foreground text-[0.9375rem]">{text}</label>
{/snippet}

{#snippet dates(from: string | null, to: string | null)}
  <p class="num text-muted-foreground col-span-full -mt-1 text-right text-xs">{from ? showDay(from) : "…"} – {to ? showDay(to) : "…"}</p>
{/snippet}

{#snippet toggle(text: string, id: string, on: boolean, key: string)}
  <div class="col-span-full flex h-8 items-center justify-between gap-3 pointer-coarse:h-9">
    <label for={id} class="text-muted-foreground flex h-full flex-1 items-center text-[0.9375rem]">{text}</label>
    <Switch {id} checked={on} onCheckedChange={(v) => set({ [key]: v ? "1" : "0" })} />
  </div>
{/snippet}

<aside class="settings min-w-0">
  <section class="{SECTION} grid gap-1.5">
    {@render label("Name", "widget-name")}
    <Input id="widget-name" bind:value={name} aria-invalid={nameError} autocomplete="off" onkeydown={(e: KeyboardEvent) => e.key === "Enter" && !e.isComposing && onenter()} />
    {#if nameError}<p class="text-destructive text-sm" role="alert">Enter a name</p>{/if}
    {#if view.alsoOn.length}<p class="text-muted-foreground text-xs">Also on {view.alsoOn.join(", ")}. It changes there too.</p>{/if}
  </section>

  <section class={SECTION}>
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="grid grid-cols-4 gap-1.5 sm:max-lg:grid-cols-6" role="radiogroup" aria-label="Chart" onkeydown={radioKeys}>
      {#each CHARTS as ch (ch.id)}
        {@const Icon = chartIcon(ch.id)}
        {@const on = c.chart === ch.id}
        {@const can = canDraw(c.metric, ch.id)}
        <button
          type="button"
          role="radio"
          aria-checked={on}
          tabindex={on ? 0 : -1}
          disabled={!can}
          title={can ? undefined : `Not for ${metricLabel.toLowerCase()}`}
          class="grid h-14 min-w-0 place-items-center content-center gap-1 rounded-md border text-[0.8125rem] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 {on
            ? 'border-foreground/70 bg-accent text-foreground'
            : 'text-muted-foreground enabled:hover:text-foreground enabled:hover:bg-accent/50 border-transparent'}"
          onclick={() => set({ chart: ch.id })}
        >
          <Icon class="size-4" /><span>{ch.label}</span>
        </button>
      {/each}
    </div>
  </section>

  <section class="{SECTION} grid gap-2.5">
    <div class={FORM}>
      {@render label("Show", "widget-metric")}
      <AppSelect id="widget-metric" options={view.metrics.map((m) => ({ value: m.id, label: m.label }))} value={c.metric} onchange={(v) => set({ metric: v })} />
      {#if c.chart !== "stat"}
        {@render label("Group by", "widget-group")}
        <AppSelect id="widget-group" options={groups} value={c.group} onchange={(v) => set(isPeriod(v) === isPeriod(c.group) ? { group: v } : { group: v, sortBy: null, sortDir: null })} />
      {/if}
      {#if canSplit(c)}
        {@render label("Split by", "widget-split")}
        <AppSelect
          id="widget-split"
          options={c.chart === "area" ? [{ value: "none", label: "Nothing" }, ...splits] : splits}
          value={c.split ?? "none"}
          onchange={(v) => set({ split: v, group: c.group })}
        />
      {/if}
      {@render label("Period", "widget-range")}
      <AppSelect id="widget-range" options={ranges} value={range} onchange={pickRange} />
      {#if longDates && !moving && !moved}{@render dates(view.window.from, view.window.to)}{/if}
      {#if c.range.mode === "month"}
        {@render label("Month", "widget-month")}
        <AppSelect id="widget-month" options={months} value={c.range.month} onchange={(v) => set({ range: `m:${v}` })} />
      {:else if c.range.mode === "static"}
        {@const { from, to } = c.range}
        {@render label("From", "widget-from")}
        <DatePicker id="widget-from" value={from} onchange={(v) => set({ from: v, to })} />
        {@render label("To", "widget-to")}
        <DatePicker id="widget-to" value={to} onchange={(v) => set({ from, to: v })} />
      {/if}
      {#if canCompare(c) && view.window.from}
        {@render label("Compare", "widget-compare")}
        <AppSelect id="widget-compare" options={compares} value={c.compare === "yoy" && balance ? "prev" : c.compare} onchange={(v) => set({ compare: v })} />
      {/if}
      {@render label("Currency", "widget-currency")}
      <CurrencyPicker
        id="widget-currency"
        extra={[{ value: "board", label: `Dashboard · ${currencyAlpha(view.dashboardCurrency)}` }]}
        pinned={view.currencies}
        value={String(c.display.currency ?? "board")}
        onchange={(v) => set({ currency: v })}
      />
    </div>
    {#if (moving || moved) && (rangeMoves || monthMoves)}
      <div class="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-x-2 gap-y-2.5">
        {#if rangeMoves}
          {@render label("Move start, days", "widget-start")}
          <Days id="widget-start" value={shiftOf.from} onchange={(v) => set({ offS: v, offE: String(shiftOf.to) })} />
          {@render label("Move end, days", "widget-end")}
          <Days id="widget-end" value={shiftOf.to} onchange={(v) => set({ offS: String(shiftOf.from), offE: v })} />
          {@render dates(view.window.from, view.window.to)}
        {/if}
        {#if monthMoves}
          {@const unit = c.group === "year" ? "year" : "month"}
          {@render label(`Move ${unit} start, days`, "widget-month-start")}
          <Days id="widget-month-start" value={shiftOf.start} onchange={(v) => set({ mS: v, mE: String(shiftOf.end) })} />
          {@render label(`Move ${unit} end, days`, "widget-month-end")}
          <Days id="widget-month-end" value={shiftOf.end} onchange={(v) => set({ mS: String(shiftOf.start), mE: v })} />
          {@render dates(monthSpan.from, monthSpan.to)}
        {/if}
      </div>
    {:else if rangeMoves || monthMoves}
      <Button variant="ghost" size="sm" class="text-muted-foreground -my-1 -mr-2 gap-1 justify-self-end px-2 font-normal pointer-coarse:h-9" onclick={() => (moving = true)}><PlusIcon class="size-3.5" />Move dates</Button>
    {/if}
  </section>

  {#if sized || extras}<section class="{SECTION} {extras ? '' : 'max-lg:hidden'}">
    <div class={FORM}>
      {#if sized}
        <span class="text-muted-foreground text-[0.9375rem] max-lg:hidden">Width</span>
        <div class="max-lg:hidden"><Segmented label="Width" size="xs" full items={WIDTHS.map((o) => ({ value: String(o.w), label: o.short }))} value={String(width)} onchange={(v) => (width = Number(v))} /></div>
      {/if}
      {#if canLimit(c)}
        {@render label("Limit", "widget-limit")}
        <AppSelect id="widget-limit" options={limits} value={String(c.limit ?? 0)} onchange={(v) => set({ limit: v })} />
      {/if}
      {#if canSort(c)}
        {@render label("Order", "widget-order")}
        <AppSelect id="widget-order" options={sorts} value={`${c.sort.by}:${c.sort.dir}`} onchange={(v) => { const [sortBy, sortDir] = v.split(":"); set({ sortBy, sortDir }); }} />
      {/if}
      {#if c.chart === "bars" && c.metric === "net" && !c.cumulative}
        {@render label("Columns")}
        <Segmented label="Columns" size="xs" full items={[{ value: "0", label: "Both" }, { value: "1", label: "Net" }]} value={c.display.single ? "1" : "0"} onchange={(v) => set({ single: v })} />
      {/if}
      {#if canRun(c)}{@render toggle("Running total", "widget-running", c.cumulative, "cum")}{/if}
      {#if c.chart === "stacked" || (c.chart === "bars" && !isPaired(c))}{@render toggle("Show amounts", "widget-amounts", !!c.display.labels, "labels")}{/if}
    </div>
  </section>{/if}

  <section class="{SECTION} grid gap-3">
    <div class="flex h-5 items-center justify-between">
      <h2 class="text-[0.9375rem] font-medium">Filters</h2>
      {#if active}
        <Button variant="ghost" size="sm" class="text-muted-foreground -my-2 -mr-2 px-2 font-normal pointer-coarse:h-9" onclick={() => { clearTimeout(timer); set({ inc: "", exc: "", q: "" }); }}>Clear</Button>
      {/if}
    </div>
    {#if !balance}
      <div class={FORM}>
        {@render label("Payee", "widget-payee")}
        <Input id="widget-payee" value={c.filters.search ?? ""} placeholder="Contains" autocomplete="off" oninput={(e) => findPayee(e.currentTarget.value)} onchange={(e) => findPayee(e.currentTarget.value, 0)} />
      </div>
    {/if}
    <Conditions title="Include" conds={include} fields={fieldsFor("include")} options={values} onchange={(v) => write("include", v)} />
    <Conditions title="Exclude" conds={exclude} fields={fieldsFor("exclude")} options={values} orByDefault onchange={(v) => write("exclude", v)} />
  </section>
</aside>

<style>
  .settings :global(:is([data-slot="select-trigger"], [data-slot="popover-trigger"], [data-slot="input"])) {
    font-size: 0.9375rem;
  }
  @media (max-width: 22.5rem) {
    .settings :global(:is([data-slot="select-trigger"], [data-slot="popover-trigger"])) {
      font-size: 0.875rem;
    }
  }
  @media (pointer: coarse) {
    .settings :global(:is([data-slot="select-trigger"], [data-slot="popover-trigger"], [data-slot="input"])) {
      height: 2.25rem;
    }
  }
</style>
