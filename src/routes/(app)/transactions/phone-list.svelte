<script lang="ts">
  import { tick } from "svelte";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import { snapshot } from "$app/navigation";
  import { count } from "#lib/count.ts";
  import { showDay, showRange } from "#lib/client/dates.svelte.ts";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import SecondTotal from "#lib/components/app/second-total.svelte";
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import type { ListRow } from "#lib/engine/index.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import type { Found } from "./filters.svelte.ts";

  let {
    found,
    lines,
    looks,
    resetKey,
    onopen,
  }: {
    found: Found;
    lines: ListRow[];
    looks: Record<string, { icon: string | null; color: string | null }>;
    resetKey: string;
    onopen: (row: ListRow) => void;
  } = $props();

  const PAGE = 80;
  let limit = $state(PAGE);
  $effect(() => {
    void resetKey;
    limit = PAGE;
  });
  snapshot({
    id: "transactions-list",
    capture: () => ({ limit, y: scrollY }),
    restore: async (place) => {
      limit = place.limit;
      await tick();
      scrollTo(0, place.y);
    },
  });
  const parts = $derived(Array.from({ length: Math.ceil(Math.min(limit, lines.length) / PAGE) }, (_, i) => lines.slice(i * PAGE, (i + 1) * PAGE)));
  const t = $derived(found.totals);

  function more(end: HTMLElement) {
    void limit;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && (limit += PAGE), { rootMargin: "1200px" });
    seen.observe(end);
    return () => seen.disconnect();
  }
</script>

{#each parts as part, i (i)}
  <div>
    {#each part as r (r.id)}
      <button type="button" aria-expanded={r.bundle?.open} class="{r.inside ? 'bg-muted/30 pl-8 md:pl-10' : ''} active:bg-muted/50 focus-visible:ring-ring grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b px-4 py-2 md:px-6 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset" onclick={() => onopen(r)}>
        <CategoryBadge name={r.category} icon={looks[r.category ?? ""]?.icon} color={looks[r.category ?? ""]?.color} bare />
        <span class="grid min-w-0">
          <span class="flex min-w-0 items-center gap-1 text-[0.9375rem] leading-5 {r.description ? '' : 'text-muted-foreground'}">
            {#if r.bundle}<ChevronRightIcon class="text-muted-foreground size-4 shrink-0 {r.bundle.open ? 'rotate-90' : ''}" />{/if}
            <span class="truncate">{r.description ?? "No payee"}</span>
          </span>
          <span class="num text-muted-foreground truncate text-xs">{r.bundle ? `${showRange(r.bundle.from, r.bundle.to)} · ${count(r.bundle.count, "transaction")}` : showDay(r.day)} · {r.account}</span>
        </span>
        <span class="grid text-right whitespace-nowrap">
          <Money value={r.amount} currency={r.currency} class="leading-5 {r.moved && !r.excluded ? '' : 'text-muted-foreground!'} {r.excluded ? 'line-through' : ''}" />
          {#if !r.moved}<span class="text-muted-foreground text-xs">Info only</span>
          {:else if r.excluded}<span class="text-muted-foreground text-xs">Left out</span>
          {:else if r.status === "pending"}<span class="text-muted-foreground text-xs">Pending</span>
          {:else if r.currency !== found.show && r.value != null}<span class="num text-muted-foreground text-xs">{formatMoney(r.value, found.show)}</span>{/if}
        </span>
      </button>
    {/each}
  </div>
{/each}
{#if lines.length > limit}<div class="h-px" {@attach more}></div>{/if}
<div class="bg-card sticky bottom-0 mt-auto">
  <div class="bg-muted/50 num border-t px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-[0.9375rem] md:px-6">
    <div class="flex items-center gap-4 whitespace-nowrap max-[24rem]:gap-2">
      <span class="min-w-0 truncate font-semibold">Total <span class="text-muted-foreground ml-2 font-normal">{count(t.transactions, "transaction")}{#if t.skipped}<span class="max-sm:hidden">{` · ${formatNumber(t.skipped)} left out`}</span>{/if}</span></span>
      <span class="flex h-6 min-w-0 flex-1 flex-wrap justify-end overflow-hidden">
        <span class="h-6 w-px"></span>
        {#if t.income && t.expense}
          <span class="flex gap-6">
            <span><span class="text-muted-foreground mr-2">In</span><Money value={t.income} currency={found.show} /></span>
            <span class="mr-2"><span class="text-muted-foreground mr-2">Out</span><Money value={t.expense} currency={found.show} /></span>
          </span>
        {/if}
      </span>
      <span class="text-right">
        <Money value={t.income + t.expense} currency={found.show} class="block font-semibold" />
        {#if t.second}<SecondTotal value={t.second.income + t.second.expense} currency={t.second.currency} />{/if}
      </span>
    </div>
    {#if t.missing}<div class="text-muted-foreground text-xs">{formatNumber(t.missing)} without an exchange rate</div>{/if}
  </div>
</div>
