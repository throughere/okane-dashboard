<script lang="ts">
  import { endLabelRoom, labelStep, niceScale, shortNumber, SERIES, compactMoney } from "./chart-utils.ts";
  import { formatMoney } from "#lib/currency.ts";

  let {
    rows,
    names,
    values,
    currency,
    isCount = false,
    height = 260,
    hue = "var(--series-1)",
    hrefFor,
  }: {
    rows: { key: string; label: string; value: number }[];
    names?: string[];
    values?: Record<string, number[]>;
    currency: number;
    isCount?: boolean;
    height?: number;
    hue?: string;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  let hovered = $state<number | null>(null);

  const stacked = $derived(!!names?.length && !!values);
  const short = (v: number) => (isCount ? v.toLocaleString("en-GB") : compactMoney(v, currency));
  const PAD = $derived({ top: 12, right: stacked ? 8 : endLabelRoom(short(rows.at(-1)?.value ?? 0)), bottom: 28, left: 56 });
  const tops = $derived(
    rows.map((r) => {
      if (!stacked) return [r.value];
      let run = 0;
      return (values![r.key] ?? []).map((v) => (run += Math.max(0, v)));
    }),
  );
  const totals = $derived(tops.map((t) => t.at(-1) ?? 0));
  const scale = $derived(niceScale(Math.min(0, ...tops.flat()), Math.max(0, ...tops.flat())));
  const plotW = $derived(Math.max(0, W - PAD.left - PAD.right));
  const plotH = $derived(height - PAD.top - PAD.bottom);
  const x = (i: number) => PAD.left + (rows.length < 2 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - ((v - scale.lo) / (scale.hi - scale.lo)) * plotH;
  const slot = $derived(plotW / Math.max(rows.length, 1));
  const every = $derived(labelStep(rows, plotW));
  const colour = (i: number) => (names?.[i] === "Other" ? "var(--viz-neutral)" : SERIES[i % SERIES.length]);
  const fmt = (v: number) => (isCount ? v.toLocaleString("en-GB") : formatMoney(v, currency));
  const axisLabel = (v: number) => (isCount ? v.toLocaleString("en-GB") : shortNumber(v, currency));

  function band(si: number) {
    const upper = rows.map((_, i) => `${x(i)},${y(tops[i][si] ?? 0)}`);
    const lower = rows.map((_, i) => `${x(i)},${y(si ? (tops[i][si - 1] ?? 0) : 0)}`).reverse();
    return `M${upper.join(" L")} L${lower.join(" L")} Z`;
  }
  const line = (si: number) => rows.map((_, i) => `${i ? "L" : "M"}${x(i)},${y(tops[i][si] ?? 0)}`).join(" ");
</script>

<div class="relative w-full" bind:clientWidth={W} style="height: {height}px">
  {#if W && rows.length}
    <svg width={W} {height} role="img" aria-label="Area chart" class="block" onmouseleave={() => (hovered = null)}>
      {#each scale.ticks as t (t)}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 && scale.lo < 0 ? "var(--viz-axis)" : "var(--viz-grid)"} stroke-opacity={t === 0 && scale.lo < 0 ? 0.3 : 1} />
        <text x={PAD.left - 8} y={y(t) + 3.5} text-anchor="end" font-size="13" fill="var(--viz-axis)">{axisLabel(t)}</text>
      {/each}
      {#if stacked}
        {#each names! as _, si (si)}
          <path d={band(si)} fill={colour(si)} fill-opacity={hovered === null ? 0.85 : 0.7} />
          <path d={line(si)} fill="none" stroke="var(--card)" stroke-width="1.5" stroke-linejoin="round" />
        {/each}
      {:else}
        <path d={band(0)} fill={hue} fill-opacity="0.16" />
        <path d={line(0)} fill="none" stroke={hue} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        {#if hovered === null}
          {@const last = rows.length - 1}
          <circle pointer-events="none" cx={x(last)} cy={y(totals[last])} r="4" fill={hue} stroke="var(--card)" stroke-width="2" />
          <text x={x(last) + 9} y={y(totals[last]) + 4} font-size="13" font-weight="600" fill="var(--foreground)" class="num">{short(totals[last])}</text>
        {/if}
      {/if}
      {#each rows as r, i (r.key)}
        {#if (i % every === 0 && rows.length - 1 - i >= every) || i === rows.length - 1}
          <text x={x(i)} y={height - 8} text-anchor={i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle"} font-size="13" fill="var(--viz-axis)">{r.label}</text>
        {/if}
        {@const href = hrefFor?.(r.key)}
        {#if href}
          <a {href} aria-label="{r.label}: {fmt(totals[i])}" class="group/hit outline-none" onfocus={() => (hovered = i)} onblur={() => (hovered = null)}>
            <rect x={x(i) - slot / 2} y={PAD.top} width={slot} height={plotH} fill="transparent" stroke-width="2" role="presentation"
              class="group-focus-visible/hit:stroke-[var(--ring)]" onmouseenter={() => (hovered = i)} />
          </a>
        {:else}
          <rect x={x(i) - slot / 2} y={PAD.top} width={slot} height={plotH} fill="transparent" role="presentation"
            onmouseenter={() => (hovered = i)} />
        {/if}
      {/each}
      {#if hovered !== null}
        <line pointer-events="none" x1={x(hovered)} x2={x(hovered)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--viz-axis)" stroke-opacity="0.5" />
        {#each tops[hovered] as t, si (si)}
          <circle pointer-events="none" cx={x(hovered)} cy={y(t)} r="4" fill={stacked ? colour(si) : hue} stroke="var(--card)" stroke-width="2" />
        {/each}
      {/if}
    </svg>

    {#if hovered !== null && rows[hovered]}
      {@const r = rows[hovered]}
      <div
        class="bg-popover text-popover-foreground pointer-events-none absolute top-1 z-10 grid min-w-44 gap-1 rounded-md border px-3 py-2 text-xs shadow-md"
        style="left: {Math.min(Math.max(x(hovered), 100), W - 100)}px; transform: translateX(-50%)"
      >
        <span class="font-semibold">{r.label}</span>
        {#if stacked}
          {#each names! as n, si (n)}
            {@const v = values![r.key]?.[si] ?? 0}
            {#if v}
              <span class="flex items-center justify-between gap-4">
                <span class="flex min-w-0 items-center gap-1.5"><i class="size-2 shrink-0 rounded-full" style="background: {colour(si)}"></i><span class="truncate">{n}</span></span>
                <span class="num">{fmt(v)}</span>
              </span>
            {/if}
          {/each}
          <span class="flex justify-between gap-4 border-t pt-1 font-medium"><span>Total</span><span class="num">{fmt(totals[hovered])}</span></span>
        {:else}
          <span class="num text-sm">{fmt(r.value)}</span>
        {/if}
      </div>
    {/if}
  {/if}
</div>
{#if stacked}
  <div class="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
    {#each names! as n, si (n)}
      <span class="flex items-center gap-1.5"><i class="size-2 rounded-full" style="background: {colour(si)}"></i>{n}</span>
    {/each}
  </div>
{/if}
