<script lang="ts">
  import Money from "./money.svelte";
  import { formatMoney } from "#lib/currency.ts";

  let {
    label,
    value,
    max,
    currency,
    share,
    href,
    fill = "var(--series-1)",
    isCount = false,
    tone = "auto",
    prev,
    upIsGood = false,
  }: {
    label: string;
    value: number;
    max: number;
    currency: number;
    share?: number;
    href?: string;
    fill?: string;
    isCount?: boolean;
    tone?: "auto" | "plain";
    prev?: number;
    upIsGood?: boolean;
  } = $props();

  const prevPct = $derived(prev === undefined ? null : Math.min(100, (Math.abs(prev) / (max || 1)) * 100));
  const change = $derived.by(() => {
    if (prev === undefined) return null;
    if (!prev) return value ? "new" : null;
    return Math.round(((Math.abs(value) - Math.abs(prev)) / Math.abs(prev)) * 100);
  });

  const pct = $derived(Math.max((Math.abs(value) / (max || 1)) * 100, 0.75));
  const cls = "group/row col-span-full -mx-2 grid grid-cols-subgrid items-center rounded-md px-2 py-1.5";
</script>

{#snippet changeText()}
  {@const good = change === "new" ? null : upIsGood ? (change as number) > 0 : (change as number) < 0}
  <span class={change === "new" || change === 0 ? "text-muted-foreground" : good ? "text-[var(--viz-income)]" : "text-[var(--viz-expense)]"}>
    {change === "new" ? "new" : `${(change as number) > 0 ? "+" : ""}${change}%`}
  </span>
{/snippet}

{#snippet inner()}
  <span class="min-w-0 truncate text-[0.9375rem]" title={label}>{label}</span>
  <span class="bg-muted relative h-2 rounded-full">
    <span class="block h-full rounded-full" style="width: {pct}%; background: {fill}"></span>
    {#if prevPct !== null && prevPct > 0}
      <span class="bg-foreground/55 absolute -top-1 -bottom-1 w-[2px] -translate-x-1/2 rounded-full" style="left: {prevPct}%"
        title="Previous period: {isCount ? (prev ?? 0).toLocaleString('en-GB') : formatMoney(prev ?? 0, currency)}"></span>
    {/if}
  </span>
  <span class="num hidden text-right text-xs @md:block {change === null ? 'text-muted-foreground' : ''}">
    {#if change !== null}{@render changeText()}{:else if share !== undefined}{Math.round(share * 100)}%{/if}
  </span>
  <span class="text-right whitespace-nowrap">
    {#if change !== null}<span class="num mr-1.5 text-xs @md:hidden">{@render changeText()}</span>{/if}
    {#if isCount}<span class="num text-[0.9375rem]">{value.toLocaleString("en-GB")}</span>{:else}<Money {value} {currency} {tone} />{/if}
  </span>
{/snippet}

{#if href}
  <a {href} class="{cls} hover:bg-muted/60 transition-colors">{@render inner()}</a>
{:else}
  <div class={cls}>{@render inner()}</div>
{/if}
