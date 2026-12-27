<script lang="ts">
  import ChartAxes from "./chart-axes.svelte";
  import ChartFrame from "./chart-frame.svelte";
  import { Hover } from "./hover.svelte.ts";
  import { moneyText, axisLabels, axisText, compactMoney, niceScale, textWidth, tickCount, widest, type Tip, type TipLine } from "./chart-utils.ts";

  let {
    name = "Line chart",
    rows,
    currency,
    height,
    isCount = false,
    minus = false,
    plain = false,
    hue = "var(--series-1)",
    hrefFor,
    zero = true,
    text,
    endLabel = true,
    notes,
  }: {
    name?: string;
    rows: { key?: string; label: string; value: number }[];
    currency: number;
    height?: number;
    isCount?: boolean;
    minus?: boolean;
    plain?: boolean;
    hue?: string;
    hrefFor?: (key: string) => string | undefined;
    zero?: boolean;
    text?: (v: number) => string;
    endLabel?: boolean;
    notes?: (key: string) => TipLine[];
  } = $props();

  const uid = $props.id();
  let W = $state(0);
  let H = $state(0);
  const hover = new Hover<number>();

  const { full, short, figure } = $derived(
    text ? { full: text, short: text, figure: (v: number) => ({ value: text(v), short: text(v) }) } : moneyText(currency, isCount, minus, plain),
  );

  const plotH = $derived(H - 12 - 32);
  const amounts = $derived(rows.map((r) => r.value));
  const scale = $derived(rows.length ? niceScale(Math.min(...amounts), Math.max(...amounts), zero, tickCount(plotH)) : niceScale(0, 0));
  const ticks = $derived(text ? scale.ticks.map(text) : axisText(scale.ticks, currency, isCount));
  const last = $derived(rows.at(-1)?.value ?? 0);
  const ending = $derived(endLabel && W >= 480 && rows.length ? (text ? text(last) : zero || isCount ? short(last) : compactMoney(last, currency, 2)) : "");
  const left = $derived(Math.ceil(widest(ticks)) + 10);
  const right = $derived(W - (ending ? Math.ceil(textWidth(ending, 13, 600)) + 12 : 6));
  const step = $derived(Math.max(0, right - left) / Math.max(rows.length - 1, 1));

  const x = (i: number) => (rows.length < 2 ? (left + right) / 2 : left + (i / (rows.length - 1)) * (right - left));
  const y = (v: number) => 12 + plotH - ((v - scale.lo) / (scale.hi - scale.lo)) * plotH;
  const base = $derived(y(Math.min(Math.max(0, scale.lo), scale.hi)));
  const path = $derived(rows.map((r, i) => `${i ? "L" : "M"}${x(i)},${y(r.value)}`).join(" "));
  const labels = $derived(axisLabels(rows, x, W, step));

  const tip = $derived.by((): Tip | null => {
    const i = hover.at;
    const r = i === null ? undefined : rows[i];
    if (i === null || !r) return null;
    const own = notes?.(r.key ?? "") ?? [];
    return {
      title: r.label,
      mark: { x0: x(i) - 5, x1: x(i) + 5, y0: y(r.value) - 5, y1: y(r.value) + 5 },
      lines: own.length ? own : [{ ...figure(r.value), strong: true }],
      floor: 12 + plotH - 4,
      busy: (from, to) => {
        const ys = rows.flatMap((p, j) => (x(j) >= from - step && x(j) <= to + step ? [y(p.value)] : []));
        return { y0: Math.min(...ys), y1: Math.max(...ys) };
      },
    };
  });
</script>

<ChartFrame {height} bind:W bind:H {tip}>
  <svg width={W} height={H} role={hrefFor ? "group" : "img"} aria-roledescription="Line chart" aria-label={name} class="absolute inset-0 block">
    <defs>
      <linearGradient id="{uid}-fill" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stop-color={hue} stop-opacity="0.14" />
        <stop offset="100%" stop-color={hue} stop-opacity="0" />
      </linearGradient>
    </defs>
    <ChartAxes {scale} {ticks} {labels} {y} {left} {right} {H} />
    {#if rows.length > 1}
      <path d="{path} L{x(rows.length - 1)},{base} L{x(0)},{base} Z" fill="url(#{uid}-fill)" />
      <path d={path} fill="none" stroke={hue} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
    {/if}
    {#if rows.length}
      {@const at = hover.at !== null && rows[hover.at] ? hover.at : rows.length - 1}
      {#if hover.at !== null}
        <line x1={x(at)} x2={x(at)} y1={12} y2={12 + plotH} stroke="var(--viz-axis)" stroke-opacity="0.5" />
      {/if}
      <circle cx={x(at)} cy={y(rows[at].value)} r="4.5" fill={hue} stroke="var(--card)" stroke-width="2" />
      {#if ending && hover.at === null}
        <text x={x(at) + 9} y={y(rows[at].value) + 4.5} font-size="13" font-weight="600" fill="var(--foreground)" class="num">{ending}</text>
      {/if}
    {/if}
    {#each rows as r, i (i)}
      {@const from = Math.max(left - 12, x(i) - step / 2)}
      {@const width = Math.max(0, Math.min(W, x(i) + step / 2) - from)}
      {@const href = r.key === undefined ? undefined : hrefFor?.(r.key)}
      {#if href}
        <a {href} aria-label="{r.label}: {full(r.value)}" class="group/hit outline-none" {...hover.on(i)}>
          <rect x={from} y={12} {width} height={plotH} fill="transparent" stroke-width="2" class="group-focus-visible/hit:stroke-[var(--ring)]" />
        </a>
      {:else}
        <rect x={from} y={12} {width} height={plotH} fill="transparent" role="presentation" {...hover.over(i)} />
      {/if}
    {/each}
  </svg>
</ChartFrame>
