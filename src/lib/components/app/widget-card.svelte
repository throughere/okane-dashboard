<script lang="ts" module>
  export const saysPeriod = (name: string, period: string) => name.toLowerCase().includes(period.toLowerCase());
</script>

<script lang="ts">
  import { setContext } from "svelte";
  import WidgetBody from "./widget-body.svelte";
  import WidgetMenu, { type WidgetAction } from "./widget-menu.svelte";
  import Money from "./money.svelte";
  import ChangeChip from "./change-chip.svelte";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import GripIcon from "@lucide/svelte/icons/grip-vertical";
  import { chartWidth } from "#lib/catalog.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { change, pickMetric, versus } from "#lib/stat.ts";
  import type { WidgetData } from "#lib/engine/widgets.ts";
  import { formatNumber } from "#lib/numbers.ts";

  let {
    name,
    data,
    chart,
    metric,
    group = "category",
    labels = false,
    single = false,
    cumulative = false,
    groupLabel,
    valueLabel,
    pinned = false,
    compare,
    until,
    width = 6,
    columns = true,
    filterNote = "",
    boards = [],
    on = [],
    first = false,
    last = false,
    editHref,
    drillHref,
    ondragstart,
    ondragend,
    onaction,
  }: {
    name: string;
    data: WidgetData;
    chart: string;
    metric: string;
    group?: string;
    labels?: boolean;
    single?: boolean;
    cumulative?: boolean;
    groupLabel?: string;
    valueLabel?: string;
    pinned?: boolean;
    compare?: string;
    until?: string | null;
    width?: number;
    columns?: boolean;
    filterNote?: string;
    boards?: { id: string; name: string }[];
    on?: string[];
    first?: boolean;
    last?: boolean;
    editHref?: string;
    drillHref: (key: string | null) => string | undefined;
    ondragstart?: (e: DragEvent) => void;
    ondragend?: () => void;
    onaction?: (action: WidgetAction, fields?: { w?: number; dashboardId?: string }) => void;
  } = $props();

  const total = $derived(data.totals ? pickMetric(data.totals, metric) : null);
  const totalWord = $derived(
    metric === "balance" ? (until && until < db.ledger.today ? `on ${showDay(until)}` : "now")
      : metric === "count" ? (total === 1 ? "transaction" : "transactions")
      : metric === "net" ? "net" : "total",
  );
  const delta = $derived(chart === "stat" ? change(data, metric) : null);
  const period = $derived(pinned && !saysPeriod(name, data.rangeLabel) ? data.rangeLabel : "");
  setContext("versus", () => versus(metric, compare));
  const hint = $derived(filterNote ? `${name}\n${filterNote}` : name);

  const btn = "size-6";
  const tools = $derived(!!editHref && !!onaction);
  const size = "[--tools:5.75rem] @max-xs:[--tools:4.25rem] pointer-coarse:[--tools:2.75rem] pointer-coarse:pr-(--tools)";
  const room = "not-pointer-coarse:group-hover/panel:pr-(--tools) not-pointer-coarse:group-has-[[data-tools]:focus-within]/panel:pr-(--tools) not-pointer-coarse:group-has-[[data-state=open]]/panel:pr-(--tools)";
  const title = "min-w-0 truncate max-sm:line-clamp-2 max-sm:wrap-anywhere max-sm:whitespace-normal";
</script>

{#snippet grip()}
  {#if ondragstart}
    <span
      draggable="true"
      role="button"
      tabindex="-1"
      aria-label="Drag to move"
      title="Drag to move"
      class="text-muted-foreground hover:text-foreground hover:bg-muted hidden {btn} cursor-grab place-items-center rounded-md active:cursor-grabbing lg:pointer-fine:grid"
      {ondragstart}
      {ondragend}
    >
      <GripIcon class="pointer-events-none size-4" />
    </span>
  {/if}
{/snippet}

<section class="bg-card group/panel @container relative flex h-full min-w-0 flex-col rounded-xs border">
  {#if editHref && onaction}<div
    data-tools
    class="absolute top-[14px] right-3 z-10 flex h-6 items-center gap-0.5 transition-opacity pointer-coarse:top-1 pointer-coarse:right-0 pointer-coarse:h-auto
      opacity-0 group-hover/panel:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100"
  >
    {@render grip()}
    <a href={editHref} class="text-muted-foreground hover:text-foreground hover:bg-muted grid {btn} place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:hidden @max-xs:hidden" aria-label="Edit {name}" title="Edit">
      <PencilIcon class="size-3.5" />
    </a>
    <WidgetMenu {name} {editHref} {boards} {on} {width} {columns} full={Math.max(6, chartWidth(chart))} {first} {last} {onaction} class="{btn} pointer-coarse:size-11" />
  </div>{/if}

  {#if chart === "stat"}
    <header class="flex min-w-0 items-center gap-1.5 px-4 pt-4 max-sm:max-h-[3.8125rem] max-sm:flex-1 max-sm:items-start {tools ? `${size} ${room}` : ''}">
      <h2 class="text-muted-foreground text-[0.9375rem] font-medium {title}" title={hint}>
        {name}{#if period}<span class="font-normal">{` · ${period}`}</span>{/if}
      </h2>
      {#if delta !== null}<span class="inline-flex @max-[14rem]:hidden"><ChangeChip {delta} versus={versus(metric, compare)} {metric} /></span>{/if}
    </header>
    <div class="flex min-w-0 flex-1 flex-col px-4 pt-3 pb-4 pointer-coarse:[&_a]:after:absolute pointer-coarse:[&_a]:after:inset-0">
      <WidgetBody {name} {data} {chart} {metric} {group} {drillHref} changeInline={false} />
    </div>
  {:else}
    <header class="grid min-w-0 gap-1 px-4 pt-4 pb-4 {tools ? size : ''}">
      <h2 class="text-sm leading-5 font-semibold tracking-[-0.01em] {title} {tools ? room : ''}" title={hint}>{name}</h2>
      <p class="text-muted-foreground flex min-w-0 items-center gap-x-1.5 text-xs @max-[16rem]:flex-wrap">
        {#if chart !== "table" && total !== null}
          {@const totalHref = drillHref(null)}
          <svelte:element this={totalHref ? "a" : "span"} href={totalHref} class="relative shrink-0 {totalHref ? '-mx-1 rounded-xs px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring hover:underline pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-top-1 pointer-coarse:after:-bottom-3' : ''}">
            {#if metric === "count"}<span class="num text-foreground font-medium">{formatNumber(total)}</span>
            {:else}<Money value={total} currency={data.currency} tone={metric === "balance" ? "plain" : "auto"} class="!text-[length:inherit] font-medium" />{/if}
            {totalWord}
          </svelte:element>
        {/if}
        {#if period}
          {#if chart !== "table" && total !== null}<span aria-hidden="true" class="@max-[16rem]:hidden">·</span>{/if}
          <span class="truncate @max-[16rem]:basis-full">{period}</span>
        {/if}
      </p>
    </header>
    <div class="flex min-h-0 min-w-0 flex-1 flex-col px-4 pb-4 [--plot-min:260px] pointer-coarse:[&_[data-bar]]:min-h-10 max-sm:pointer-coarse:[&_[data-bar]]:min-h-12">
      <WidgetBody {name} {data} {chart} {metric} {group} {drillHref} showValues={labels} {single} {cumulative} {groupLabel} {valueLabel} />
    </div>
  {/if}
</section>
