<script lang="ts">
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import WidgetCard from "#lib/components/app/widget-card.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import NoRates from "#lib/components/app/no-rates.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import Numbers from "./numbers.svelte";
  import Recipes from "./recipes.svelte";
  import Settings from "./settings.svelte";
  import { UrlState, type Patch } from "./url-state.svelte.ts";
  import XIcon from "@lucide/svelte/icons/x";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import { onDestroy, tick } from "svelte";
  import { page } from "$app/state";
  import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
  import { drillHref, drillSpec } from "#lib/drill.ts";
  import { fromGroups, orGroups } from "#lib/filters.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { back as pressed } from "#lib/client/back.ts";
  import { saved } from "#lib/client/saved.ts";
  import { deleteWidget, newId, saveReport, unplaceWidget } from "#lib/client/commands/index.ts";
  import { pages, type ReportConfig } from "#lib/engine/index.ts";

  type View = ReturnType<typeof pages.report>;

  const url = new UrlState();
  const NAMED = ["metric", "chart", "group", "split", "range", "from", "cum"];
  const set = (patch: Patch) => {
    url.set(Object.keys(patch).some((k) => NAMED.includes(k)) ? { ...patch, name: null } : patch);
  };

  let shown: View | undefined;
  const loaded = $derived.by(() => {
    try {
      return (shown = pages.report(db.ledger, { id: page.params.id, search: url.params }));
    } catch (e) {
      if (e instanceof pages.Redirect) return e;
      throw e;
    }
  });
  const view = $derived((loaded instanceof pages.Redirect ? shown : loaded)!);
  let leaving = $state(false);
  $effect(() => {
    if (!(loaded instanceof pages.Redirect) || leaving) return;
    if (shown && !shown.isNew) notice.fail("This was deleted on another device.");
    goto(loaded.location, { replace: true });
  });
  const c = $derived(view?.config);

  let typed = $state<string | null>(null);
  let picked = $state<number | null>(null);
  let nameError = $state(false);
  const name = $derived(typed ?? view.suggestedName);
  const width = $derived(picked ?? view.width);

  let fresh: string = newId();
  let origin = $state<string | null>(null);
  let near = false;
  let first = $state<string | null>(null);
  const same = (a: ReportConfig, b: string) => JSON.stringify(a) === b;
  $effect(() => {
    if (!view?.isNew) return;
    if (view.start) first = typed = picked = null;
    else first ??= JSON.stringify(view.config);
  });
  const dirty = $derived.by(() => {
    if (!view || view.start) return false;
    if (view.isNew) return typed !== null || picked !== null || (first !== null && !same(view.config, first));
    return name !== view.name || width !== view.width || !same(view.config, JSON.stringify(view.saved));
  });

  const onBoard = $derived(view?.isNew || view?.onThisBoard);
  const home = $derived(origin ?? (onBoard ? `/d/${view?.dashboardId}` : "/widgets"));
  const back = $derived(home.startsWith("/d/") && !view?.isNew ? hashHref(home, { w: page.params.id }) : home);
  const parent = $derived(home === "/widgets" ? { label: "Widgets", href: back } : { label: view?.dashboardName ?? "", href: back });

  let asking = $state(false);
  let leave: (() => unknown) | null = null;
  beforeNavigate((nav) => {
    const steps = nav.type === "popstate" ? nav.delta : 0;
    if (pressed.taken || leaving || loaded instanceof pages.Redirect || !dirty || (!steps && nav.to?.url.pathname === page.url.pathname)) return;
    nav.cancel();
    if (nav.willUnload || !nav.to) return;
    const { url } = nav.to;
    leave = () => (steps ? history.go(steps) : goto(url));
    asking = true;
  });
  afterNavigate(({ from, to, type }) => {
    const moved = from?.url.pathname !== to?.url.pathname;
    if (!moved && type !== "popstate") return;
    if (moved) {
      fresh = newId();
      const path = from?.url.pathname ?? "";
      origin = path === "/widgets" || path.startsWith("/d/") ? path : null;
      near = !!origin && (type === "link" || type === "goto") && !!window.navigation?.canGoBack;
    }
    typed = picked = first = null;
    leaving = asking = nameError = false;
  });

  async function leaveAnyway() {
    leaving = true;
    asking = false;
    await leave?.();
  }

  const act = new Action(true);
  onDestroy(() => (fresh = ""));
  async function finish(fn: Parameters<Action["run"]>[0], to: (id?: string) => string) {
    const visit = fresh;
    leaving = true;
    const done = await act.run(fn);
    if (visit !== fresh) return;
    if (done && near && !view.isNew) {
      saved.widget = origin!.startsWith("/d/") ? page.params.id! : "";
      deleting = false;
      await tick();
      return history.back();
    }
    if (done) await goto(to(done.id), { replace: true });
    leaving = false;
  }

  let settings = $state<HTMLElement>();
  function save() {
    if (act.pending || leaving) return;
    if (!name.trim()) {
      nameError = true;
      settings?.querySelector<HTMLInputElement>("#widget-name")?.focus();
      return;
    }
    const clean = (conds: ReportConfig["filters"]["include"]) => fromGroups(orGroups(conds));
    const config = { ...c, filters: { ...c.filters, include: clean(c.filters.include), exclude: clean(c.filters.exclude) } };
    const widget = { id: page.params.id ?? "new", as: fresh, name, dashboardId: view.dashboardId, config, w: width };
    return finish(
      (l) => saveReport(l, widget),
      (id) => (view.isNew ? hashHref(`/d/${view.dashboardId}`, { w: id }) : back),
    );
  }
  function unplace() {
    const placed = { widgetId: page.params.id, dashboardId: view.dashboardId };
    return finish((l) => unplaceWidget(l, placed), () => home);
  }
  function remove() {
    const widgetId = page.params.id;
    return finish((l) => deleteWidget(l, { widgetId }), () => home);
  }

  const starting = $derived(view?.start ? pages.builder(db.ledger, { search: url.params }) : null);
  const startWith = (params: Record<string, string>) => new URLSearchParams({ on: view.dashboardId ?? "", ...params });
  const filledHref = (params: Record<string, string>) => hashHref("/r/new", startWith(params));
  async function begin(e: MouseEvent, params: Record<string, string>) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    await url.go(startWith(params), false);
    scrollTo(0, 0);
  }

  const table = $derived(view.numbers);
  const drill = (key: string | null) =>
    drillHref(
      drillSpec(table.config, table.window, name, key, key === null ? undefined : table.data.rows.find((r) => r.key === key)?.label, table.data.currency),
    );

  const metricLabel = $derived(view?.metrics.find((m) => m.id === c.metric)?.label ?? "");
  const pinned = $derived((c?.range.mode !== "inherit" || !!c?.offset) && view?.rangeLabel !== view?.dashboardRangeLabel);
  const SIDE = 22.5 * 16;
  const PAD = 24;
  const GAP = 16;
  const NUMBERS = 320;
  let W = $state(0);
  const span = $derived(((W - PAD * 2 + GAP) * width) / 12 - GAP);
  const room = $derived(W - SIDE - PAD * 2 - GAP);
  const filled = $derived(table?.data.rows.length > (c.chart === "table" ? view.data.rows.length : 0));
  const beside = $derived(filled && c.chart !== "stat" && width <= 6 && room - span >= NUMBERS - 48);
  const below = $derived(filled && !beside && c.chart !== "table");
  const tall = $derived(c?.chart !== "stat" && !below);

  const title = $derived(view?.start ? "Choose a widget" : view?.isNew ? "New widget" : "Edit widget");

  let deleting = $state(false);
