<script lang="ts">
  import type { Figure } from "./page-chrome.svelte.ts";

  let {
    figures,
    size = "bar",
  }: { figures: Figure[]; size?: "bar" | "page" } = $props();

  const tone = (t: Figure["tone"]) =>
    t === "income" ? "text-[var(--viz-income)]" : t === "expense" ? "text-[var(--viz-expense)]" : "text-foreground";
</script>

{#if size === "bar"}
  <dl class="hidden items-stretch min-[1600px]:flex">
    {#each figures as f (f.label)}
      <div class="flex flex-col items-end justify-center gap-0.5 border-l px-4 first:border-l-0">
        <dt class="text-muted-foreground text-[0.8125rem] leading-3.5 whitespace-nowrap">{f.label}</dt>
        <dd class="num text-sm leading-4.5 font-semibold whitespace-nowrap {tone(f.tone)}">{f.value}</dd>
      </div>
    {/each}
  </dl>
{:else}
  <dl class="bg-card grid rounded-xs border sm:grid-flow-col sm:auto-cols-fr sm:divide-x">
    {#each figures as f (f.label)}
      <div class="grid gap-1 p-4">
        <dt class="text-muted-foreground text-xs">{f.label}</dt>
        <dd class="num text-2xl leading-none font-semibold tracking-[-0.02em] {tone(f.tone)}">{f.value}</dd>
        {#if f.hint}<dd class="text-muted-foreground text-xs">{f.hint}</dd>{/if}
      </div>
    {/each}
  </dl>
{/if}
