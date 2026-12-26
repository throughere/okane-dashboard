<script lang="ts">
  import ChartAxes from "./chart-axes.svelte";
  import ChartFrame from "./chart-frame.svelte";
  import { Hover } from "./hover.svelte.ts";
  import { moneyText, axisLabels, axisText, barWidth, colPath, colPathDown, niceScale, tickCount, valueLabels, widest, type Tip } from "./chart-utils.ts";

  type Bar = { key: string; label: string; value: number; income: number; expense: number };

  let {
    name = "Column chart",
    rows,
    currency,
    height,
    mode = "paired",
    isCount = false,
    minus = false,
    hue,
    partialLast = false,
    showValues = false,
    hrefFor,
    notes,
  }: {
    name?: string;
    rows: Bar[];
    currency: number;
    height?: number;
    mode?: "paired" | "net";
    isCount?: boolean;
    minus?: boolean;
    hue?: string;
    partialLast?: boolean;
    showValues?: boolean;
    hrefFor?: (key: string) => string | undefined;
    notes?: (key: string) => { label: string; value: string; strong: boolean }[];
  } = $props();

  let W = $state(0);
  let H = $state(0);
  const hover = new Hover<number>();

  const paired = $derived(mode === "paired");
  const values = $derived(paired ? rows.flatMap((r) => [r.income, Math.abs(r.expense)]) : rows.map((r) => r.value));
  const low = $derived(Math.min(0, ...values));
  const { full, short } = $derived(moneyText(currency, isCount, minus));

  const bottom = $derived(showValues && !paired && low < 0 ? 46 : 32);
  const plotH = $derived(H - 18 - bottom);
  const scale = $derived(niceScale(low, Math.max(0, ...values), true, tickCount(plotH)));
  const ticks = $derived(axisText(scale.ticks, currency, isCount));
  const left = $derived(Math.ceil(widest(ticks)) + 10);
  const right = $derived(W - 2);
  const slot = $derived(Math.max(0, right - left) / Math.max(rows.length, 1));
  const barW = $derived(barWidth(slot, rows.length, paired));
  const x = (i: number) => left + i * slot + slot / 2;
  const y = (v: number) => 18 + ((scale.hi - v) / (scale.hi - scale.lo)) * plotH;
  const base = $derived(y(0));
  const labels = $derived(axisLabels(rows, x, W, slot));
  const amounts = $derived(showValues && !paired ? valueLabels(rows.map((r) => (r.value ? short(r.value) : "")), slot) : null);
  const split = $derived(barW < 6 ? barW * 0.1 : 1);
  const band = $derived(Math.min(slot, 160));
  const fill = (v: number) => hue ?? (v >= 0 ? "var(--viz-income)" : "var(--viz-expense)");
  const partial = (i: number) => partialLast && i === rows.length - 1;
  const earlier = $derived(rows.slice(0, -1).some((r) => r.value || r.income || r.expense));
  const describe = (r: Bar) =>
    paired ? `${r.label}: income ${full(r.income)}, spending ${full(r.expense)}` : `${r.label}: ${full(r.value)}`;

  const tip = $derived.by((): Tip | null => {
    const i = hover.at;
    const r = i === null ? undefined : rows[i];
    if (i === null || !r) return null;
    const half = Math.max(paired ? barW + 1 : barW / 2, amounts ? widest([amounts.texts[i]], amounts.size) / 2 : 0);
    const ends = paired ? [y(r.income), y(Math.abs(r.expense)), base] : [y(r.value), base];
    const line = (value: number, extra: object = {}) => ({ value: full(value), short: short(value), ...extra });
    const own = notes?.(r.key) ?? [];
    return {
      title: r.label,
      note: partial(i) ? "so far" : undefined,
      mark: { x0: x(i) - half, x1: x(i) + half, y0: Math.min(...ends), y1: Math.max(...ends) },
      lines: paired
        ? [
            line(r.income, { label: "Income", colour: "var(--viz-income)" }),
            line(r.expense, { label: "Spending", colour: "var(--viz-expense)" }),
            line(r.income + r.expense, { label: "Net", total: true }),
          ]
        : own.length ? own : [line(r.value, { strong: true })],
    };
  });
</script>

<ChartFrame
  {height}
  bind:W
  bind:H
  {tip}
  legend={paired ? [{ label: "Income", colour: "var(--viz-income)" }, { label: "Spending", colour: "var(--viz-expense)" }] : []}
>
  <svg width={W} height={H} role={hrefFor ? "group" : "img"} aria-roledescription="Column chart" aria-label={name} class="absolute inset-0 block">
    {#if hover.at !== null && rows[hover.at]}
      <rect x={x(hover.at) - band / 2} y={18} width={band} height={plotH} fill="var(--muted)" />
    {/if}
    <ChartAxes {scale} {ticks} {labels} {y} {left} {right} {H} />
    {#each rows as r, i (r.key)}
      {@const cx = x(i)}
      {@const opacity = (hover.at !== null && hover.at !== i) || (partial(i) && earlier && hover.at !== i) ? 0.4 : 1}
      {#if paired}
        <path d={colPath(cx - barW - split, y(r.income), barW, base - y(r.income))} fill="var(--viz-income)" {opacity} />
        <path d={colPath(cx + split, y(Math.abs(r.expense)), barW, base - y(Math.abs(r.expense)))} fill="var(--viz-expense)" {opacity} />
      {:else}
        <path
          d={r.value >= 0 ? colPath(cx - barW / 2, y(r.value), barW, base - y(r.value)) : colPathDown(cx - barW / 2, base, barW, y(r.value) - base)}
          fill={fill(r.value)}
          {opacity}
        />
        {#if amounts?.texts[i]}
          <text x={cx} y={r.value >= 0 ? y(r.value) - 6 : y(r.value) + 15} text-anchor="middle" font-size={amounts.size} fill="var(--muted-foreground)" class="num">{amounts.texts[i]}</text>
        {/if}
      {/if}
      {@const href = hrefFor?.(r.key)}
      {#if href}
        <a {href} aria-label={describe(r)} class="group/hit outline-none" {...hover.on(i)}>
          <rect x={left + i * slot} y={18} width={slot} height={plotH} fill="transparent" stroke-width="2" class="group-focus-visible/hit:stroke-[var(--ring)]" />
        </a>
      {:else}
        <rect x={left + i * slot} y={18} width={slot} height={plotH} fill="transparent" role="presentation" {...hover.over(i)} />
      {/if}
    {/each}
    <line x1={left} x2={right} y1={base} y2={base} stroke="var(--viz-axis)" stroke-opacity="0.3" />
  </svg>
</ChartFrame>
