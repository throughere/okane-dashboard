<script lang="ts">
  import ChartAxes from "./chart-axes.svelte";
  import ChartFrame from "./chart-frame.svelte";
  import { Hover } from "./hover.svelte.ts";
  import { moneyText, axisLabels, axisText, niceScale, seriesColour, stackLines, textWidth, tickCount, widest, type Tip } from "./chart-utils.ts";

  let {
    name = "Area chart",
    rows,
    names,
    values,
    currency,
    isCount = false,
    minus = false,
    plain = false,
    height,
    hue = "var(--series-1)",
    hrefFor,
  }: {
    name?: string;
    rows: { key: string; label: string; value: number }[];
    names?: string[];
    values?: Record<string, number[]>;
    currency: number;
    isCount?: boolean;
    minus?: boolean;
    plain?: boolean;
    height?: number;
    hue?: string;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  let H = $state(0);
  const hover = new Hover<number>();

  const stacked = $derived(!!names?.length && !!values);
  const { full, short, figure } = $derived(moneyText(currency, isCount, minus, plain));

  const tops = $derived(
    rows.map((r) => {
      if (!stacked) return [r.value];
      let run = 0;
      return (values![r.key] ?? []).map((v) => (run += Math.max(0, v)));
    }),
  );
  const totals = $derived(tops.map((t) => t.at(-1) ?? 0));
  const plotH = $derived(H - 12 - 32);
  const scale = $derived(niceScale(Math.min(0, ...totals), Math.max(0, ...totals), true, tickCount(plotH)));
  const ticks = $derived(axisText(scale.ticks, currency, isCount));
  const ending = $derived(!stacked && W >= 480 && rows.length ? short(totals[totals.length - 1]) : "");
  const left = $derived(Math.ceil(widest(ticks)) + 10);
  const right = $derived(W - (ending ? Math.ceil(textWidth(ending, 13, 600)) + 12 : 6));
  const step = $derived(Math.max(0, right - left) / Math.max(rows.length - 1, 1));
  const x = (i: number) => (rows.length < 2 ? (left + right) / 2 : left + (i / (rows.length - 1)) * (right - left));
  const y = (v: number) => 12 + plotH - ((v - scale.lo) / (scale.hi - scale.lo)) * plotH;
  const labels = $derived(axisLabels(rows, x, W, step));
  const colour = (i: number) => (stacked ? seriesColour(names!, i) : hue);

  function band(si: number) {
    const upper = rows.map((_, i) => `${x(i)},${y(tops[i][si] ?? 0)}`);
    const lower = rows.map((_, i) => `${x(i)},${y(si ? (tops[i][si - 1] ?? 0) : 0)}`).reverse();
    return `M${upper.join(" L")} L${lower.join(" L")} Z`;
  }
  const line = (si: number) => rows.map((_, i) => `${i ? "L" : "M"}${x(i)},${y(tops[i][si] ?? 0)}`).join(" ");
  const shown = $derived(hover.at !== null && rows[hover.at] ? hover.at : rows.length === 1 || !stacked ? rows.length - 1 : null);

  const tip = $derived.by((): Tip | null => {
    const i = hover.at;
    const r = i === null ? undefined : rows[i];
    if (i === null || !r) return null;
    return {
      title: r.label,
      mark: { x0: x(i) - 5, x1: x(i) + 5, y0: y(totals[i]) - 5, y1: (stacked ? y(0) : y(totals[i])) + 5 },
      lines: stacked ? stackLines(names!, values![r.key] ?? [], totals[i], figure) : [{ ...figure(r.value), strong: true }],
      floor: 12 + plotH - 4,
      busy: (from, to) => {
        const ys = totals.flatMap((t, j) => (x(j) >= from - step && x(j) <= to + step ? [y(t)] : []));
        return { y0: Math.min(...ys), y1: Math.max(...ys) };
      },
    };
  });
</script>

<ChartFrame {height} bind:W bind:H {tip} legend={stacked ? names!.map((label, i) => ({ label, colour: colour(i) })) : []}>
  <svg width={W} height={H} role={hrefFor ? "group" : "img"} aria-roledescription="Area chart" aria-label={name} class="absolute inset-0 block">
    <ChartAxes {scale} {ticks} {labels} {y} {left} {right} {H} />
    {#if rows.length > 1}
      {#if stacked}
        {#each names! as _, si (si)}
          <path d={band(si)} fill={colour(si)} fill-opacity={hover.at === null ? 0.85 : 0.7} />
          <path d={line(si)} fill="none" stroke="var(--card)" stroke-width="1.5" stroke-linejoin="round" />
        {/each}
      {:else}
        <path d={band(0)} fill={hue} fill-opacity="0.16" />
        <path d={line(0)} fill="none" stroke={hue} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      {/if}
    {/if}
    {#if shown !== null && rows[shown]}
      {#if hover.at !== null}
        <line x1={x(shown)} x2={x(shown)} y1={12} y2={12 + plotH} stroke="var(--viz-axis)" stroke-opacity="0.5" />
      {/if}
      {#each tops[shown] as t, si (si)}
        {#if !stacked || values![rows[shown].key]?.[si]}<circle cx={x(shown)} cy={y(t)} r="4.5" fill={colour(si)} stroke="var(--card)" stroke-width="2" />{/if}
      {/each}
      {#if ending && hover.at === null}
        <text x={x(shown) + 9} y={y(totals[shown]) + 4.5} font-size="13" font-weight="600" fill="var(--foreground)" class="num">{ending}</text>
      {/if}
    {/if}
    {#each rows as r, i (r.key)}
      {@const from = Math.max(left - 12, x(i) - step / 2)}
      {@const width = Math.max(0, Math.min(W, x(i) + step / 2) - from)}
      {@const href = hrefFor?.(r.key)}
      {#if href}
        <a {href} aria-label="{r.label}: {full(totals[i])}" class="group/hit outline-none" {...hover.on(i)}>
          <rect x={from} y={12} {width} height={plotH} fill="transparent" stroke-width="2" class="group-focus-visible/hit:stroke-[var(--ring)]" />
        </a>
      {:else}
        <rect x={from} y={12} {width} height={plotH} fill="transparent" role="presentation" {...hover.over(i)} />
      {/if}
    {/each}
  </svg>
</ChartFrame>
