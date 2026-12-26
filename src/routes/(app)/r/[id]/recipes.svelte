<script lang="ts">
  import { chartIcon } from "#lib/components/app/chart-icons.ts";
  import type { pages } from "#lib/engine/index.ts";
  import Preview from "./preview.svelte";

  type Starter = ReturnType<typeof pages.builder>["starters"][number];

  let { empty, starters, hrefFor, onpick }: { empty: boolean; starters: Starter[]; hrefFor: (s: Starter) => string; onpick: (e: MouseEvent, params: Starter["params"]) => void } = $props();

  const CARD = "bg-card hover:border-foreground/20 focus-visible:ring-ring rounded-xs border outline-none transition-colors focus-visible:ring-2";
</script>

<div class="@container flex flex-1 flex-col p-4 md:p-6">
  {#if empty}
    <div class="m-auto grid w-full max-w-4xl gap-2 @xl:grid-cols-3 @xl:gap-4 @3xl:grid-cols-4">
      {#each starters as s (s.title)}
        {@const Icon = chartIcon(s.config.chart)}
        <a href={hrefFor(s)} class="flex h-13 items-center gap-4 px-4 @xl:h-28 @xl:flex-col @xl:justify-center @xl:gap-3 {CARD}" onclick={(e) => onpick(e, s.params)}>
          <Icon class="text-muted-foreground size-6" strokeWidth={1.5} />
          <span class="text-[0.9375rem] font-semibold @xl:text-center">{s.title}</span>
        </a>
      {/each}
    </div>
  {:else}
    <div class="grid flex-1 gap-3 @xl:auto-rows-[minmax(13rem,1fr)] @xl:grid-cols-2 @xl:gap-4 @3xl:grid-cols-3 @5xl:grid-cols-4">
      {#each starters as s (s.title)}
        {@const some = s.config.chart === "stat" || s.data.rows.some((r) => r.value || r.count)}
        <a href={hrefFor(s)} class="flex min-w-0 flex-col @xl:h-auto {s.config.chart === 'stat' ? 'h-40' : 'h-48'} {CARD}" onclick={(e) => onpick(e, s.params)}>
          <span class="px-4 pt-3 pb-2 text-sm font-semibold tracking-[-0.01em]">{s.title}</span>
          <div class="relative min-h-0 flex-1 overflow-hidden">
            {#if some}<Preview config={s.config} data={s.data} />{:else}<p class="text-muted-foreground grid h-full place-items-center px-4 pb-8 text-center text-sm">Nothing in this period</p>{/if}
          </div>
        </a>
      {/each}
    </div>
  {/if}
</div>
