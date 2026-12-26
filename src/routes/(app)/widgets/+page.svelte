<script lang="ts">
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import WidgetBody from "#lib/components/app/widget-body.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchIcon from "@lucide/svelte/icons/search";
  import LibraryIcon from "@lucide/svelte/icons/library-big";
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import { chartLabel, chartWidth } from "#lib/catalog.ts";
  import { topSlices } from "#lib/components/charts/chart-utils.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { addTo, deleteWidget, duplicateWidget } from "#lib/client/commands/index.ts";
  import { pages } from "#lib/engine/index.ts";

  const view = $derived(pages.widgets(db.ledger));
  const act = new Action();

  let search = $state("");
  function previewRows<R extends { key: string; label: string; value: number; income: number; expense: number; count: number; prev?: number }>(rows: R[]): R[] {
    if (rows.length <= 6) return rows;
    const { top, rest } = topSlices(rows, 5);
    const sum = (f: (r: R) => number) => rest.reduce((a, r) => a + f(r), 0);
    return [
      ...top,
      {
        ...rest[0],
        key: "__other",
        label: `Other (${rest.length})`,
        value: sum((r) => r.value),
        income: sum((r) => r.income),
        expense: sum((r) => r.expense),
        count: sum((r) => r.count),
        prev: rest.some((r) => r.prev != null) ? sum((r) => r.prev ?? 0) : undefined,
      },
    ];
  }

  const visible = $derived(
    view.widgets.filter((w) => !search.trim() || `${w.name} ${w.summary}`.toLowerCase().includes(search.trim().toLowerCase())),
  );


  let deleting = $state<(typeof view.widgets)[number] | null>(null);
  const editHref = (w: (typeof view.widgets)[number]) => hashHref(`/r/${w.id}`, { on: w.on[0]?.id ?? view.boards[0]?.id ?? "" });
</script>

<svelte:head><title>Widgets · Okane</title></svelte:head>

<PageChrome
  title="Widgets"
  figures={[{ label: "In the library", value: String(view.widgets.length) }]}
  help={{
    title: "Widget library",
    body: [
      "Every chart and number you have made, on a dashboard or not.",
      "Editing a widget changes it on every dashboard. Duplicate it to make a variation.",
    ],
  }}
>
  {#snippet controls()}
    <div class="relative w-40 shrink-0 md:w-56">
      <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      <Input bind:value={search} placeholder="Find a widget" class="h-8 pl-8" />
    </div>
  {/snippet}
  {#snippet actions()}
    <Button href={hashHref("/r/new", { on: view.boards[0]?.id ?? "" })} size="sm" class="h-8 gap-1.5"><PlusIcon class="size-4" /> Widget</Button>
  {/snippet}
</PageChrome>

{#if act.error}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{:else if act.success}
  <p class="text-muted-foreground mb-4 text-sm" role="status">{act.success}</p>
{/if}

{#if !view.widgets.length}
  <div class="bg-card rounded-xs border">
    <EmptyState icon={LibraryIcon} title="No widgets yet" body="Every chart or number you build is kept here, ready for any dashboard.">
      {#snippet action()}<Button href={hashHref("/r/new", { on: view.boards[0]?.id ?? "" })} class="gap-1.5"><PlusIcon class="size-4" />Build a widget</Button>{/snippet}
    </EmptyState>
  </div>
{:else}
  <div class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
    {#each visible as w (w.id)}
      <section class="bg-card group/panel flex min-w-0 flex-col rounded-xs border">
        <header class="flex items-start gap-3 px-4 pt-3.5 pb-2">
          <div class="grid min-w-0 flex-1 gap-0.5">
            <a href={editHref(w)} class="truncate text-[0.9375rem] font-semibold hover:underline">{w.name}</a>
            <p class="text-muted-foreground truncate text-xs">{chartLabel(w.config.chart)} · {w.summary} · {w.data.rangeLabel}</p>
          </div>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="ghost" size="icon" class="text-muted-foreground -mr-1.5 size-7" aria-label="Menu for {w.name}">
                  <MoreIcon class="size-4" />
                </Button>
              {/snippet}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content align="end" class="w-52">
              <DropdownMenu.Item>
                {#snippet child({ props })}<a href={editHref(w)} {...props}><PencilIcon />Edit</a>{/snippet}
              </DropdownMenu.Item>
              <DropdownMenu.Sub>
                <DropdownMenu.SubTrigger><LayoutIcon class="text-muted-foreground size-4" />Add to dashboard</DropdownMenu.SubTrigger>
                <DropdownMenu.SubContent class="w-48">
                  {#each view.boards as b (b.id)}
                    <DropdownMenu.Item disabled={w.on.some((o) => o.id === b.id)} onSelect={() => act.run((l) => addTo(l, { widgetId: w.id, dashboardId: b.id, w: chartWidth(w.config.chart) }))}>
                      {b.name}{#if w.on.some((o) => o.id === b.id)}<span class="text-muted-foreground ml-auto text-xs">already</span>{/if}
                    </DropdownMenu.Item>
                  {/each}
                </DropdownMenu.SubContent>
              </DropdownMenu.Sub>
              <DropdownMenu.Item onSelect={() => act.run((l) => duplicateWidget(l, { widgetId: w.id }))}><CopyIcon />Duplicate</DropdownMenu.Item>
              <DropdownMenu.Separator />
              <DropdownMenu.Item variant="destructive" onSelect={() => (deleting = w)}><TrashIcon />Delete everywhere</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </header>

        <div class="@container pointer-events-none flex-1 px-4 pb-4" aria-hidden="true">
          <WidgetBody
            data={{ ...w.data, rows: ["ranked", "table"].includes(w.config.chart) ? previewRows(w.data.rows) : w.data.rows }}
            chart={w.config.chart}
            metric={w.config.metric}
            group={w.config.group}
            single={!!w.config.display?.single}
            height={170}
          />
        </div>

        <footer class="text-muted-foreground flex min-h-11 flex-wrap items-center gap-1.5 border-t px-4 py-2 text-xs">
          {#if w.on.length}
            {#each w.on as d (d.id)}
              <a href="/d/{d.id}" class="bg-muted hover:text-foreground inline-flex h-6 items-center gap-1 rounded-md px-2"><LayoutIcon class="size-3" />{d.name}</a>
            {/each}
          {:else}
            <span>Not on any dashboard</span>
          {/if}
        </footer>
      </section>
    {/each}
  </div>
{/if}

<Dialog.Root open={!!deleting} onOpenChange={(o) => !o && (deleting = null)}>
  <Dialog.Content class="sm:max-w-sm">
    {#if deleting}
      <Dialog.Header>
        <Dialog.Title>Delete “{deleting.name}”?</Dialog.Title>
        <Dialog.Description>
          {deleting.on.length ? `It disappears from ${deleting.on.map((d) => d.name).join(", ")} too.` : "It isn’t on any dashboard."}
        </Dialog.Description>
      </Dialog.Header>
      <Dialog.Footer>
        <Button variant="ghost" onclick={() => (deleting = null)}>Cancel</Button>
        <Button variant="destructive" onclick={() => { const id = deleting!.id; deleting = null; act.run((l) => deleteWidget(l, { widgetId: id })); }}>Delete</Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
