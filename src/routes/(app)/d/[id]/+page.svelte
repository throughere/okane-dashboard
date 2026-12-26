<script lang="ts">
  import { FILTER_FIELDS, orGroups, type FilterCond } from "#lib/filters.ts";
  import { drillHref, drillSpec } from "#lib/drill.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import WidgetCard, { type CardAction } from "#lib/components/app/widget-card.svelte";
  import PeriodPicker, { type Pick } from "#lib/components/app/period-picker.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import LibraryIcon from "@lucide/svelte/icons/library-big";
  import { chartIcon } from "#lib/components/app/chart-icons.ts";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import GettingStarted from "#lib/components/app/getting-started.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import CoinsIcon from "@lucide/svelte/icons/coins";
  import { currencyAlpha, currencyOptions } from "#lib/currency.ts";
  import { chartLabel, rangeKey } from "#lib/catalog.ts";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import {
    addExisting as addExistingCmd, copyTo, deleteDashboard, duplicateOnBoard, movePlacement, removePlacement, renameDashboard,
    reorderPlacements, setDashboardCurrency, setDashboardRange, setPlacementWidth,
  } from "#lib/client/commands/index.ts";
  import { pages } from "#lib/engine/index.ts";

  type View = ReturnType<typeof pages.dashboard>;

  let shown: View | undefined;
  const loaded = $derived.by(() => {
    try {
      return (shown = pages.dashboard(db.ledger, { id: page.params.id, search: hash }));
    } catch (e) {
      if (e instanceof pages.Redirect) return e;
      throw e;
    }
  });
  const view = $derived((loaded instanceof pages.Redirect ? shown : loaded)!);
  let leaving = $state(false);
  $effect(() => {
    if (loaded instanceof pages.Redirect && !leaving) goto(loaded.location, { replace: true });
  });

  const act = new Action();
  const arrange = new Action();
  const error = $derived(act.error ?? arrange.error);

  let renaming = $state(false);

  function addExisting(id: string) {
    act.run((l) => addExistingCmd(l, { widgetId: id, dashboardId: view.board.id }));
  }

  function cardAction(w: (typeof view.widgets)[number], a: CardAction, f: { w?: number; dashboardId?: string } = {}) {
    const width = f.w ?? w.w;
    act.run((l) => {
      switch (a) {
        case "duplicate": return duplicateOnBoard(l, { widgetId: w.widgetId, dashboardId: view.board.id, id: w.id, w: width });
        case "setWidth": return setPlacementWidth(l, { id: w.id, w: width });
        case "moveTo": return movePlacement(l, { id: w.id, dashboardId: f.dashboardId });
        case "copyTo": return copyTo(l, { widgetId: w.widgetId, dashboardId: f.dashboardId, w: width });
        case "remove": return removePlacement(l, { id: w.id });
      }
    });
  }

  let order = $state<string[]>([]);
  $effect(() => {
    if (view) order = view.widgets.map((w) => w.id);
  });
  const byId = $derived(new Map(view.widgets.map((w) => [w.id, w])));
  const ordered = $derived(order.map((id) => byId.get(id)).filter((w) => !!w));

  let dragging = $state<string | null>(null);
  let dropAt = $state<{ id: string; after: boolean; wide: boolean } | null>(null);
  let queued: string[] | null = null;
  async function save(next: string[]) {
    order = next;
    queued = next;
    if (arrange.pending) return;
    while (queued) {
      const ids = queued;
      queued = null;
      await arrange.run((l) => reorderPlacements(l, { dashboardId: view.board.id, ids }));
    }
  }
  function startDrag(id: string, e: DragEvent) {
    dragging = id;
    const card = (e.currentTarget as HTMLElement).closest(".widget") as HTMLElement | null;
    if (card && e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", id);
      e.dataTransfer.setDragImage(card, 24, 20);
    }
  }
  function targetAt(x: number, y: number, el: HTMLElement | null | undefined) {
    const id = el?.dataset.widget;
    if (!el || !id || id === dragging) return null;
    const r = el.getBoundingClientRect();
    const grid = el.parentElement!.getBoundingClientRect();
    const wide = r.width > grid.width * 0.7;
    const after = wide ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
    return { id, after, wide };
  }
  const target = (e: DragEvent) =>
    targetAt(e.clientX, e.clientY, (e.target as Element | null)?.closest<HTMLElement>("[data-widget]"));
  function over(e: DragEvent) {
    if (!dragging) return;
    e.preventDefault();
    dropAt = target(e);
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    const at = target(e) ?? dropAt;
    if (!dragging || !at) return endDrag();
    const next = order.filter((x) => x !== dragging);
    next.splice(next.indexOf(at.id) + (at.after ? 1 : 0), 0, dragging);
    endDrag();
    save(next);
  }
  function endDrag() {
    dragging = null;
    dropAt = null;
    lift = null;
  }

  let lift = $state<{ id: string; dx: number; dy: number } | null>(null);
  const HOLD_MS = 380;
  function touchArrange(grid: HTMLElement) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let id: string | null = null;
    let x0 = 0, y0 = 0, scroll0 = 0, x = 0, y = 0, zoom = 1, raf = 0;
    const armed = () => lift !== null;
    const place = () => {
      lift = { id: id!, dx: (x - x0) / zoom, dy: (y - y0 + scrollY - scroll0) / zoom };
      const under = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-widget]");
      dropAt = targetAt(x, y, under);
    };
    const edgeScroll = () => {
      if (!armed()) return;
      const edge = 80, speed = y < edge ? -(edge - y) / 5 : y > innerHeight - edge ? (y - innerHeight + edge) / 5 : 0;
      if (speed) { scrollBy(0, speed); place(); }
      raf = requestAnimationFrame(edgeScroll);
    };
    const cancel = () => { clearTimeout(timer); timer = undefined; };
    function start(e: TouchEvent) {
      if (e.touches.length !== 1) return;
      const t = e.target as Element;
      if (t.closest("button, [role=button], [role=radio], input, [data-slot=dialog-content]")) return;
      const card = t.closest<HTMLElement>("[data-widget]");
      if (!card) return;
      id = card.dataset.widget!;
      x = x0 = e.touches[0].clientX;
      y = y0 = e.touches[0].clientY;
      scroll0 = scrollY;
      zoom = parseFloat(getComputedStyle(grid).zoom) || 1;
      timer = setTimeout(() => {
        dragging = id;
        lift = { id: id!, dx: 0, dy: 0 };
        navigator.vibrate?.(12);
        raf = requestAnimationFrame(edgeScroll);
      }, HOLD_MS);
    }
    function move(e: TouchEvent) {
      x = e.touches[0].clientX;
      y = e.touches[0].clientY;
      if (!armed()) { if (Math.hypot(x - x0, y - y0) > 8) cancel(); return; }
      e.preventDefault();
      place();
    }
    function end(e: TouchEvent) {
      cancel();
      if (!armed()) return;
      e.preventDefault();
      cancelAnimationFrame(raf);
      const at = dropAt;
      const moving = dragging;
      endDrag();
      if (!at || !moving) return;
      const next = order.filter((x) => x !== moving);
      next.splice(next.indexOf(at.id) + (at.after ? 1 : 0), 0, moving);
      save(next);
    }
    const menu = (e: Event) => { if (timer || armed()) e.preventDefault(); };
    grid.addEventListener("touchstart", start, { passive: true });
    grid.addEventListener("touchmove", move, { passive: false });
    grid.addEventListener("touchend", end);
    grid.addEventListener("touchcancel", end);
    grid.addEventListener("contextmenu", menu);
    return {
      destroy() {
        cancel();
        cancelAnimationFrame(raf);
        grid.removeEventListener("touchstart", start);
        grid.removeEventListener("touchmove", move);
        grid.removeEventListener("touchend", end);
        grid.removeEventListener("touchcancel", end);
        grid.removeEventListener("contextmenu", menu);
      },
    };
  }
  function move(id: string, delta: -1 | 1) {
    const i = order.indexOf(id), j = i + delta;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  }
  let deleting = $state(false);

  const currentRange = $derived(rangeKey(view.inherited));
  const rangeFrom = $derived(view.inherited?.mode === "static" ? view.inherited.from : "");
  const rangeTo = $derived(view.inherited?.mode === "static" ? view.inherited.to : "");

  let periodOpen = $state(false);

  let menuOpen = $state(false);
  const currencyMenu = $derived(currencyOptions(view.currencies));
  function setCurrency(v: number) {
    menuOpen = false;
    if (v === view.board.currency) return;
    act.run((l) => setDashboardCurrency(l, { id: view.board.id, currency: String(v) }));
  }
  async function setPeriod(p: Pick) {
    const ch = await act.run((l) => setDashboardRange(l, { id: view.board.id, ...p }));
    if (ch && (page.url.hash || page.url.search)) await goto(page.url.pathname, { replace: true });
  }

  async function rename(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get("name");
    await act.run((l) => renameDashboard(l, { id: view.board.id, name }));
    renaming = false;
  }

  async function removeBoard(e: SubmitEvent) {
    e.preventDefault();
    leaving = true;
    const ch = await act.run((l) => deleteDashboard(l, { id: view.board.id }));
    if (ch?.id) await goto(`/d/${ch.id}`);
    deleting = false;
    leaving = false;
  }

  const drill = (w: (typeof view.widgets)[number], key: string | null) => {
    if (key === "__other") return undefined;
    const row = key === null ? undefined : w.data.rows.find((r) => r.key === key);
    return drillHref(drillSpec(w.config, w.window, w.name, key, row?.label, w.data.currency));
  };

  const filterNote = (w: (typeof view.widgets)[number]) => {
    const f = w.config.filters ?? {};
    const say = (c: FilterCond) =>
      c.field === "account"
        ? `${c.values.length} account${c.values.length > 1 ? "s" : ""}`
        : `${FILTER_FIELDS.find((x) => x.id === c.field)?.label.toLowerCase()}: ${c.values.map((v) => v || "none").join(", ")}`;
    const expr = (conds?: FilterCond[]) => {
      const groups = orGroups(conds);
      return groups.map((g) => (groups.length > 1 && g.length > 1 ? `(${g.map(say).join(" and ")})` : g.map(say).join(" and "))).join(" or ");
    };
    const parts: string[] = [];
    const inc = expr(f.include);
    if (inc) parts.push(`only ${inc}`);
    const exc = expr(f.exclude);
    if (exc) parts.push(`excludes ${exc}`);
    if (f.search) parts.push(`payee contains “${f.search}”`);
    return parts.join(" · ");
  };
