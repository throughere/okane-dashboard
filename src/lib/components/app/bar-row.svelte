<script lang="ts">
  import { getContext } from "svelte";
  import Money from "./money.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { compactCount, compactMoney, percent } from "#lib/components/charts/chart-utils.ts";
  import { formatNumber } from "#lib/numbers.ts";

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
    under = false,
    side = true,
    small = false,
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
    under?: boolean;
    side?: boolean;
    small?: boolean;
  } = $props();

  const versus = getContext<(() => string) | undefined>("versus") ?? (() => "Previous period");
  const of = (v: number) => Math.min(100, (Math.abs(v) / (max || 1)) * 100);
  const change = $derived.by(() => {
    if (prev === undefined) return null;
    if (!prev) return value ? "new" : null;
    const n = Math.round(((upIsGood ? value - prev : Math.abs(value) - Math.abs(prev)) / Math.abs(prev)) * 100);
    return { n, text: n > 999 ? ">999%" : `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}%` };
  });
  const changeTone = $derived(
    !change || change === "new" || !change.n || isCount ? "text-muted-foreground"
      : change.n > 0 === upIsGood ? "text-[var(--viz-income)]" : "text-[var(--viz-expense)]",
  );
  const cls = $derived(`col-span-full -mx-2 grid grid-cols-subgrid content-center items-baseline rounded-md px-2 ${under ? "gap-y-1 py-2" : "py-1.5"}`);
</script>

{#snippet inner()}
  <span class="min-w-0 truncate text-[0.9375rem]" title={label}>{label}</span>
  <span class="bg-muted relative h-2 self-center rounded-full {under ? 'order-last col-span-full' : ''}">
    {#if value}<span class="block h-full min-w-1 rounded-full" style="width: {of(value)}%; background: {fill}"></span>{/if}
    {#if prev}
      <span class="bg-foreground/55 absolute -top-1 -bottom-1 w-[2px] -translate-x-1/2 rounded-full" style="left: {of(prev)}%"
        title="{versus()}: {isCount ? formatNumber(prev) : formatMoney(prev, currency)}"></span>
    {/if}
  </span>
  {#if side}
    <span class="num text-right text-xs {prev === undefined ? 'text-muted-foreground' : changeTone}" title={change ? `vs ${versus().toLowerCase()}` : undefined}>
      {#if change}{change === "new" ? "new" : change.text}{:else if prev === undefined && share !== undefined}{percent(share)}{/if}
    </span>
  {/if}
  <span class="text-right text-[0.9375rem]">
    {#if isCount}<span class="num">{small ? compactCount(value) : formatNumber(value)}</span>{:else}<Money {value} {currency} {tone} text={small ? compactMoney(value, currency) : undefined} />{/if}
  </span>
{/snippet}

{#if href}
  <a {href} data-bar class="{cls} hover:bg-muted/60 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring">{@render inner()}</a>
{:else}
  <div data-bar class={cls}>{@render inner()}</div>
{/if}
