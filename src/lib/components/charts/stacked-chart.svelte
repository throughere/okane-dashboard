<script lang="ts">
  import { labelStep, niceScale, shortNumber, SERIES, colPath, compactMoney } from "./chart-utils.ts";
  import { formatMoney } from "#lib/currency.ts";

  let {
    rows,
    names,
    values,
    currency,
    isCount = false,
    height = 260,
    partialLast = false,
    showValues = false,
    hrefFor,
  }: {
    rows: { key: string; label: string }[];
    names: string[];
    values: Record<string, number[]>;
    currency: number;
    isCount?: boolean;
    height?: number;
    partialLast?: boolean;
    showValues?: boolean;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  const PAD = { top: 18, right: 4, bottom: 28, left: 52 };
  let W = $state(0);
  let hovered = $state<number | null>(null);

  const colour = (i: number) => (names[i] === "Other" ? "var(--viz-neutral)" : SERIES[i % SERIES.length]);
  const totals = $derived(rows.map((r) => (values[r.key] ?? []).reduce((a, v) => a + v, 0)));
  const scale = $derived(niceScale(0, Math.max(0, ...totals)));
  const plotW = $derived(Math.max(0, W - PAD.left - PAD.right));
  const plotH = $derived(height - PAD.top - PAD.bottom);
  const slot = $derived(rows.length ? plotW / rows.length : plotW);
  const barW = $derived(Math.max(3, Math.min(slot * 0.6, 24)));
  const y = (v: number) => PAD.top + plotH - (v / scale.hi) * plotH;
  const every = $derived(labelStep(rows, plotW));
  const fmt = (v: number) => (isCount ? v.toLocaleString("en-GB") : formatMoney(v, currency));
  const axisLabel = (v: number) => (isCount ? v.toLocaleString("en-GB") : shortNumber(v, currency));
</script>

<div class="relative w-full" bind:clientWidth={W} style="height: {height}px">
  {#if W}
    <svg width={W} {height} role="img" aria-label="Stacked columns" class="block">
      {#each scale.ticks as t (t)}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" />
        <text x={PAD.left - 8} y={y(t) + 3.5} text-anchor="end" font-size="13" fill="var(--viz-axis)">{axisLabel(t)}</text>
      {/each}
      {#each rows as r, i (r.key)}
        {@const cx = PAD.left + i * slot + slot / 2}
        {@const dim = (hovered !== null && hovered !== i) || (partialLast && i === rows.length - 1 && hovered !== i)}
        {#if hovered === i}
          <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="var(--muted)" opacity="0.7" />
        {/if}
        {@const vs = values[r.key] ?? []}
        {@const topSeg = vs.findLastIndex((v) => v > 0)}
        {#each vs as v, si (si)}
          {@const below = vs.slice(0, si).reduce((a, x) => a + x, 0)}
          {#if v > 0}
            {@const h = Math.max(0, y(below) - y(below + v) - (si > 0 ? 2 : 0))}
            {#if si === topSeg}
              <path d={colPath(cx - barW / 2, y(below + v), barW, h)} fill={colour(si)} opacity={dim ? 0.4 : 1} />
            {:else}
              <rect x={cx - barW / 2} y={y(below + v)} width={barW} height={h} fill={colour(si)} opacity={dim ? 0.4 : 1} />
            {/if}
          {/if}
        {/each}
        {#if showValues && slot >= 52 && totals[i]}
          <text x={cx} y={y(totals[i]) - 6} text-anchor="middle" font-size="13" fill="var(--muted-foreground)" class="num">
            {isCount ? totals[i] : compactMoney(totals[i], currency)}
          </text>
        {/if}
        {#if i % every === 0}
          <text x={cx} y={height - 8} text-anchor="middle" font-size="13" fill="var(--viz-axis)">{r.label}</text>
        {/if}
        {@const href = hrefFor?.(r.key)}
        {#if href}
          <a {href} aria-label="{r.label}: {fmt(totals[i])}" class="group/hit outline-none" onfocus={() => (hovered = i)} onblur={() => (hovered = null)}>
            <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" stroke-width="2" role="presentation"
              class="group-focus-visible/hit:stroke-[var(--ring)]"
              onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)} />
          </a>
        {:else}
          <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" role="presentation"
            onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)} />
        {/if}
      {/each}
      <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + plotH} y2={PAD.top + plotH} stroke="var(--viz-axis)" stroke-opacity="0.3" />
    </svg>

    {#if hovered !== null && rows[hovered]}
      {@const r = rows[hovered]}
      {@const cx = PAD.left + hovered * slot + slot / 2}
      <div
        class="bg-popover text-popover-foreground pointer-events-none absolute top-1 z-10 grid min-w-48 gap-1 rounded-md border px-3 py-2 text-xs shadow-md"
        style="left: {Math.min(Math.max(cx, 100), W - 100)}px; transform: translateX(-50%)"
      >
        <span class="font-semibold">{r.label}{#if partialLast && hovered === rows.length - 1}<span class="text-muted-foreground font-normal"> · so far</span>{/if}</span>
        {#each names as n, si (n)}
          {@const v = values[r.key]?.[si] ?? 0}
          {#if v}
            <span class="flex items-center justify-between gap-4">
              <span class="flex min-w-0 items-center gap-1.5"><i class="size-2 shrink-0 rounded-full" style="background: {colour(si)}"></i><span class="truncate">{n}</span></span>
              <span class="num">{fmt(v)}</span>
            </span>
          {/if}
        {/each}
        <span class="flex justify-between gap-4 border-t pt-1 font-medium"><span>Total</span><span class="num">{fmt(totals[hovered])}</span></span>
      </div>
    {/if}
  {/if}
</div>
<div class="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
  {#each names as n, si (n)}
    <span class="flex items-center gap-1.5"><i class="size-2 rounded-full" style="background: {colour(si)}"></i>{n}</span>
  {/each}
</div>
