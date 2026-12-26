<script lang="ts">
  import { endLabelRoom, labelStep, niceScale, shortNumber, compactMoney } from "./chart-utils.ts";
  import { formatMoney, fromMinor } from "#lib/currency.ts";

  let {
    rows,
    currency,
    height = 260,
    isCount = false,
    hrefFor,
    zero = true,
    precise = false,
    endLabel = true,
    notes,
  }: {
    rows: { key?: string; label: string; value: number }[];
    currency: number;
    height?: number;
    isCount?: boolean;
    hrefFor?: (key: string) => string | undefined;
    zero?: boolean;
    precise?: boolean;
    endLabel?: boolean;
    notes?: (key: string) => { label: string; value: string; strong: boolean }[];
  } = $props();

  const uid = $props.id();
  const tip = (v: number) => (isCount ? v.toLocaleString("en-GB") : formatMoney(v, currency));
  const short = (v: number) => (isCount ? v.toLocaleString("en-GB") : precise ? formatMoney(v, currency) : compactMoney(v, currency));
  const axisLabel = (v: number) => {
    if (isCount) return v.toLocaleString("en-GB");
    if (zero) return shortNumber(v, currency);
    const step = fromMinor(scale.step, currency);
    return fromMinor(v, currency).toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : 2);
  };

  const PAD = $derived({ top: 12, right: endLabel ? endLabelRoom(short(rows.at(-1)?.value ?? 0), precise ? 76 : 60) : 8, bottom: 28, left: 56 });
  let W = $state(0);
  let hovered = $state<number | null>(null);

  const scale = $derived(
    rows.length
      ? niceScale(Math.min(...rows.map((r) => r.value)), Math.max(...rows.map((r) => r.value)), zero)
      : niceScale(0, 0),
  );
  const plotW = $derived(Math.max(0, W - PAD.left - PAD.right));
  const plotH = $derived(height - PAD.top - PAD.bottom);
  const slot = $derived(plotW / Math.max(rows.length, 1));

  const x = (i: number) => PAD.left + (rows.length < 2 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - ((v - scale.lo) / (scale.hi - scale.lo)) * plotH;
  const base = $derived(y(Math.min(Math.max(0, scale.lo), scale.hi)));
  const path = $derived(rows.map((r, i) => `${i ? "L" : "M"}${x(i)},${y(r.value)}`).join(" "));
  const area = $derived(rows.length ? `${path} L${x(rows.length - 1)},${base} L${x(0)},${base} Z` : "");
  const every = $derived(labelStep(rows, plotW));
</script>

<div class="relative w-full" bind:clientWidth={W} style="height: {height}px">
  {#if W}
    <svg width={W} {height} role="img" aria-label="Line chart" class="block" onmouseleave={() => (hovered = null)}>
      <defs>
        <linearGradient id="{uid}-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stop-color="var(--series-1)" stop-opacity="0.14" />
          <stop offset="100%" stop-color="var(--series-1)" stop-opacity="0" />
        </linearGradient>
      </defs>
      {#each scale.ticks as t (t)}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 && scale.lo < 0 ? "var(--viz-axis)" : "var(--viz-grid)"} stroke-opacity={t === 0 && scale.lo < 0 ? 0.3 : 1} />
        <text x={PAD.left - 8} y={y(t) + 3.5} text-anchor="end" font-size="13" fill="var(--viz-axis)">{axisLabel(t)}</text>
      {/each}
      <path d={area} fill="url(#{uid}-fill)" />
      <path d={path} fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      {#each rows as r, i (i)}
        {#if i === 0 || (i % every === 0 && i >= every * 1.5 && rows.length - 1 - i >= every * 1.5) || i === rows.length - 1}
          <text x={x(i)} y={height - 8} text-anchor={i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle"} font-size="13" fill="var(--viz-axis)">{r.label}</text>
        {/if}
        {@const href = r.key === undefined ? undefined : hrefFor?.(r.key)}
        {#if href}
          <a {href} aria-label="{r.label}: {tip(r.value)}" class="group/hit outline-none" onfocus={() => (hovered = i)} onblur={() => (hovered = null)}>
            <rect x={x(i) - slot / 2} y={PAD.top} width={slot} height={plotH} fill="transparent" stroke-width="2" role="presentation"
              class="group-focus-visible/hit:stroke-[var(--ring)]" onmouseenter={() => (hovered = i)} />
          </a>
        {:else}
          <rect x={x(i) - slot / 2} y={PAD.top} width={slot} height={plotH} fill="transparent" role="presentation"
            onmouseenter={() => (hovered = i)} />
        {/if}
      {/each}
      {#if hovered === null && rows.length}
        {@const last = rows[rows.length - 1]}
        <circle pointer-events="none" cx={x(rows.length - 1)} cy={y(last.value)} r="4" fill="var(--series-1)" stroke="var(--card)" stroke-width="2" />
        {#if endLabel}
          <text x={x(rows.length - 1) + 9} y={y(last.value) + 4} font-size="13" font-weight="600" fill="var(--foreground)" class="num">
            {short(last.value)}
          </text>
        {/if}
      {/if}
      {#if hovered !== null && rows[hovered]}
        <line pointer-events="none" x1={x(hovered)} x2={x(hovered)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--viz-axis)" stroke-opacity="0.5" />
        <circle pointer-events="none" cx={x(hovered)} cy={y(rows[hovered].value)} r="4.5" fill="var(--series-1)" stroke="var(--card)" stroke-width="2" />
      {/if}
    </svg>
    {#if hovered !== null && rows[hovered]}
      <div
        class="bg-popover pointer-events-none absolute top-1 z-10 grid gap-0.5 rounded-md border px-3 py-2 text-xs shadow-md"
        style="left: {Math.min(Math.max(x(hovered), notes ? 112 : 70), W - (notes ? 112 : 70))}px; transform: translateX(-50%)"
      >
        <span class="text-muted-foreground">{rows[hovered].label}</span>
        {#each notes?.(rows[hovered].key ?? "") ?? [] as n (n.label)}
          <span class="flex items-center justify-between gap-4 whitespace-nowrap {n.strong ? 'font-semibold' : 'text-muted-foreground'}"><span>{n.label}</span><span class="num">{n.value}</span></span>
        {:else}
          <span class="num font-semibold">{tip(rows[hovered].value)}</span>
        {/each}
      </div>
    {/if}
  {/if}
</div>
