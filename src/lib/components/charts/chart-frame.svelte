<script lang="ts">
  import type { Snippet } from "svelte";
  import ChartTip from "./chart-tip.svelte";
  import type { Tip } from "./chart-utils.ts";

  let {
    height,
    W = $bindable(0),
    H = $bindable(0),
    tip = null,
    legend = [],
    children,
  }: {
    height?: number;
    W?: number;
    H?: number;
    tip?: Tip | null;
    legend?: { label: string; colour: string }[];
    children: Snippet;
  } = $props();

  let full = $state(0);
</script>

<div class="relative flex h-full min-h-0 w-full flex-1 flex-col" data-chart bind:clientHeight={full}>
  <div
    class="relative min-h-[var(--plot-min,170px)] w-full flex-1"
    style:min-height={height && `${height}px`}
    bind:clientWidth={W}
    bind:clientHeight={H}
  >
    {#if W && H}{@render children()}{/if}
  </div>
  {#if legend.length}
    <ul class="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {#each legend as l, i (i)}
        <li class="flex max-w-full min-w-0 items-center gap-1.5"><i class="size-2 shrink-0 rounded-full" style="background: {l.colour}"></i><span class="max-w-56 truncate" title={l.label}>{l.label}</span></li>
      {/each}
    </ul>
  {/if}
  {#if tip}<ChartTip {tip} {W} H={full} />{/if}
</div>