</script>

<svelte:head>{#if view}<title>{view.board.name} · Okane</title>{/if}</svelte:head>

{#if view}

<PageChrome
  title={view.board.name}
  inlineControls
  help={{
    title: "Dashboards",
    body: [
      "A page of widgets. The period and currency at the top apply to all of them, unless a widget has its own period.",
      "Press a number, bar or slice to see its transactions. Drag widgets to move them.",
    ],
  }}
>
  {#snippet controls()}
    <PeriodPicker value={currentRange} from={rangeFrom} to={rangeTo} label={view.rangeLabel} onpick={setPeriod} bind:open={periodOpen} />
    <CurrencyPicker
      value={String(view.board.currency)}
      pinned={view.currencies}
      class="w-28 gap-2 max-sm:hidden"
      onchange={(v) => setCurrency(Number(v))}
    >
      {#snippet lead()}<CoinsIcon class="text-muted-foreground size-4 shrink-0" />{/snippet}
    </CurrencyPicker>
  {/snippet}
  {#snippet actions()}
    {#if view.library.length}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button {...props} size="sm" class="h-8 gap-1.5 max-sm:hidden"><PlusIcon class="size-4" /> Widget</Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-64">
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <a href={hashHref("/r/new", { on: view.board.id })} {...props}><PlusIcon />New widget</a>
            {/snippet}
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Label class="text-muted-foreground text-xs font-normal">From your library</DropdownMenu.Label>
          <div class="max-h-72 overflow-y-auto">
            {#each view.library as w (w.id)}
              {@const Icon = chartIcon(w.chart)}
              <DropdownMenu.Item onSelect={() => addExisting(w.id)}>
                <Icon class="text-muted-foreground" />
                <span class="flex-1 truncate">{w.name}</span>
                <span class="text-muted-foreground text-xs">{chartLabel(w.chart)}</span>
              </DropdownMenu.Item>
            {/each}
          </div>
          <DropdownMenu.Separator />
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <a href="/widgets" {...props}><LibraryIcon />Open the library</a>
            {/snippet}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {:else}
      <Button href={hashHref("/r/new", { on: view.board.id })} size="sm" class="h-8 gap-1.5 max-sm:hidden"><PlusIcon class="size-4" /> Widget</Button>
    {/if}
    <DropdownMenu.Root bind:open={menuOpen}>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="icon" class="text-muted-foreground size-8" aria-label="Dashboard menu">
            <MoreIcon class="size-4" />
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="w-52">
        <DropdownMenu.Item class="sm:hidden" onSelect={() => setTimeout(() => (periodOpen = true), 0)}>
          <CalendarIcon /><span class="flex-1">Period</span><span class="text-muted-foreground truncate text-xs">{view.rangeLabel}</span>
        </DropdownMenu.Item>
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger class="sm:hidden">
            <CoinsIcon /><span class="flex-1">Currency</span><span class="text-muted-foreground text-xs">{currencyAlpha(view.board.currency)}</span>
          </DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent class="max-h-80 overflow-y-auto">
            <DropdownMenu.RadioGroup value={String(view.board.currency)} onValueChange={(v) => setCurrency(Number(v))}>
              {#each currencyMenu as o, i (o.value)}
                {#if i > 0 && o.group !== currencyMenu[i - 1].group}<DropdownMenu.Separator />{/if}
                <DropdownMenu.RadioItem value={o.value}>{o.label}</DropdownMenu.RadioItem>
              {/each}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.SubContent>
        </DropdownMenu.Sub>
        <DropdownMenu.Item class="sm:hidden">
          {#snippet child({ props })}
            <a href={hashHref("/r/new", { on: view.board.id })} {...props}><PlusIcon />New widget</a>
          {/snippet}
        </DropdownMenu.Item>
        {#if view.library.length}
          <DropdownMenu.Item class="sm:hidden">
            {#snippet child({ props })}
              <a href="/widgets" {...props}><LibraryIcon />Add from library</a>
            {/snippet}
          </DropdownMenu.Item>
        {/if}
        <DropdownMenu.Separator class="sm:hidden" />
        <DropdownMenu.Item onSelect={() => (renaming = true)}><PencilIcon />Rename</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item variant="destructive" disabled={view.boards.length <= 1} onSelect={() => (deleting = true)}>
          <TrashIcon />Delete dashboard
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/snippet}
</PageChrome>

<GettingStarted board={view.board.id} />

{#if error}
  <p class="text-destructive mb-4 text-sm" role="alert">{error}</p>
{/if}

{#if !view.widgets.length}
  <div class="bg-card grid flex-1 place-items-center rounded-xs border border-dashed">
    <EmptyState icon={LayoutIcon} title="This dashboard is empty" body="Widgets are saved reports. Add one to start.">
      {#snippet action()}
        <div class="flex flex-wrap justify-center gap-2">
          <Button href={hashHref("/r/new", { on: view.board.id })} class="gap-1.5"><PlusIcon class="size-4" />New widget</Button>
          {#if view.library.length}
            <Button href="/widgets" variant="outline" class="gap-1.5"><LibraryIcon class="size-4" />Browse library</Button>
          {/if}
        </div>
      {/snippet}
    </EmptyState>
  </div>
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="grid grid-cols-2 gap-3 max-sm:[zoom:0.85] lg:grid-cols-12 lg:gap-4" ondragover={over} ondrop={drop} use:touchArrange>
    {#each ordered as w (w.id)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="widget relative min-w-0 transition-[opacity,scale,box-shadow] duration-150 pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]
          {w.w <= 3 ? 'col-span-1' : 'col-span-2'}
          {dragging === w.id && !lift ? 'opacity-40' : ''}
          {lift?.id === w.id ? 'pointer-events-none z-40 rounded-xs shadow-2xl' : ''}"
        style="--span: {w.w}{lift?.id === w.id ? `; translate: ${lift.dx}px ${lift.dy}px; scale: 1.03` : ''}"
        data-widget={w.id}
        data-span={w.w}
      >
        {#if dropAt?.id === w.id}
          {@const wide = dropAt.wide}
          <span
            class="pointer-events-none absolute z-10 rounded-full bg-[var(--series-1)] {wide
              ? `inset-x-0 h-1 ${dropAt.after ? '-bottom-2.5' : '-top-2.5'}`
              : `inset-y-0 w-1 ${dropAt.after ? '-right-2.5' : '-left-2.5'}`}"
          ></span>
        {/if}
        <WidgetCard
          name={w.name}
          data={w.data}
          chart={w.config.chart}
          metric={w.config.metric}
          group={w.config.group}
          labels={!!w.config.display?.labels}
          single={!!w.config.display?.single}
          cumulative={!!w.config.cumulative}
          groupLabel={view.groupLabels[w.config.group]}
          valueLabel={view.metricLabels[w.config.metric]}
          pinned={w.pinned && w.data.rangeLabel !== view.rangeLabel}
          width={w.w}
          shared={w.shared}
          boards={view.boards.filter((b) => b.id !== view.board.id)}
          filterNote={filterNote(w)}
          editHref={hashHref(`/r/${w.widgetId}`, { on: view.board.id })}
          drillHref={(k) => drill(w, k)}
          ondragstart={(e) => startDrag(w.id, e)}
          ondragend={endDrag}
          onmove={(d) => move(w.id, d)}
          onaction={(a, f) => cardAction(w, a, f)}
        />
      </div>
    {/each}
  </div>
{/if}

<Dialog.Root bind:open={renaming}>
  <Dialog.Content class="sm:max-w-sm">
    <Dialog.Header><Dialog.Title>Rename dashboard</Dialog.Title></Dialog.Header>
    <form class="grid gap-4" onsubmit={rename}>
      <Input name="name" value={view.board.name} required autofocus />
      <Dialog.Footer>
        <Button type="button" variant="ghost" onclick={() => (renaming = false)}>Cancel</Button>
        <Button type="submit" disabled={act.pending}>Save</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={deleting}>
  <Dialog.Content class="sm:max-w-sm">
    <Dialog.Header>
      <Dialog.Title>Delete “{view.board.name}”?</Dialog.Title>
      <Dialog.Description>Its {view.widgets.length} widgets go with it. Transactions are not touched.</Dialog.Description>
    </Dialog.Header>
    <form onsubmit={removeBoard}>
      <Dialog.Footer>
        <Button type="button" variant="ghost" onclick={() => (deleting = false)}>Cancel</Button>
        <Button type="submit" variant="destructive" disabled={act.pending}>Delete</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
{/if}

<style>
  @media (min-width: 1024px) {
    .widget {
      grid-column: span var(--span) / span var(--span);
    }
  }
</style>
