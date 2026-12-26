<script lang="ts">
  import { labelStep, niceScale, shortNumber, colPath, colPathDown, compactMoney } from "./chart-utils.ts";
  import { formatMoney } from "#lib/currency.ts";

  type Bar = { key: string; label: string; value: number; income: number; expense: number };

  let {
    rows,
    currency,
    height = 260,
    mode = "paired",
    isCount = false,
    hue,
    partialLast = false,
    showValues = false,
    hrefFor,
    notes,
  }: {
    rows: Bar[];
    currency: number;
    height?: number;
    mode?: "paired" | "net";
    isCount?: boolean;
    hue?: string;
    partialLast?: boolean;
    showValues?: boolean;
    hrefFor?: (key: string) => string | undefined;
    notes?: (key: string) => { label: string; value: string; strong: boolean }[];
  } = $props();

  const PAD = { top: 18, right: 4, bottom: 28, left: 52 };
  let W = $state(0);
  let hovered = $state<number | null>(null);

  const paired = $derived(mode === "paired");
  const scale = $derived(
    paired
      ? niceScale(0, Math.max(0, ...rows.map((r) => Math.max(r.income, Math.abs(r.expense)))))
      : niceScale(Math.min(0, ...rows.map((r) => r.value)), Math.max(0, ...rows.map((r) => r.value))),
  );
  const plotW = $derived(Math.max(0, W - PAD.left - PAD.right));
  const plotH = $derived(height - PAD.top - PAD.bottom);
  const slot = $derived(rows.length ? plotW / rows.length : plotW);
  const barW = $derived(Math.max(2, Math.min(paired ? slot / 2 - 6 : slot * 0.6, 24)));
  const y = (v: number) => PAD.top + ((scale.hi - v) / (scale.hi - scale.lo)) * plotH;
  const zero = $derived(y(0));
  const every = $derived(labelStep(rows, plotW));
  const full = (v: number) => (isCount ? v.toLocaleString("en-GB") : formatMoney(v, currency));
  const short = (v: number) => (isCount ? v.toLocaleString("en-GB") : compactMoney(v, currency));
  const axisLabel = (v: number) => (isCount ? v.toLocaleString("en-GB") : shortNumber(v, currency));
  const fill = (v: number) => hue ?? (v >= 0 ? "var(--viz-income)" : "var(--viz-expense)");
  const describe = (r: Bar) =>
    paired ? `${r.label}: income ${full(r.income)}, spending ${full(r.expense)}` : `${r.label}: ${full(r.value)}`;
</script>

<div class="relative w-full" bind:clientWidth={W} style="height: {height}px">
  {#if W}
    <svg width={W} {height} role="img" aria-label="Column chart" class="block">
      {#each scale.ticks as t (t)}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" />
        <text x={PAD.left - 8} y={y(t) + 3.5} text-anchor="end" font-size="13" fill="var(--viz-axis)" class="num">
          {axisLabel(t)}
        </text>
      {/each}

      {#each rows as r, i (r.key)}
        {@const cx = PAD.left + i * slot + slot / 2}
        {@const dim = (hovered !== null && hovered !== i) || (partialLast && i === rows.length - 1 && hovered !== i)}
        {#if hovered === i}
          <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="var(--muted)" opacity="0.7" />
        {/if}
        {#if paired}
          <path d={colPath(cx - barW - 1, y(r.income), barW, zero - y(r.income))} fill="var(--viz-income)" opacity={dim ? 0.4 : 1} />
          <path d={colPath(cx + 1, y(Math.abs(r.expense)), barW, zero - y(Math.abs(r.expense)))} fill="var(--viz-expense)" opacity={dim ? 0.4 : 1} />
        {:else}
          <path
            d={r.value >= 0 ? colPath(cx - barW / 2, y(r.value), barW, zero - y(r.value)) : colPathDown(cx - barW / 2, zero, barW, y(r.value) - zero)}
            fill={fill(r.value)}
            opacity={dim ? 0.4 : 1}
          />
          {#if showValues && slot >= 52 && r.value}
            <text x={cx} y={r.value >= 0 ? y(r.value) - 6 : y(r.value) + 14} text-anchor="middle" font-size="13" fill="var(--muted-foreground)" class="num">{short(r.value)}</text>
          {/if}
        {/if}
        {#if i % every === 0}
          <text x={Math.min(cx, W - r.label.length * 3.8)} y={height - 8} text-anchor="middle" font-size="13" fill="var(--viz-axis)">{r.label}</text>
        {/if}
        {@const href = hrefFor?.(r.key)}
        {#if href}
          <a {href} aria-label={describe(r)} class="group/hit outline-none" onfocus={() => (hovered = i)} onblur={() => (hovered = null)}>
            <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" stroke-width="2" role="presentation"
              class="group-focus-visible/hit:stroke-[var(--ring)]"
              onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)} />
          </a>
        {:else}
          <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" role="presentation"
            onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)} />
        {/if}
      {/each}
      <line x1={PAD.left} x2={W - PAD.right} y1={zero} y2={zero} stroke="var(--viz-axis)" stroke-opacity="0.3" />
    </svg>

    {#if hovered !== null && rows[hovered]}
      {@const r = rows[hovered]}
      {@const partial = partialLast && hovered === rows.length - 1}
      {@const cx = PAD.left + hovered * slot + slot / 2}
      <div
        class="bg-popover text-popover-foreground pointer-events-none absolute top-1 z-10 grid {paired ? 'min-w-44' : ''} gap-1 rounded-md border px-3 py-2 text-xs shadow-md"
        style="left: {Math.min(Math.max(cx, notes ? 112 : 90), W - (notes ? 112 : 90))}px; transform: translateX(-50%)"
      >
        <span class="font-semibold whitespace-nowrap">{r.label}{#if partial}<span class="text-muted-foreground font-normal"> · so far</span>{/if}</span>
        {#if paired}
          <span class="flex items-center justify-between gap-4"><span class="flex items-center gap-1.5"><i class="size-2 rounded-full" style="background: var(--viz-income)"></i>Income</span><span class="num">{full(r.income)}</span></span>
          <span class="flex items-center justify-between gap-4"><span class="flex items-center gap-1.5"><i class="size-2 rounded-full" style="background: var(--viz-expense)"></i>Spending</span><span class="num">{full(r.expense)}</span></span>
          <span class="flex items-center justify-between gap-4 border-t pt-1 font-medium"><span>Net</span><span class="num">{full(r.income + r.expense)}</span></span>
        {:else}
          {#each notes?.(r.key) ?? [] as n (n.label)}
            <span class="flex items-center justify-between gap-4 whitespace-nowrap {n.strong ? 'font-semibold' : 'text-muted-foreground'}"><span>{n.label}</span><span class="num">{n.value}</span></span>
          {:else}
            <span class="num text-sm whitespace-nowrap">{full(r.value)}</span>
          {/each}
        {/if}
      </div>
    {/if}
  {/if}
</div>
{#if paired}
  <div class="text-muted-foreground mt-2 flex gap-4 text-xs">
    <span class="flex items-center gap-1.5"><i class="size-2 rounded-full" style="background: var(--viz-income)"></i>Income</span>
    <span class="flex items-center gap-1.5"><i class="size-2 rounded-full" style="background: var(--viz-expense)"></i>Spending</span>
  </div>
{/if}