</script>

<svelte:head>{#if view}<title>{view.isNew ? title : view.name} · Okane</title>{/if}</svelte:head>

{#if view}
<PageChrome {title} {parent}>
  {#snippet actions()}
    {#if !view.isNew}
      <Button variant="destructive-ghost" class="max-sm:hidden" onclick={() => (deleting = true)}>Delete</Button>
      <Button variant="ghost" size="icon" class="text-muted-foreground sm:hidden pointer-coarse:size-9" aria-label="Delete" onclick={() => (deleting = true)}><TrashIcon class="size-4" /></Button>
    {/if}
    <Button href={back} variant="ghost" class="max-sm:hidden" disabled={act.pending}>Cancel</Button>
    <Button href={back} variant="ghost" size="icon" class="text-muted-foreground -mr-1 sm:hidden pointer-coarse:size-9" aria-label="Cancel" disabled={act.pending}><XIcon class="size-4" /></Button>
    {#if view.start}
      <Button href={filledHref({ chart: "ranked" })} variant="outline" onclick={(e: MouseEvent) => begin(e, { chart: "ranked" })}>Start empty</Button>
    {:else}
      <Button disabled={act.pending} class="max-w-64" onclick={save}>
        {#if view.isNew}<span class="truncate">Add<span class="max-sm:hidden">{` to ${view.dashboardName}`}</span></span>{:else}Save{/if}
      </Button>
    {/if}
  {/snippet}
</PageChrome>

{#if starting}
  <Recipes empty={starting.empty} starters={starting.starters} hrefFor={(s) => filledHref(s.params)} onpick={begin} />
{:else}
  <div class="flex min-w-0 flex-1 flex-col lg:grid lg:h-[calc(100svh-3.5rem-1px)] lg:flex-none lg:grid-cols-[22.5rem_minmax(0,1fr)]" bind:clientWidth={W}>
    <div class="bg-card max-lg:order-2 max-lg:border-y lg:overflow-y-auto lg:border-r" bind:this={settings}>
      <Settings {view} {set} {nameError} onenter={save} bind:name={() => name, (v) => { typed = v; nameError = false; }} bind:width={() => width, (v) => (picked = v)} />
    </div>
    <div class="min-w-0 max-lg:contents lg:gap-4 lg:p-6 {beside ? 'side lg:grid lg:min-h-0' : 'lg:flex lg:flex-col lg:overflow-y-auto'}">
      {#if view.data.missingRates}<NoRates class="max-lg:order-1 max-lg:mx-4 max-lg:mt-4 lg:col-span-full {beside ? 'lg:mb-4' : ''}" />{/if}
      <div class="flex shrink-0 flex-col max-lg:order-1 max-lg:p-4 {beside ? 'row-start-2 lg:-mr-3 lg:overflow-y-auto lg:pr-3' : tall ? 'lg:flex-1' : ''}">
        <div class="preview min-w-0 max-sm:[zoom:0.85] {width <= 3 ? 'small' : ''} {tall ? 'lg:flex-1' : ''}" style="--span: {beside ? Math.min(span, room - NUMBERS) : span}px">
          <WidgetCard
            {name}
            data={{ ...view.data, missingRates: false }}
            chart={c.chart}
            metric={c.metric}
            group={c.group}
            labels={!!c.display.labels}
            single={!!c.display.single}
            cumulative={c.cumulative}
            groupLabel={view.groupLabels[c.group]}
            valueLabel={metricLabel}
            {pinned}
            compare={c.compare}
            until={view.window.to}
            {width}
            drillHref={() => undefined}
          />
        </div>
      </div>
      {#if beside || below}
        <Numbers data={table.data} config={table.config} groupLabel={view.groupLabels[table.config.group]} {metricLabel} hrefFor={drill} class="max-lg:order-3 max-lg:m-4 {beside ? 'row-start-2' : 'lg:min-h-56 lg:flex-1'}" />
      {/if}
    </div>
  </div>
{/if}

<Confirm bind:open={asking} title="Leave without saving?" action="Leave" cancel="Stay" danger={false} onconfirm={leaveAnyway} />

{#snippet places()}
  <p>{#if view.alsoOn.length}It’s {view.onThisBoard ? "also " : ""}on {view.alsoOn.join(", ")}.{:else}“Remove from dashboard” keeps it in Widgets.{/if}</p>
{/snippet}

<Popup bind:open={deleting} busy={act.pending} title="Delete “{view.name}”?" children={view.onThisBoard || view.alsoOn.length ? places : undefined}>
  {#snippet start()}
    {#if view.onThisBoard}<Button variant="outline" class="ml-2.5" disabled={act.pending} onclick={unplace}><span>Remove<span class="max-[23rem]:hidden">{" from dashboard"}</span></span></Button>{/if}
  {/snippet}
  {#snippet footer()}
    <Button variant="ghost" class="max-sm:hidden" disabled={act.pending} onclick={() => (deleting = false)}>Cancel</Button>
    <Button variant="destructive" disabled={act.pending} onclick={remove}>Delete</Button>
  {/snippet}
</Popup>
{/if}

<style>
  @media (min-width: 1024px) {
    .side {
      grid-template: auto minmax(0, 1fr) / auto minmax(0, 1fr);
      row-gap: 0;
    }
    .preview {
      width: min(100%, var(--span));
    }
    .side .preview {
      width: var(--span);
    }
  }
  @media (max-width: 1023px) {
    .preview.small {
      width: calc(50% - 0.375rem);
    }
  }
</style>
