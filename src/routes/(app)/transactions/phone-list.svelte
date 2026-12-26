<script lang="ts">
  import { showDay } from "#lib/client/dates.svelte.ts";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import type { Found, Row } from "./filters.svelte.ts";

  let {
    found,
    looks,
    resetKey,
    onopen,
  }: {
    found: Found;
    looks: Record<string, { icon: string | null; color: string | null }>;
    resetKey: string;
    onopen: (row: Row) => void;
  } = $props();

  const PAGE = 80;
  let limit = $state(PAGE);
  $effect(() => {
    void resetKey;
    limit = PAGE;
  });
  const rows = $derived(found.rows.slice(0, limit));
  const t = $derived(found.totals);
  const n = (v: number) => v.toLocaleString("en-GB");
</script>

<div class="bg-muted/50 num flex justify-between gap-3 border-b px-4 py-2.5">
  <div class="grid content-start">
    <span class="text-sm font-semibold">Total</span>
    <span class="text-muted-foreground text-xs">{n(t.transactions)} transaction{t.transactions === 1 ? "" : "s"}</span>
    {#if t.skipped}<span class="text-muted-foreground text-xs">{n(t.skipped)} not counted</span>{/if}
  </div>
  <div class="grid content-start text-right whitespace-nowrap">
    <Money value={t.income + t.expense} currency={found.show} class="leading-[1.4375rem] font-semibold" />
    <Money value={t.income} currency={found.show} size="xs" />
    <Money value={t.expense} currency={found.show} size="xs" />
  </div>
</div>
{#each rows as r (r.id)}
  <button type="button" class="active:bg-muted/50 focus-visible:ring-ring grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset" onclick={() => onopen(r)}>
    <CategoryBadge name={r.category} icon={looks[r.category ?? ""]?.icon} color={looks[r.category ?? ""]?.color} bare />
    <span class="grid min-w-0">
      <span class="truncate text-[0.9375rem] leading-5">{r.description ?? r.category ?? "No payee"}</span>
      <span class="num text-muted-foreground truncate text-xs">{showDay(r.day)} · {r.account}</span>
    </span>
    <span class="grid text-right whitespace-nowrap">
      <Money value={r.amount} currency={r.currency} class="leading-5 {r.excluded ? 'line-through' : ''} {r.moved && !r.excluded ? '' : 'opacity-50'}" />
      {#if !r.moved}<span class="text-muted-foreground text-xs">Info only</span>
      {:else if r.excluded}<span class="text-muted-foreground text-xs">Left out</span>
      {:else if r.status === "pending"}<span class="text-muted-foreground text-xs">Pending</span>
      {:else if r.currency !== found.show && r.value != null}<span class="num text-muted-foreground text-xs">{formatMoney(r.value, found.show)}</span>{/if}
    </span>
  </button>
{/each}
{#if found.rows.length > limit}
  <button type="button" class="text-muted-foreground w-full py-3.5 text-sm" onclick={() => (limit += PAGE * 2)}>
    Show more · {(found.rows.length - limit).toLocaleString("en-GB")} left
  </button>
{/if}
