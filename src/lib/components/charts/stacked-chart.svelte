<script lang="ts">
  import ChartAxes from "./chart-axes.svelte";
  import ChartFrame from "./chart-frame.svelte";
  import { Hover } from "./hover.svelte.ts";
  import { moneyText, axisLabels, axisText, barWidth, colPath, niceScale, seriesColour, stackLines, tickCount, valueLabels, widest, type Tip } from "./chart-utils.ts";

  let {
    name = "Stacked columns",
    rows,
    names,
    values,
    currency,
    isCount = false,
    minus = false,
    height,
    partialLast = false,
    showValues = false,
    hrefFor,
  }: {
    name?: string;
    rows: { key: string; label: string }[];
    names: string[];
    values: Record<string, number[]>;
    currency: number;
    isCount?: boolean;
    minus?: boolean;
    height?: number;
    partialLast?: boolean;
    showValues?: boolean;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  let H = $state(0);
  const hover = new Hover<number>();

  const { full, short, figure } = $derived(moneyText(currency, isCount, minus));

  const totals = $derived(rows.map((r) => (values[r.key] ?? []).reduce((a, v) => a + v, 0)));
  const plotH = $derived(H - 18 - 32);
  const scale = $derived(niceScale(0, Math.max(0, ...totals), true, tickCount(plotH)));
  const ticks = $derived(axisText(scale.ticks, currency, isCount));
  const left = $derived(Math.ceil(widest(ticks)) + 10);
  const right = $derived(W - 2);
  const slot = $derived(Math.max(0, right - left) / Math.max(rows.length, 1));
  const barW = $derived(barWidth(slot, rows.length));
  const gap = $derived(barW < 6 ? 1 : 2);
  const x = (i: number) => left + i * slot + slot / 2;
  const y = (v: number) => 18 + plotH - (v / scale.hi) * plotH;
  const base = $derived(y(0));
  const labels = $derived(axisLabels(rows, x, W, slot));
  const amounts = $derived(showValues ? valueLabels(totals.map((t) => (t ? short(t) : "")), slot) : null);
  const band = $derived(Math.min(slot, 160));
  const partial = (i: number) => partialLast && i === rows.length - 1;
  const earlier = $derived(totals.slice(0, -1).some((t) => t));

  const tip = $derived.by((): Tip | null => {
    const i = hover.at;
    const r = i === null ? undefined : rows[i];
    if (i === null || !r) return null;
    const half = Math.max(barW / 2, amounts ? widest([amounts.texts[i]], amounts.size) / 2 : 0);
    return {
      title: r.label,
      note: partial(i) ? "so far" : undefined,
      mark: { x0: x(i) - half, x1: x(i) + half, y0: y(totals[i]), y1: base },
      lines: stackLines(names, values[r.key] ?? [], totals[i], figure),
    };
  });
</script>

<ChartFrame {height} bind:W bind:H {tip} legend={names.map((label, i) => ({ label, colour: seriesColour(names, i) }))}>
  <svg width={W} height={H} role={hrefFor ? "group" : "img"} aria-roledescription="Stacked columns" aria-label={name} class="absolute inset-0 block">
    {#if hover.at !== null && rows[hover.at]}
      <rect x={x(hover.at) - band / 2} y={18} width={band} height={plotH} fill="var(--muted)" />
    {/if}
    <ChartAxes {scale} {ticks} {labels} {y} {left} {right} {H} />
    {#each rows as r, i (r.key)}
      {@const cx = x(i)}
      {@const opacity = (hover.at !== null && hover.at !== i) || (partial(i) && earlier && hover.at !== i) ? 0.4 : 1}
      {@const parts = values[r.key] ?? []}
      {@const top = parts.findLastIndex((v) => v > 0)}
      {#each parts as v, si (si)}
        {@const below = parts.slice(0, si).reduce((a, b) => a + b, 0)}
        {#if v > 0}
          {@const h = Math.max(0.5, y(below) - y(below + v) - (below > 0 ? gap : 0))}
          {#if si === top}
            <path d={colPath(cx - barW / 2, y(below + v), barW, h)} fill={seriesColour(names, si)} {opacity} />
          {:else}
            <rect x={cx - barW / 2} y={y(below + v)} width={barW} height={h} fill={seriesColour(names, si)} {opacity} />
          {/if}
        {/if}
      {/each}
      {#if amounts?.texts[i]}
        <text x={cx} y={y(totals[i]) - 6} text-anchor="middle" font-size={amounts.size} fill="var(--muted-foreground)" class="num">{amounts.texts[i]}</text>
      {/if}
      {@const href = hrefFor?.(r.key)}
      {#if href}
        <a {href} aria-label="{r.label}: {full(totals[i])}" class="group/hit outline-none" {...hover.on(i)}>
          <rect x={left + i * slot} y={18} width={slot} height={plotH} fill="transparent" stroke-width="2" class="group-focus-visible/hit:stroke-[var(--ring)]" />
        </a>
      {:else}
        <rect x={left + i * slot} y={18} width={slot} height={plotH} fill="transparent" role="presentation" {...hover.over(i)} />
      {/if}
    {/each}
    <line x1={left} x2={right} y1={base} y2={base} stroke="var(--viz-axis)" stroke-opacity="0.3" />
  </svg>
</ChartFrame>
