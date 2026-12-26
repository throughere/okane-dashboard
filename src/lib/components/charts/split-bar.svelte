<script lang="ts">
  import { SERIES, pieSlices } from "./chart-utils.ts";
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";

  let {
    rows,
    currency,
    isCount = false,
    tone = "auto",
    hrefFor,
  }: {
    rows: { key: string; label: string; value: number }[];
    currency: number;
    isCount?: boolean;
    tone?: "auto" | "plain";
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let hovered = $state<number | null>(null);
  let W = $state(0);

  const parts = $derived(pieSlices(rows));
  const total = $derived(parts.reduce((a, p) => a + p.size, 0) || 1);
  const amount = (p: (typeof parts)[number]) => (isCount ? p.size.toLocaleString("en-GB") : formatMoney(p.value, currency));
  const colour = (i: number, key: string) => (key === "__rest" ? "var(--viz-neutral)" : SERIES[i % SERIES.length]);
  const ink = (i: number, key: string) => (key !== "__rest" && (i % 6 === 0 || i % 6 === 5) ? "#fff" : "oklch(0.2 0.01 265)");
</script>

<div class="grid gap-4">
  <div class="flex h-7 w-full gap-[2px]" bind:clientWidth={W} role="img" aria-label="Split bar">
    {#each parts as p, i (p.key)}
      {@const share = p.size / total}
      <div
        class="flex min-w-[3px] items-center overflow-hidden px-1.5 text-[0.8125rem] font-medium first:rounded-l-[4px] last:rounded-r-[4px]"
        style="flex: {share} 1 0; background: {colour(i, p.key)}; color: {ink(i, p.key)}; opacity: {hovered === null || hovered === i ? 1 : 0.45}"
        role="presentation"
        onmouseenter={() => (hovered = i)}
        onmouseleave={() => (hovered = null)}
      >
        {#if share * W >= 40}<span class="num">{Math.round(share * 100)}%</span>{/if}
      </div>
    {/each}
  </div>
  <ul class="grid grid-cols-[0.625rem_minmax(0,1fr)_auto_auto] gap-x-2.5 gap-y-0.5">
    {#each parts as p, i (p.key)}
      {@const href = p.drill ? hrefFor?.(p.drill) : undefined}
      <li class="col-span-full grid grid-cols-subgrid" onmouseenter={() => (hovered = i)} onmouseleave={() => (hovered = null)}>
        <svelte:element
          this={href ? "a" : "div"}
          {href}
          aria-label={href ? `${p.label}: ${amount(p)}` : undefined}
          class="col-span-full -mx-2 grid grid-cols-subgrid items-center rounded-md px-2 py-1 text-[0.9375rem] {hovered === i ? 'bg-muted/60' : ''} {href ? 'hover:bg-muted/60' : ''}"
          onfocus={() => (hovered = i)}
          onblur={() => (hovered = null)}
        >
          <i class="size-2.5 rounded-[3px]" style="background: {colour(i, p.key)}"></i>
          <span class="truncate">{p.label}</span>
          <span class="text-muted-foreground num text-right text-xs">{Math.round((p.size / total) * 100)}%</span>
          <span class="text-right">
            {#if isCount}<span class="num">{p.size.toLocaleString("en-GB")}</span>{:else}<Money value={p.value} {currency} {tone} />{/if}
          </span>
        </svelte:element>
      </li>
    {/each}
  </ul>
</div>
