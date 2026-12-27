<script lang="ts">
  import { tick } from "svelte";
  import { data as db } from "#lib/client/store.svelte.ts";
  import BarRow from "#lib/components/app/bar-row.svelte";
  import WidgetBody from "#lib/components/app/widget-body.svelte";
  import HeatmapChart from "#lib/components/charts/heatmap-chart.svelte";
  import { weekPlace } from "#lib/dates.ts";
  import type { ReportConfig, WidgetData } from "#lib/engine/widgets.ts";

  let { config, data }: { config: ReportConfig; data: WidgetData } = $props();

  type Row = WidgetData["rows"][number];
  const ROWS = 6;
  const WEEKS = 8;
  const PLOT = 110;
  const BIG = 300;

  const chart = $derived(config.chart);
  const folded = $derived(["ranked", "split", "donut", "treemap"].includes(chart));
  const drawn = $derived(["bars", "stacked", "line", "area", "treemap"].includes(chart));
  const filling = $derived(["ranked", "split", "heatmap", "stat"].includes(chart));
  let small = $state(false);
  let big = $state(false);
  const zoom = $derived(folded ? (small ? 0.72 : big ? 1 : 0.8) : chart === "stat" ? 1.25 : 1);

  let box = $state<HTMLElement>();
  let inner = $state<HTMLElement>();
  let rows = $state(ROWS);
  let weeks = $state(WEEKS);
  let height = $state(160);
  let bare = $state(false);

  function fold(all: Row[]): Row[] {
    if (all.length <= rows) return all;
    const rest = all.slice(rows - 1);
    const sum = (f: (r: Row) => number) => rest.reduce((a, r) => a + f(r), 0);
    return [
      ...all.slice(0, rows - 1),
      { key: "__other", label: `Other (${rest.length})`, value: sum((r) => r.value), income: sum((r) => r.income), expense: sum((r) => r.expense), count: sum((r) => r.count) },
    ];
  }

  function lastWeeks(all: Row[]): Row[] {
    const last = all.reduce((a, r) => (r.key > a ? r.key : a), "");
    const from = new Date(`${last}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - weekPlace(from.getUTCDay(), db.weekStart) - (weeks - 1) * 7);
    const first = from.toISOString().slice(0, 10);
    const start: Row = { key: first, label: "", value: 0, income: 0, expense: 0, count: 0 };
    return [...(all.some((r) => r.key === first) ? [] : [start]), ...all.filter((r) => r.key >= first)];
  }

  const shown = $derived<WidgetData>({ ...data, rows: folded ? fold(data.rows) : chart === "heatmap" && data.rows.length ? lastWeeks(data.rows) : data.rows });
  const biggest = $derived(Math.max(1, ...shown.rows.map((r) => Math.abs(r.value))));
  const sum = $derived(shown.rows.reduce((a, r) => a + Math.abs(r.value), 0) || 1);

  async function fit() {
    if (!box?.parentElement) return;
    const over = () => !!box && !!inner && inner.offsetHeight > box.clientHeight;
    const unread = () =>
      [...(inner?.querySelectorAll('[aria-label="Tiles"] > *') ?? [])].filter((t) => {
        const name = t.firstElementChild;
        return !name || name.scrollWidth > name.clientWidth || t.scrollHeight > t.clientHeight;
      }).length;
    const plot = async () => {
      if (!box) return;
      height = box.clientHeight;
      await tick();
      if (!inner) return;
      const room = height * 2 - inner.offsetHeight;
      bare = room < Math.min(height, PLOT);
      if (!bare) height = room;
    };
    rows = ROWS;
    bare = small = false;
    big = box.parentElement.clientHeight >= BIG;
    if (chart === "heatmap") weeks = Math.max(WEEKS, Math.min(53, Math.ceil((box.clientWidth - 30) / ((box.clientHeight - 20) / 7))));
    await tick();
    if (drawn) await plot();
    while (chart === "ranked" && rows < data.rows.length && !over()) (rows++, await tick());
    while ((chart === "ranked" || chart === "split") && rows > 2 && over()) (rows--, await tick());
    if (chart === "treemap") {
      let best = { rows, bad: unread() };
      while (best.bad && rows > 3) {
        rows--;
        await tick();
        const bad = unread();
        if (bad < best.bad) best = { rows, bad };
      }
      rows = best.rows;
      if (best.bad) {
        small = true;
        await tick();
        await plot();
      }
    }
    if (chart === "donut" && over()) bare = true;
  }

  let busy = false;
  let stale = false;
  async function measure() {
    stale = true;
    if (busy) return;
    busy = true;
    while (stale) {
      stale = false;
      await fit();
    }
    busy = false;
  }

  $effect(() => {
    void data;
    if (!box?.parentElement) return;
    const watch = new ResizeObserver(measure);
    watch.observe(box.parentElement);
    return () => watch.disconnect();
  });
</script>

<div class="pointer-events-none absolute inset-0 px-4 pb-4" aria-hidden="true" inert>
  <div class="grid h-full grid-cols-[minmax(0,1fr)] {chart === 'donut' ? 'items-center' : ''}" style:zoom bind:this={box}>
    <div class="preview min-w-0 {filling ? 'flex flex-col' : 'h-fit'} {chart}" class:bare bind:this={inner}>
      {#if chart === "ranked"}
        <div class="grid gap-x-3 {rows < data.rows.length ? 'flex-1' : ''}" style="grid-template-columns: minmax(0, 1fr) auto auto">
          {#each shown.rows as r (r.key)}
            <BarRow label={r.label} value={r.value} max={biggest} share={Math.abs(r.value) / sum} currency={data.currency} fill={r.key === "__other" ? "var(--viz-neutral)" : r.value >= 0 ? "var(--viz-income)" : "var(--viz-expense)"} under />
          {/each}
        </div>
      {:else if chart === "heatmap"}
        <HeatmapChart rows={shown.rows.map((r) => ({ ...r, value: Math.abs(r.value) }))} group={config.group} currency={data.currency} minus hue="var(--viz-expense)" legend={false} />
      {:else}
        <WidgetBody data={shown} {chart} metric={config.metric} group={config.group} height={drawn ? height : undefined} />
      {/if}
    </div>
  </div>
</div>

<style>
  .ranked :global(.grid-cols-subgrid) {
    padding-block: 0.1875rem;
  }
  .ranked :global(.grid-cols-subgrid:first-child) {
    padding-top: 0;
  }
  .ranked :global(.grid-cols-subgrid:last-child) {
    padding-bottom: 0;
  }
  .treemap :global(.truncate) {
    line-height: 1.2;
    white-space: normal;
  }
  .bare :global([data-chart] > ul),
  .bare.donut :global([data-chart] > :last-child) {
    display: none;
  }
</style>
