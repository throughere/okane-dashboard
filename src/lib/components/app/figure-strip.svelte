<script lang="ts">
  import type { Figure } from "./page-chrome.svelte.ts";

  let { figures }: { figures: Figure[] } = $props();

  const lead = $derived(figures.length % 3);
  const tone = (t: Figure["tone"]) =>
    t === "income" ? "text-[var(--viz-income)]" : t === "expense" ? "text-[var(--viz-expense)]" : "text-foreground";
</script>

<div class="@container">
<dl class="bg-card flex flex-wrap overflow-hidden rounded-xs border">
  {#each figures as f, i (f.label)}
    <div class="-mt-px -ml-px grid min-w-min grow basis-2/5 content-start gap-1 border-t border-l px-4 py-3 @xl:py-4 @min-[52rem]:basis-0 {i === 0 && figures.length % 2 ? '@max-xl:basis-full' : ''} {i >= lead ? '@xl:basis-[30%]' : lead === 1 ? '@xl:basis-full' : ''}">
      <dt class="text-muted-foreground text-xs">{f.label}</dt>
      <dd class="num text-xl leading-none font-semibold tracking-[-0.02em] @xl:text-2xl @xl:leading-none {tone(f.tone)}">{f.value}</dd>
      {#if f.hint}<dd class="text-muted-foreground text-xs">{f.hint}</dd>{/if}
    </div>
  {/each}
</dl>
</div>
