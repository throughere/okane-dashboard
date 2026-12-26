<script lang="ts">
  import { SERIES, pieSlices } from "./chart-utils.ts";
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";

  let {
    rows,
    currency,
    isCount = false,
    tone = "auto",
    size = 168,
    hrefFor,
  }: {
    rows: { key: string; label: string; value: number }[];
    currency: number;
    isCount?: boolean;
    tone?: "auto" | "plain";
    size?: number;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let hovered = $state<number | null>(null);

  const slices = $derived(pieSlices(rows));
  const total = $derived(slices.reduce((a, s) => a + s.size, 0) || 1);
  const signed = $derived(slices.reduce((a, s) => a + s.value, 0));
  const mixed = $derived(slices.some((s) => s.value > 0) && slices.some((s) => s.value < 0));
  const hrefOf = (s: (typeof slices)[number]) => (s.drill ? hrefFor?.(s.drill) : undefined);
  const amount = (s: (typeof slices)[number]) => (isCount ? s.size.toLocaleString("en-GB") : formatMoney(s.value, currency));
  const colour = (i: number, key: string) => (key === "__rest" ? "var(--viz-neutral)" : SERIES[i % SERIES.length]);

  const R = $derived(size / 2);
  const r0 = $derived(R * 0.62);
  function arc(a: number, b: number, r1: number, r2: number) {
    const gap = 0.004;
    a += gap; b -= gap;
    if (b <= a) return "";
    const p = (f: number, r: number) => [R + r * Math.sin(f * 2 * Math.PI), R - r * Math.cos(f * 2 * Math.PI)];
    const large = b - a > 0.5 ? 1 : 0;
    const [x1, y1] = p(a, r2), [x2, y2] = p(b, r2), [x3, y3] = p(b, r1), [x4, y4] = p(a, r1);
    return `M${x1},${y1} A${r2},${r2} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 ${large} 0 ${x4},${y4} Z`;
  }
  const starts = $derived(slices.map((_, i) => slices.slice(0, i).reduce((a, s) => a + s.size, 0) / total));
</script>

<div class="flex flex-col items-center gap-5 @md:flex-row @md:items-center">
  <div class="relative shrink-0" style="width: {size}px; height: {size}px">
    <svg width={size} height={size} role="img" aria-label="Donut chart">
      {#each slices as s, i (s.key)}
        {@const href = hrefOf(s)}
        {@const d = arc(starts[i], starts[i] + s.size / total, r0, hovered === i ? R : R - 3)}
        {#if href}
          <a {href} tabindex="-1" aria-hidden="true">
            <path {d} fill={colour(i, s.key)} opacity={hovered === null || hovered === i ? 1 : 0.45} role="presentation"
              onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)} />
          </a>
        {:else}
          <path {d} fill={colour(i, s.key)} opacity={hovered === null || hovered === i ? 1 : 0.45} role="presentation"
            onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)} />
        {/if}
      {/each}
    </svg>
    <div class="pointer-events-none absolute inset-0 grid place-content-center text-center">
      {#if hovered !== null && slices[hovered]}
        <span class="num text-lg font-semibold">{Math.round((slices[hovered].size / total) * 100)}%</span>
        <span class="text-muted-foreground max-w-24 truncate text-xs">{slices[hovered].label}</span>
      {:else if isCount}
        <span class="text-muted-foreground text-xs">Total</span>
        <span class="num text-sm font-semibold">{total.toLocaleString("en-GB")}</span>
      {:else if !mixed}
        <span class="text-muted-foreground text-xs">Total</span>
        <Money value={signed} {currency} {tone} class="text-sm font-semibold" />
      {/if}
    </div>
  </div>
  <ul class="grid w-full min-w-0 grid-cols-[0.625rem_minmax(0,1fr)_auto_auto] gap-x-2.5 gap-y-0.5">
    {#each slices as s, i (s.key)}
      {@const href = hrefOf(s)}
      <li
        class="hover:bg-muted/50 col-span-full -mx-2 grid grid-cols-subgrid items-center rounded-md px-2 py-1 text-[0.9375rem] {hovered === i ? 'bg-muted/50' : ''}"
        onmouseenter={() => (hovered = i)}
        onmouseleave={() => (hovered = null)}
      >
        <i class="size-2.5 rounded-full" style="background: {colour(i, s.key)}"></i>
        {#if href}<a {href} aria-label="{s.label}: {amount(s)}" class="truncate hover:underline" onfocus={() => (hovered = i)} onblur={() => (hovered = null)}>{s.label}</a>{:else}<span class="truncate">{s.label}</span>{/if}
        <span class="text-muted-foreground num text-right text-xs">{Math.round((s.size / total) * 100)}%</span>
        <span class="text-right">
          {#if isCount}<span class="num">{s.size.toLocaleString("en-GB")}</span>{:else}<Money value={s.value} {currency} {tone} />{/if}
        </span>
      </li>
    {/each}
  </ul>
</div>
