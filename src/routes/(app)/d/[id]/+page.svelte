<script lang="ts">
  import { count } from "#lib/count.ts";
  import { FILTER_FIELDS, orGroups, type FilterCond } from "#lib/filters.ts";
  import { drillHref, drillSpec } from "#lib/drill.ts";
  import AddWidget from "./add-widget.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import WidgetCard from "#lib/components/app/widget-card.svelte";
  import type { WidgetAction } from "#lib/components/app/widget-menu.svelte";
  import PeriodPicker, { type Pick } from "#lib/components/app/period-picker.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import GettingStarted from "#lib/components/app/getting-started.svelte";
  import NoRates from "#lib/components/app/no-rates.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Field from "#lib/components/app/field.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import CoinsIcon from "@lucide/svelte/icons/coins";
  import { currencyAlpha, currencyOptions } from "#lib/currency.ts";
  import { rangeKey } from "#lib/catalog.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, tick } from "svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { gotoHash, hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { saved } from "#lib/client/saved.ts";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import {
    deleteDashboard, duplicateOnBoard, movePlacement, placeWidget, removePlacement, renameDashboard,
    reorderPlacements, setDashboardCurrency, setDashboardRange, setPlacementWidth,
  } from "#lib/client/commands/index.ts";
  import { pages, prettyKey } from "#lib/engine/index.ts";

  type View = ReturnType<typeof pages.dashboard>;

  const phone = new IsMobile(640);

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
  $effect(() => {
    if (!(loaded instanceof pages.Redirect)) return;
    renaming = deleting = false;
    goto(loaded.location, { replace: true });
  });

  let act = new Action(true);
  const run: Action["run"] = (fn, said) => (act.pending ? (act = new Action(true)) : act).run(fn, said);
  const arrange = new Action(true);
  const naming = new Action();

  let marked = $state<string | null>(null);
  let unmark: ReturnType<typeof setTimeout> | undefined;
  async function show(id: string, near = false) {
    await tick();
    const card = document.querySelector<HTMLElement>(`[data-widget="${id}"]`);
    if (!card) return;
    card.scrollIntoView({ block: near ? "nearest" : card.offsetHeight > innerHeight - 120 ? "start" : "center", behavior: prefersReducedMotion.current ? "auto" : "smooth" });
    marked = id;
    clearTimeout(unmark);
    unmark = setTimeout(() => (marked = null), 2000);
  }
  $effect(() => {
    const widget = hash.get("w");
    if (!widget) return;
    const timer = setTimeout(async () => {
      const rest = hash.copy();
      rest.delete("w");
      const placed = view.widgets.find((w) => w.widgetId === widget);
      await gotoHash(rest, { replace: true, reset: false });
      if (placed) show(placed.id);
    }, 60);
    return () => clearTimeout(timer);
  });

  onMount(() => {
    const placed = view?.widgets.find((w) => w.widgetId === saved.widget);
    saved.widget = "";
    if (placed) setTimeout(() => show(placed.id, true), 60);
  });

  async function add(widgetId: string) {
    const dashboardId = view.board.id;
    const ch = await run((l) => placeWidget(l, { widgetId, dashboardId }));
    if (ch?.id) show(ch.id);
  }

  async function cardAction(w: (typeof view.widgets)[number], a: WidgetAction, f: { w?: number; dashboardId?: string } = {}) {
    if (a === "earlier" || a === "later") return move(w.id, a === "earlier" ? -1 : 1);
    const here = view.board.id;
    const near = order[order.indexOf(w.id) + 1] ?? order[order.indexOf(w.id) - 1];
    const there = view.boards.find((b) => b.id === f.dashboardId)?.name;
    const done = await run((l) => {
      switch (a) {
        case "duplicate": return duplicateOnBoard(l, { widgetId: w.widgetId, dashboardId: here, id: w.id, w: w.w });
        case "width": return setPlacementWidth(l, { id: w.id, w: f.w });
        case "move": return movePlacement(l, { id: w.id, dashboardId: f.dashboardId });
        case "add": return placeWidget(l, { widgetId: w.widgetId, dashboardId: f.dashboardId, w: w.w });
        default: return removePlacement(l, { id: w.id });
      }
    }, there && `${a === "move" ? "Moved" : "Added"} to ${there}`);
    if (!done || (a !== "remove" && a !== "move")) return;
    await tick();
    if (document.activeElement !== document.body) return;
    const button = document.querySelector<HTMLElement>(`[data-widget="${near}"] [aria-label^="Menu for"]`);
    (button ?? document.getElementById("main"))?.focus();
  }

  type Order = { dashboardId: string; ids: string[] };
  let wanted = $state.raw<Order | null>(null);
  const order = $derived.by(() => {
    const ids = view.widgets.map((w) => w.id);
    if (wanted?.dashboardId !== view.board.id) return ids;
    const moved = wanted.ids;
    return [...moved, ...ids.filter((id) => !moved.includes(id))];
  });
  const byId = $derived(new Map(view.widgets.map((w) => [w.id, w])));
  const ordered = $derived(order.map((id) => byId.get(id)).filter((w) => !!w));
  const rows = $derived.by(() => {
    const numbers: boolean[] = [];
    let left = 0;
    for (const w of ordered) {
      const number = w.config.chart === "stat";
      if (w.w > left) {
        numbers.push(number);
        left = 12;
      } else if (!number) numbers[numbers.length - 1] = false;
      left -= w.w;
    }
    return numbers.map((n) => (n ? "max-content" : "auto")).join(" ");
  });

  let room = $state(0);

  let dragging = $state<string | null>(null);
  let dropAt = $state<{ id: string; after: boolean; wide: boolean } | null>(null);
  async function save(ids: string[]) {
    wanted = { dashboardId: view.board.id, ids };
    if (arrange.pending) return;
    let sent: Order | null = null;
    while (wanted && wanted !== sent) {
      const next = (sent = wanted);
      await arrange.run((l) => reorderPlacements(l, next));
    }
    wanted = null;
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
    const quiet = (e: Event) => { if (timer || armed()) e.preventDefault(); };
    grid.addEventListener("touchstart", start, { passive: true });
    grid.addEventListener("touchmove", move, { passive: false });
    grid.addEventListener("touchend", end);
    grid.addEventListener("touchcancel", end);
    grid.addEventListener("contextmenu", quiet);
    grid.addEventListener("dragstart", quiet);
    return {
      destroy() {
        cancel();
        cancelAnimationFrame(raf);
        grid.removeEventListener("touchstart", start);
        grid.removeEventListener("touchmove", move);
        grid.removeEventListener("touchend", end);
        grid.removeEventListener("touchcancel", end);
        grid.removeEventListener("contextmenu", quiet);
        grid.removeEventListener("dragstart", quiet);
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

  const currentRange = $derived(rangeKey(view.inherited));
  const rangeFrom = $derived(view.inherited?.mode === "static" ? view.inherited.from : "");
  const rangeTo = $derived(view.inherited?.mode === "static" ? view.inherited.to : "");

  let adding = $state(false);
  let renaming = $state(false);
  let deleting = $state(false);
  let menuOpen = $state(false);
  let asked = $state.raw({ id: "", name: "", filled: false });
  const ask = () => (asked = { id: view.board.id, name: view.board.name, filled: view.widgets.length > 0 });
  function addFromMenu() {
    if (view.library.length) setTimeout(() => (adding = true), 0);
    else goto(hashHref("/r/new", { on: view.board.id }));
  }
  const currencyMenu = $derived(currencyOptions(view.currencies));
  function setCurrency(v: number) {
    menuOpen = false;
    const { id, currency } = view.board;
    if (v !== currency) run((l) => setDashboardCurrency(l, { id, currency: String(v) }));
  }
  async function setPeriod(p: Pick) {
    const { id } = view.board;
    const ch = await run((l) => setDashboardRange(l, { id, ...p }));
    if (ch && page.params.id === id && (page.url.hash || page.url.search)) await goto(page.url.pathname, { replace: true });
  }

  async function rename(e: SubmitEvent) {
    e.preventDefault();
    const name = new FormData(e.currentTarget as HTMLFormElement).get("name");
    if (name === asked.name || await naming.run((l) => renameDashboard(l, { id: asked.id, name }))) renaming = false;
    else if (!db.ledger.dashboards.some((d) => d.id === asked.id)) notice.fail("This was deleted on another device.");
    forget();
  }

  async function removeBoard() {
    await naming.run((l) => deleteDashboard(l, { id: asked.id }));
    forget();
  }
  const forget = () => db.ledger.dashboards.some((d) => d.id === asked.id) || naming.reset();

  const labels = new WeakMap<object, Map<string, string>>();
  const labelsOf = (rows: { key: string; label: string }[]) => {
    let m = labels.get(rows);
    if (!m) labels.set(rows, (m = new Map(rows.map((r) => [r.key, r.label]))));
    return m;
  };
  const drill = (w: (typeof view.widgets)[number], key: string | null) => {
    if (key === "__other") return undefined;
    const label = key === null ? undefined : labelsOf(w.data.rows).get(key);
    return drillHref(drillSpec(w.config, w.window, w.name, key, label, w.data.currency));
  };

  const filterNote = (w: (typeof view.widgets)[number]) => {
    const f = w.config.filters ?? {};
    const say = (c: FilterCond) =>
      c.field === "account"
        ? count(c.values.length, "account")
        : `${FILTER_FIELDS.find((x) => x.id === c.field)?.label.toLowerCase()}: ${c.values.map((v) => prettyKey(c.field, v, db.ledger.dateFormat)).join(", ")}`;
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

{#snippet controls()}
  <PeriodPicker value={currentRange} from={rangeFrom} to={rangeTo} label={view.rangeLabel} onpick={setPeriod} phoneButton />
  {#if !phone.current}<CurrencyPicker value={String(view.board.currency)} pinned={view.currencies} class="w-20 shrink-0" onchange={(v) => setCurrency(Number(v))} />{/if}
{/snippet}

<PageChrome
  title={view.board.name}
  {controls}
  help={{ title: "Dashboards", body: ["Press a number or bar to see its transactions. Drag widgets to move them."] }}
>
  {#snippet actions()}
    {#if view.widgets.length || phone.current}<AddWidget board={view.board.id} widgets={view.library} onadd={add} bind:open={adding} class="max-sm:hidden" />{/if}
    <DropdownMenu.Root bind:open={menuOpen}>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="icon" class="text-muted-foreground size-8 max-sm:size-9" aria-label="Dashboard menu">
            <MoreIcon class="size-4" />
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="w-48">
        {#if phone.current}
          <DropdownMenu.Item onSelect={addFromMenu}><PlusIcon />Widget</DropdownMenu.Item>
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger>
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
          <DropdownMenu.Separator />
        {/if}
        <DropdownMenu.Item onSelect={() => { ask(); renaming = true; }}><PencilIcon />Rename</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item variant="destructive" disabled={view.boards.length <= 1} onSelect={() => { ask(); deleting = true; }}>
          <TrashIcon />Delete
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/snippet}
</PageChrome>

{#if view.board.id === view.boards[0].id}<GettingStarted board={view.board.id} />{/if}

{#if view.widgets.some((w) => w.data.missingRates)}<NoRates class="mb-4 max-sm:text-xs" />{/if}

{#if !view.widgets.length}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={LayoutIcon} title="No widgets yet">
      {#snippet action()}<AddWidget board={view.board.id} widgets={view.library} onadd={add} />{/snippet}
    </EmptyState>
  </Panel>
{:else}
  <div class="@container flex flex-1 flex-col" bind:clientWidth={room}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="board grid flex-1 grid-cols-2 gap-3 max-sm:flex-none max-sm:[zoom:0.85] @4xl:grid-cols-12 @4xl:gap-4" style="--rows: {rows}" ondragover={over} ondrop={drop} use:touchArrange>
    {#each ordered as w, i (w.id)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="widget relative min-w-0 transition-[opacity,scale,box-shadow] duration-150 pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]
          {w.w <= 3 ? 'col-span-1' : 'col-span-2'}
          {dragging === w.id && !lift ? 'opacity-40' : ''}
          {lift?.id === w.id ? 'pointer-events-none z-40 rounded-xs shadow-2xl' : ''}
          {marked === w.id ? 'marked' : ''}"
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
          compare={w.config.compare}
          until={w.window.to}
          pinned={w.pinned && w.data.rangeLabel !== view.rangeLabel}
          width={w.w}
          columns={room >= 896}
          boards={view.boards.filter((b) => b.id !== view.board.id)}
          on={w.on.map((b) => b.id)}
          first={i === 0}
          last={i === ordered.length - 1}
          filterNote={filterNote(w)}
          editHref={hashHref(`/r/${w.widgetId}`, { on: view.board.id })}
          drillHref={(k) => drill(w, k)}
          ondragstart={(e) => startDrag(w.id, e)}
          ondragend={endDrag}
          onaction={(a, f) => cardAction(w, a, f)}
        />
      </div>
    {/each}
  </div>
  </div>
{/if}

<Popup bind:open={renaming} title={asked.name} error={naming.error} busy={naming.pending} onsubmit={rename} onclosed={() => naming.reset()}>
  <Field label="Name" for="board-name">
    <Input id="board-name" name="name" value={asked.name} maxlength={80} autofocus oninput={() => naming.reset()} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={naming.pending} onclick={() => (renaming = false)}>Cancel</Button>
    <Button type="submit" disabled={naming.pending}>Save</Button>
  {/snippet}
</Popup>

<Confirm
  bind:open={deleting}
  title="Delete “{asked.name}”?"
  body={asked.filled ? "Its widgets stay." : undefined}
  busy={naming.pending}
  error={naming.error}
  onconfirm={removeBoard}
  onclosed={() => naming.reset()}
/>
{/if}

<style>
  .widget {
    scroll-margin: 5rem 0 1rem;
  }
  .widget::after {
    content: "";
    position: absolute;
    inset: -1px;
    z-index: 20;
    border: 2px solid var(--series-1);
    border-radius: 0.125rem;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.6s;
  }
  .marked::after {
    opacity: 1;
    transition-duration: 0.15s;
  }
  @container (min-width: 56rem) {
    .board {
      grid-template-rows: var(--rows);
    }
    .widget {
      grid-column: span var(--span) / span var(--span);
    }
  }
</style>
