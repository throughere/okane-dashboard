<script lang="ts">
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import WidgetBody from "#lib/components/app/widget-body.svelte";
  import { saysPeriod } from "#lib/components/app/widget-card.svelte";
  import WidgetMenu, { type WidgetAction } from "#lib/components/app/widget-menu.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import NoRates from "#lib/components/app/no-rates.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import SearchField from "#lib/components/app/search-field.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import LibraryIcon from "@lucide/svelte/icons/library-big";
  import { topSlices } from "#lib/components/charts/chart-utils.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { deleteWidget, duplicateWidget, placeWidget } from "#lib/client/commands/index.ts";
  import { pages } from "#lib/engine/index.ts";
  import { hasWords } from "#lib/fold.ts";

  type Widget = ReturnType<typeof pages.widgets>["widgets"][number];

  const view = $derived(pages.widgets(db.ledger));
  let act = new Action(true);
  const run: Action["run"] = (fn, said) => (act.pending ? (act = new Action(true)) : act).run(fn, said);

  let search = $state("");
  const visible = $derived(view.widgets.filter((w) => hasWords(`${w.name} ${w.summary} ${boardsOf(w)}`, search)));
  const numbers = $derived(visible.filter((w) => w.config.chart === "stat"));
  const charts = $derived(visible.filter((w) => w.config.chart !== "stat"));

  function preview(w: Widget): Widget["data"] {
    const rows = w.data.rows;
    const most = w.config.chart === "ranked" ? 7 : w.config.chart === "table" ? 5 : rows.length;
    if (rows.length <= most) return w.data;
    const { top, rest } = topSlices(rows, most - 1);
    const sum = (f: (r: (typeof rows)[number]) => number) => rest.reduce((a, r) => a + f(r), 0);
    const other = {
      key: "__other",
      label: `Other (${rest.reduce((n, r) => n + (r.key === "__other" ? Number(/\d+/.exec(r.label)) : 1), 0)})`,
      value: sum((r) => r.value),
      income: sum((r) => r.income),
      expense: sum((r) => r.expense),
      count: sum((r) => r.count),
      prev: rest.some((r) => r.prev != null) ? sum((r) => r.prev ?? 0) : undefined,
    };
    return { ...w.data, rows: [...top, other] };
  }

  const newHref = $derived(hashHref("/r/new", { on: view.boards[0]?.id ?? "" }));
  const editHref = (w: Widget) => hashHref(`/r/${w.id}`, { on: w.on[0]?.id ?? view.boards[0]?.id ?? "" });
  const boardsOf = (w: Widget) => w.on.map((d) => d.name).join(", ");
  const about = (w: Widget) => {
    const own = (w.config.range.mode !== "inherit" || !!w.config.offset) && !saysPeriod(w.name, w.data.rangeLabel);
    return `${boardsOf(w) || "Not on a dashboard"}${own ? ` · ${w.data.rangeLabel}` : ""}`;
  };

  let doomed = $state.raw<Widget | null>(null);
  let deleting = $state(false);

  function onaction(w: Widget, a: WidgetAction, f: { dashboardId?: string } = {}) {
    if (a === "delete") {
      doomed = w;
      deleting = true;
    } else if (a === "duplicate") run((l) => duplicateWidget(l, { widgetId: w.id }));
    else run((l) => placeWidget(l, { widgetId: w.id, dashboardId: f.dashboardId }), `Added to ${view.boards.find((b) => b.id === f.dashboardId)?.name}`);
  }

  function remove() {
    const widgetId = doomed!.id;
    deleting = false;
    run((l) => deleteWidget(l, { widgetId }));
  }
</script>

<svelte:head><title>Widgets · Okane</title></svelte:head>

