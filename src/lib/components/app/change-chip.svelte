<script lang="ts">
  import UpIcon from "@lucide/svelte/icons/arrow-up-right";
  import DownIcon from "@lucide/svelte/icons/arrow-down-right";

  let { delta, metric }: { delta: number; metric: string } = $props();

  const tone = $derived(
    metric === "count" || delta === 0 ? "bg-muted text-foreground"
      : (metric === "out" ? delta < 0 : delta > 0)
        ? "bg-[color-mix(in_oklch,var(--viz-income)_14%,transparent)] text-[var(--viz-income)]"
        : "bg-[color-mix(in_oklch,var(--viz-expense)_14%,transparent)] text-[var(--viz-expense)]",
  );
</script>

<span class="num inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full pr-1.5 pl-1 text-[0.8125rem] font-semibold whitespace-nowrap {tone}" title="Against the previous period">
  {#if delta > 0}<UpIcon class="size-3" />{:else if delta < 0}<DownIcon class="size-3" />{/if}{Math.abs(delta)}%
</span>
