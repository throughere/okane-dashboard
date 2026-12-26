<script lang="ts" module>
  import BarsIcon from "@lucide/svelte/icons/align-left";
  import ColumnsIcon from "@lucide/svelte/icons/chart-column";
  import StackedIcon from "@lucide/svelte/icons/chart-column-stacked";
  import DonutIcon from "@lucide/svelte/icons/chart-pie";
  import WalletIcon from "@lucide/svelte/icons/wallet";
  import TrendIcon from "@lucide/svelte/icons/trending-down";
  import StoreIcon from "@lucide/svelte/icons/store";
  import HashIcon from "@lucide/svelte/icons/hash";
  import WeekIcon from "@lucide/svelte/icons/calendar-days";
  import CalendarIcon from "@lucide/svelte/icons/grid-3x3";
  import TilesIcon from "@lucide/svelte/icons/layout-grid";
  import SplitIcon from "@lucide/svelte/icons/chart-bar-stacked";

  export type Recipe = { title: string; hint: string; icon: typeof BarsIcon; params: Record<string, string> };

  const RECIPES: Recipe[] = [
    { title: "Spending by category", hint: "Where the money goes, biggest first", icon: BarsIcon, params: { metric: "out", group: "category", chart: "ranked", limit: "10" } },
    { title: "Income vs spending", hint: "Month by month, side by side", icon: ColumnsIcon, params: { metric: "net", group: "month", chart: "bars", limit: "" } },
    { title: "Spending by group, monthly", hint: "Each month split into your category groups", icon: StackedIcon, params: { metric: "out", group: "month", split: "categoryGroup", chart: "stacked", limit: "" } },
    { title: "Where it goes", hint: "Share of spending per category group", icon: DonutIcon, params: { metric: "out", group: "categoryGroup", chart: "donut", limit: "" } },
    { title: "Balance over time", hint: "Running balance at each month end", icon: WalletIcon, params: { metric: "balance", group: "month", chart: "line", range: "all" } },
    { title: "Spending trend", hint: "Spending per month as a line", icon: TrendIcon, params: { metric: "out", group: "month", chart: "line", limit: "" } },
    { title: "Spending by payee", hint: "Shops and people you pay the most", icon: StoreIcon, params: { metric: "out", group: "description", chart: "ranked", limit: "10" } },
    { title: "Spending this month", hint: "One number, compared with last month", icon: HashIcon, params: { metric: "out", group: "month", chart: "stat", range: "1m", compare: "prev", limit: "" } },
    { title: "Busiest weekdays", hint: "Spending by day of the week", icon: WeekIcon, params: { metric: "out", group: "weekday", chart: "ranked", limit: "" } },
    { title: "Spending calendar", hint: "Every day of the year, darker when you spent more", icon: CalendarIcon, params: { metric: "out", group: "day", chart: "heatmap", range: "12m", limit: "" } },
    { title: "Category tiles", hint: "Each category sized by what it took", icon: TilesIcon, params: { metric: "out", group: "category", chart: "treemap", limit: "12" } },
    { title: "Income sources", hint: "Where money comes from, as one split bar", icon: SplitIcon, params: { metric: "in", group: "category", chart: "split", limit: "" } },
  ];
</script>

<script lang="ts">
  import FileIcon from "@lucide/svelte/icons/file";

  let { onpick }: { onpick: (recipe: Recipe | null) => void } = $props();
</script>

<div class="grid gap-5 px-6 py-6">
  <div class="grid gap-1">
    <h2 class="text-[1.0625rem] font-semibold">Start from</h2>
    <p class="text-muted-foreground text-[0.9375rem]">Pick a recipe and adjust it, or start blank. Everything stays editable.</p>
  </div>
  <div class="grid auto-rows-fr gap-3 sm:grid-cols-2 2xl:grid-cols-3">
    {#each RECIPES as r (r.title)}
      <button
        type="button"
        class="bg-card hover:border-foreground/25 hover:bg-accent/40 group flex items-start gap-3 rounded-lg border p-4 text-left transition-colors"
        onclick={() => onpick(r)}
      >
        <span class="bg-muted text-muted-foreground group-hover:text-foreground grid size-9 shrink-0 place-items-center rounded-md transition-colors">
          <r.icon class="size-4" />
        </span>
        <span class="grid min-w-0 gap-0.5">
          <span class="text-[0.9375rem] font-semibold">{r.title}</span>
          <span class="text-muted-foreground text-xs">{r.hint}</span>
        </span>
      </button>
    {/each}
    <button
      type="button"
      class="hover:border-foreground/25 hover:bg-accent/40 group flex items-start gap-3 rounded-lg border border-dashed p-4 text-left transition-colors"
      onclick={() => onpick(null)}
    >
      <span class="bg-muted text-muted-foreground grid size-9 shrink-0 place-items-center rounded-md"><FileIcon class="size-4" /></span>
      <span class="grid min-w-0 gap-0.5">
        <span class="text-[0.9375rem] font-semibold">Blank</span>
        <span class="text-muted-foreground text-xs">Set everything yourself</span>
      </span>
    </button>
  </div>
</div>