<PageChrome title="Widgets" fillControls help={{ title: "Widgets", body: ["Editing a widget changes it on every dashboard."] }}>
  {#snippet controls()}
    <SearchField bind:value={search} label="Search widgets" />
    {#if view.widgets.length}<span class="text-muted-foreground px-2 text-[0.9375rem] whitespace-nowrap">{view.rangeLabel}</span>{/if}
  {/snippet}
  {#snippet actions()}
    <Button href={newHref} class="gap-1.5"><PlusIcon class="size-4" />Widget</Button>
  {/snippet}
</PageChrome>

{#snippet card(w: Widget)}
  <section class="bg-card hover:border-foreground/20 has-[h2_a:focus-visible]:ring-ring @container relative has-[h2_a:focus-visible]:ring-2 flex min-w-0 flex-col rounded-xs border" data-card={w.id}>
    <header class="grid min-w-0 content-start gap-1 px-4 pt-3 pr-12 pb-3 sm:pt-4 {w.config.chart === 'stat' ? 'max-sm:max-h-[5.75rem] max-sm:flex-1' : ''}">
      <h2 class="truncate max-sm:line-clamp-2 max-sm:wrap-anywhere max-sm:whitespace-normal {w.config.chart === 'stat' ? 'text-[0.9375rem] font-medium' : 'text-sm leading-5 font-semibold tracking-[-0.01em]'}" title={w.name}>
        <a href={editHref(w)} class="outline-none after:absolute after:inset-0">{w.name}</a>
      </h2>
      <p class="text-muted-foreground truncate text-xs" title={about(w)}>{about(w)}</p>
    </header>
    <div class="absolute top-2.5 right-2 z-10 pointer-coarse:top-0.5 pointer-coarse:right-0">
      <WidgetMenu
        name={w.name}
        editHref={editHref(w)}
        boards={view.boards}
        on={w.on.map((b) => b.id)}
        class="pointer-coarse:size-11"
        onaction={(a, f) => onaction(w, a, f)}
      />
    </div>
    <div class="pointer-events-none flex min-h-0 flex-col px-4 pb-4 {w.config.chart === 'stat' ? '' : 'flex-1'} [&_[data-chart]]:[--plot-min:11rem]" inert>
      <WidgetBody data={preview(w)} whole={w.data.rows} chart={w.config.chart} metric={w.config.metric} group={w.config.group} groupLabel={view.groupLabels[w.config.group]} valueLabel={view.metricLabels[w.config.metric]} single={!!w.config.display?.single} cumulative={!!w.config.cumulative} changeInline={false} />
    </div>
  </section>
{/snippet}

{#if view.widgets.some((w) => w.data.missingRates)}<NoRates class="mb-4 max-sm:text-xs" />{/if}

{#if !visible.length}
  <Panel class="flex-1" bodyClass="flex">
    {#if view.widgets.length}
      <EmptyState icon={SearchXIcon} title="Nothing found" />
    {:else}
      <EmptyState icon={LibraryIcon} title="No widgets yet">
        {#snippet action()}<Button href={newHref} class="gap-1.5"><PlusIcon class="size-4" />Widget</Button>{/snippet}
      </EmptyState>
    {/if}
  </Panel>
{:else}
  <div class="@container flex flex-1 flex-col gap-4 max-sm:gap-3 max-sm:[zoom:0.85]">
    {#if numbers.length}
      <div class="grid grid-cols-2 gap-4 max-sm:gap-3 @4xl:grid-cols-4">
        {#each numbers as w (w.id)}{@render card(w)}{/each}
      </div>
    {/if}
    {#if charts.length}
      <div class="grid {search ? '' : 'flex-1'} gap-4 max-sm:gap-3 @xl:grid-cols-2 @min-[80rem]:grid-cols-3">
        {#each charts as w (w.id)}{@render card(w)}{/each}
      </div>
    {/if}
  </div>
{/if}

<Confirm
  bind:open={deleting}
  title="Delete “{doomed?.name}”?"
  body={doomed?.on.length ? `Also removed from ${boardsOf(doomed)}.` : undefined}
  onconfirm={remove}
/>
