<script lang="ts">
  import { Hover } from "./hover.svelte.ts";
  import SliceList from "./slice-list.svelte";
  import { inkOn, percent, pieSlices, sliceColour, textWidth } from "./chart-utils.ts";

  let {
    name = "Split bar",
    rows,
    currency,
    isCount = false,
    tone = "auto",
    hrefFor,
  }: {
    name?: string;
    rows: { key: string; label: string; value: number }[];
    currency: number;
    isCount?: boolean;
    tone?: "auto" | "plain";
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  const hover = new Hover<string>();

  const parts = $derived(pieSlices(rows, 6, tone === "plain"));
  const total = $derived(parts.reduce((a, p) => a + p.size, 0) || 1);
</script>

<div class="flex w-full flex-1 flex-col gap-4" data-chart>
  <div class="flex max-h-12 min-h-7 w-full flex-1 gap-[2px]" bind:clientWidth={W} role="img" aria-roledescription="Split bar" aria-label={name}>
    {#if !parts.some((p) => p.size)}<div class="bg-muted flex-1 rounded-[4px]"></div>{/if}
    {#each parts.filter((p) => p.size) as p (p.key)}
      {@const share = p.size / total}
      {@const href = p.drill ? hrefFor?.(p.drill) : undefined}
      <svelte:element
        this={href ? "a" : "div"}
        {href}
        tabindex={href ? -1 : undefined}
        aria-hidden="true"
        class="flex min-w-[3px] items-center overflow-hidden text-[0.8125rem] font-medium first:rounded-l-[4px] last:rounded-r-[4px]"
        style="flex: {share} 1 0; background: {sliceColour(parts, p)}; color: {inkOn(sliceColour(parts, p))}; opacity: {hover.at === null || hover.at === p.key ? 1 : 0.45}"
        {...hover.on(p.key)}
      >
        {#if share * W >= textWidth(percent(share), 13, 500) + 18}<span class="num px-2">{percent(share)}</span>{/if}
      </svelte:element>
    {/each}
  </div>
  <SliceList slices={parts} {total} {currency} {isCount} {tone} {hrefFor} bind:hovered={hover.at} />
</div>
