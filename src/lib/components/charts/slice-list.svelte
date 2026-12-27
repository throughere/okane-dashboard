<script lang="ts">
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import { compactCount, compactMoney, percent, sliceColour, widest, type Slice } from "./chart-utils.ts";

  let {
    slices,
    total,
    currency,
    isCount = false,
    tone = "auto",
    hovered = $bindable(null),
    hrefFor,
  }: {
    slices: Slice[];
    total: number;
    currency: number;
    isCount?: boolean;
    tone?: "auto" | "plain";
    hovered?: string | null;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);

  const amount = (s: Slice) => (isCount ? formatNumber(s.size) : formatMoney(s.value, currency));
  const columns = $derived(W >= 860 && slices.length > 3 ? 2 : 1);
  const room = $derived((W - (columns - 1) * 48) / columns - 20 - widest(slices.map(amount), 15) - 10);
  const shares = $derived(room - 48 >= Math.max(72, Math.min(120, widest(slices.map((s) => s.label), 15) + 2)));
  const small = $derived(room < 56);
  const half = $derived(Math.ceil(slices.length / columns));
</script>

<div class="grid w-full min-w-0 items-start gap-x-12" style="grid-template-columns: repeat({columns}, minmax(0, 1fr))" bind:clientWidth={W}>
  {#each { length: columns } as _, c (c)}
    <ul class="grid min-w-0 gap-x-2.5 gap-y-0.5 {shares ? 'grid-cols-[0.625rem_minmax(0,1fr)_auto_auto]' : 'grid-cols-[0.625rem_minmax(0,1fr)_auto]'}">
      {#each slices.slice(c * half, (c + 1) * half) as s (s.key)}
        {@const href = s.drill ? hrefFor?.(s.drill) : undefined}
        <li class="col-span-full grid grid-cols-subgrid" onpointerenter={() => (hovered = s.key)} onpointerleave={() => (hovered = null)}>
          <svelte:element
            this={href ? "a" : "div"}
            {href}
            aria-label={href ? `${s.label}: ${amount(s)}` : undefined}
            class="col-span-full -mx-2 grid grid-cols-subgrid items-baseline rounded-md px-2 py-1 text-[0.9375rem] outline-none focus-visible:ring-2 focus-visible:ring-ring {hovered === s.key ? 'bg-muted' : ''}"
            onfocus={() => (hovered = s.key)}
            onblur={() => (hovered = null)}
          >
            <i class="size-2.5 self-center rounded-full" style="background: {sliceColour(slices, s)}"></i>
            <span class="truncate" title={s.label}>{s.label}</span>
            {#if shares}<span class="text-muted-foreground num text-right text-xs">{s.size ? percent(s.size / total) : ""}</span>{/if}
            <span class="text-right">
              {#if isCount}<span class="num">{small ? compactCount(s.size) : amount(s)}</span>{:else}<Money value={s.value} {currency} {tone} text={small ? compactMoney(s.value, currency) : undefined} />{/if}
            </span>
          </svelte:element>
        </li>
      {/each}
    </ul>
  {/each}
</div>
