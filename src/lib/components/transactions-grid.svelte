<script lang="ts">
  import { count } from "#lib/count.ts";
  import { BANK_LOGOS } from "#lib/bank-logos.ts";
  import { showDay, showRange } from "#lib/client/dates.svelte.ts";
  import { knownTime } from "#lib/time.ts";
  import {
    CellStyleModule,
    ClientSideRowModelModule,
    ColumnApiModule,
    ColumnAutoSizeModule,
    createGrid,
    ModuleRegistry,
    PinnedRowModule,
    RenderApiModule,
    RowApiModule,
    ScrollApiModule,
    themeQuartz,
    type CellClassParams,
    type ColDef,
    type ColGroupDef,
    type GridApi,
    type GridOptions,
    type ICellRendererParams,
    type IHeaderGroupComp,
    type IHeaderGroupParams,
  } from "ag-grid-community";
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import { snapshot } from "$app/navigation";
  import { Draft } from "#lib/client/draft.svelte.ts";
  import { formatMoney } from "#lib/currency.ts";
  import { roomFor } from "#lib/fit-columns.ts";
  import { categoryColor } from "#lib/category-look.ts";
  import type { Column as ColumnId, ListRow, Sort, TxFilter } from "#lib/engine/index.ts";
  import { formatNumber } from "#lib/numbers.ts";

  ModuleRegistry.registerModules([CellStyleModule, ClientSideRowModelModule, ColumnApiModule, ColumnAutoSizeModule, PinnedRowModule, RenderApiModule, RowApiModule, ScrollApiModule]);

  type Sums = { income: number; expense: number };
  type InCurrency = Sums & { currency: number };
  type Total = Sums & { id: "total"; transactions: number; skipped: number; missing: number; own: InCurrency[]; second: InCurrency | null };
  type Line = ListRow | Total;

  let {
    rows,
    totals,
    show,
    find,
    sort,
    looks = {},
    scrollKey,
    onopen,
    oncategory,
    onsort,
    onfind,
    onscroll,
  }: {
    rows: ListRow[];
    totals: Omit<Total, "id">;
    show: number;
    find: TxFilter["find"];
    sort: Sort;
    looks?: Record<string, { icon: string | null; color: string | null }>;
    scrollKey?: string;
    onopen: (row: ListRow) => void;
    oncategory: (row: ListRow, cell: HTMLElement) => void;
    onsort: (sort: string) => void;
    onfind: (column: ColumnId, text: string) => void;
    onscroll?: () => void;
  } = $props();

  let host: HTMLDivElement;
  let width = $state(0);
  let api: GridApi<Line> | undefined;

  const isTotal = (r: Line | undefined): r is Total => r?.id === "total";

  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const CHEVRON = `<svg class="okane-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>`;
  const tint = (v: number) => (v > 0 ? "okane-in" : v < 0 ? "okane-out" : "okane-muted");
  const tag = (text: string, kind = "") => `<span class="okane-tag" data-s="${kind}">${text}</span>`;

  const amounts = $derived.by(() => {
    const ends = new Map<number, [number, number]>();
    for (const { currency, amount } of rows) {
      const [low, high] = ends.get(currency) ?? [0, 0];
      ends.set(currency, [Math.min(low, amount), Math.max(high, amount)]);
    }
    return [...[...ends].flatMap(([currency, both]) => both.map((v) => formatMoney(v, currency))), formatMoney(totals.income + totals.expense, show)];
  });
  const room = (narrow: boolean): Record<ColumnId, number> => {
    const [income, expense] = [totals.income, totals.expense].map((v) => formatMoney(v, show));
    return narrow
      ? { date: 128, description: 136, category: roomFor([income], 170), account: roomFor([expense], 150), amount: roomFor(amounts, 144) }
      : { date: 176, description: 170, category: roomFor([`In ${income}`], 190), account: roomFor([`Out ${expense}`], 190), amount: roomFor(amounts, 168) };
  };
  const total = (px: Record<ColumnId, number>) => Object.values(px).reduce((a, b) => a + b);
  const compact = $derived(width > 0 && total(room(false)) > width);
  const ranges = $derived(rows.flatMap(({ bundle }) => (bundle ? [showRange(bundle.from, bundle.to)] : [])));
  const sizes = $derived.by(() => {
    const px = room(compact), spare = Math.max(0, width - total(px));
    return JSON.stringify({ ...px, date: Math.min(roomFor(ranges, px.date), px.date + spare) });
  });

  const foot = $derived(totals.second ? 52 : 42);
  const sum = (of: (s: Sums) => number, label = "") => {
    const v = of(totals), { second } = totals;
    const exact = totals.own.filter((o) => of(o)).map((o) => formatMoney(of(o), o.currency)).join("\n");
    const main = `<span class="okane-num ${tint(v)}" title="${exact}">${label && !compact ? `<span class="okane-label">${label}</span>` : ""}${formatMoney(v, show)}</span>`;
    return second ? `<span class="okane-two">${main}<span class="okane-num okane-second">${formatMoney(of(second), second.currency)}</span></span>` : main;
  };
  const counted = () => {
    const all = count(totals.transactions, "transaction");
    const skipped = totals.skipped ? `&nbsp;· ${formatNumber(totals.skipped)} left out` : "";
    const missing = totals.missing ? `&nbsp;· ${formatNumber(totals.missing)} without an exchange rate` : "";
    return `<span class="okane-count" title="${all}${skipped}${missing}"><span>${all}</span><span>${skipped}</span><span data-missing>${missing}</span></span>`;
  };

  const TOTAL: Record<ColumnId, () => string> = {
    date: () => "Total",
    description: counted,
    category: () => sum((s) => s.income, "In"),
    account: () => sum((s) => s.expense, "Out"),
    amount: () => sum((s) => s.income + s.expense),
  };

  type Cell = ICellRendererParams<Line, string | null> & { data: ListRow };
  type Column = Omit<ColDef<Line>, "field"> & { colId: ColumnId };

  const amountClass = (p: CellClassParams<Line>) => {
    const r = p.data as ListRow;
    return `ag-right-aligned-cell okane-last okane-num ${isTotal(p.data) ? "" : r.excluded ? "okane-muted okane-struck" : r.moved ? tint(r.amount) : "okane-muted"}`;
  };

  const columns: Column[] = [
    {
      colId: "date",
      headerName: "Date",
      cellClass: "okane-first",
      headerClass: "okane-first",
      cellRenderer: ({ data }: Cell) => {
        const d = new Date(data.date);
        if (data.bundle) {
          const range = showRange(data.bundle.from, data.bundle.to);
          return `<span class="okane-num" title="${range}">${range}</span>`;
        }
        return `<span class="okane-num">${showDay(d)}</span>${compact ? "" : `<span class="okane-muted okane-num"> ${knownTime(d)}</span>`}`;
      },
    },
    {
      colId: "description",
      headerName: "Payee",
      sortingOrder: ["asc", "desc"],
      flex: 1.7,
      cellRenderer: ({ data }: Cell) => {
        const text = data.description ? esc(data.description) : `<span class="okane-muted">No payee</span>`;
        const note = data.note ? `<span class="okane-muted okane-note">${esc(data.note)}</span>` : "";
        const arrow = data.bundle ? CHEVRON : "";
        const tags = [
          data.bundle ? tag(formatNumber(data.bundle.count)) : "",
          data.status === "pending" ? tag("Pending", "pending") : "",
          data.status === "information" ? tag("Info only") : "",
          data.excluded ? tag("Left out") : "",
          data.edited ? tag("Edited") : "",
        ].join("");
        const whole = [data.description, data.bundle && count(data.bundle.count, "transaction"), data.note].filter((x) => x != null).map(esc).join("\n");
        return `<span class="okane-payee" title="${whole}"${data.bundle ? ` data-open="${data.bundle.open}"` : ""}${data.inside ? " data-inside" : ""}>${arrow}<span class="okane-name">${text}</span>${note}${tags}</span>`;
      },
    },
    {
      colId: "category",
      headerName: "Category",
      sortingOrder: ["asc", "desc"],
      flex: 1,
      cellClass: "okane-pick",
      cellRenderer: ({ data }: Cell) => {
        const pill = (category: string | null) => {
          if (!category) return `<span class="okane-muted">Uncategorised</span>`;
          const look = looks[category];
          const hue = categoryColor(look?.color);
          const icon = look?.icon ? `<span class="okane-pill-icon">${esc(look.icon)}</span>` : "";
          return `<span class="okane-pill" title="${esc(category)}"${hue ? ` style="--c: ${hue}"` : ""}>${icon}${esc(category)}</span>`;
        };
        return (data.bundle?.categories ?? [data.category]).map(pill).join(" ");
      },
    },
    {
      colId: "account",
      headerName: "Account",
      sortingOrder: ["asc", "desc"],
      flex: 1,
      cellRenderer: ({ data }: Cell) => {
        const logo = BANK_LOGOS[data.provider];
        const tile = logo ? `<span class="bank-logo okane-bank" style="${logo.style}" title="${esc(data.connection)}"><img src="${logo.src}" alt="" /></span>` : "";
        return `${tile}<span title="${esc(data.account)}">${esc(data.account)}</span>`;
      },
    },
    {
      colId: "amount",
      headerName: "Amount",
      pinned: "right",
      type: "rightAligned",
      headerClass: "ag-right-aligned-header okane-last",
      cellRenderer: ({ data }: Cell) => formatMoney(data.amount, data.currency),
      cellClass: amountClass,
    },
  ];

  const drafts = Object.fromEntries(
    columns.map(({ colId }) => [colId, new Draft(() => find[colId], (v) => onfind(colId, v))]),
  ) as Record<ColumnId, Draft>;
  const boxes: Partial<Record<ColumnId, HTMLInputElement>> = {};

  function focusAt(index: number, reveal = true, column?: string) {
    const count = api?.getDisplayedRowCount();
    if (!api || !count) return false;
    const row = Math.min(index, count - 1);
    if (reveal) api.ensureIndexVisible(row);
    api.setFocusedCell(row, column ?? api.getFocusedCell()?.column ?? "description");
    return true;
  }
  const enterRows = (column?: string) => focusAt(api?.getFocusedCell()?.rowIndex ?? 0, true, column);
  const nowhere = () => !document.activeElement || document.activeElement === document.body || document.activeElement.id === "main";

  export function focusRow(id: string) {
    if (nowhere()) focusAt(api?.getRowNode(id)?.rowIndex ?? api?.getFocusedCell()?.rowIndex ?? 0, false);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !nowhere() || !/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/.test(e.key) || !enterRows()) return;
    e.preventDefault();
    if (!e.key.startsWith("Arrow")) document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, bubbles: true }));
  }

  function onheaderkey(e: KeyboardEvent) {
    const cell = e.target as HTMLElement, column = cell.getAttribute("col-id") as ColumnId;
    if (!cell.matches(".ag-header-cell") || (e.key !== "Tab" && e.key !== "ArrowUp")) return;
    if (e.key === "ArrowUp" || e.shiftKey) boxes[column]?.focus();
    else if (!enterRows(column)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function press(data: Line | undefined, column: string, target: EventTarget | null) {
    if (!data || isTotal(data)) return;
    const cell = (target as Element | null)?.closest<HTMLElement>(".ag-cell");
    if (column === "category" && cell && !data.bundle) oncategory(data, cell);
    else onopen(data);
  }

  class SearchBox implements IHeaderGroupComp {
    #gui = document.createElement("label");
    init({ colId, name }: IHeaderGroupParams & { colId: ColumnId; name: string }) {
      const input = document.createElement("input");
      input.placeholder = "Search";
      input.dataset.slot = "input";
      input.autocomplete = "off";
      input.setAttribute("aria-label", `Search ${name.toLowerCase()}`);
      input.value = drafts[colId].text;
      input.oninput = () => drafts[colId].type(input.value, input.value ? 100 : 0);
      const clear = document.createElement("button");
      clear.type = "button";
      clear.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>`;
      clear.setAttribute("aria-label", `Clear ${name.toLowerCase()} search`);
      clear.onclick = () => {
        drafts[colId].type("", 0);
        input.focus();
      };
      this.#gui.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === "Tab") for (const row of host.querySelectorAll(".ag-header-row")) row.removeAttribute("tabindex");
        const past = e.key === "Tab" && !e.shiftKey && colId === "amount" && (e.target === clear || !input.value);
        if ((past || e.key === "ArrowDown") && enterRows()) e.preventDefault();
      };
      this.#gui.className = `okane-search okane-search-${colId}`;
      this.#gui.append(input, clear);
      boxes[colId] = input;
    }
    getGui() {
      return this.#gui;
    }
  }

  const defs = (px: Record<ColumnId, number>): ColGroupDef<Line>[] =>
    columns.map((c) => ({
      groupId: `search-${c.colId}`,
      headerGroupComponent: SearchBox,
      headerGroupComponentParams: { colId: c.colId, name: c.headerName },
      suppressStickyLabel: true,
      children: [{
        ...c,
        [c.flex ? "minWidth" : "width"]: px[c.colId],
        cellRenderer: (p: Cell) => (isTotal(p.data) ? TOTAL[c.colId]() : (c.cellRenderer as (p: Cell) => string)(p)),
      }],
    }));

  const theme = themeQuartz.withParams({
    fontFamily: "inherit",
    fontSize: 15,
    browserColorScheme: "inherit",
    backgroundColor: "var(--card)",
    headerHeight: 40,
    foregroundColor: "var(--foreground)",
    headerBackgroundColor: "var(--card)",
    headerTextColor: "var(--muted-foreground)",
    headerFontSize: 14,
    headerFontWeight: 500,
    borderColor: "var(--border)",
    rowBorder: { color: "var(--border)" },
    headerRowBorder: true,
    columnBorder: true,
    headerColumnBorder: { color: "var(--border)" },
    headerColumnResizeHandleColor: "transparent",
    wrapperBorder: false,
    wrapperBorderRadius: 0,
    oddRowBackgroundColor: "var(--card)",
    rowHoverColor: "color-mix(in oklab, var(--muted) 70%, transparent)",
    selectedRowBackgroundColor: "var(--accent)",
    accentColor: "var(--ring)",
    cellHorizontalPadding: 12,
    pinnedColumnBorder: false,
    rowHeight: 40,
  });

  const options: GridOptions<Line> = {
    theme,
    groupHeaderHeight: 39,
    suppressNoRowsOverlay: true,
    defaultColDef: {
      sortable: true, resizable: true, filter: false, suppressHeaderFilterButton: true, suppressMovable: true,
      comparator: () => 0,
      sortingOrder: ["desc", "asc"],
      suppressNavigable: ({ data }) => isTotal(data),
      suppressKeyboardEvent: ({ event }) => {
        if (event.key !== "Tab" || !event.shiftKey) return false;
        event.preventDefault();
        boxes.amount?.focus();
        return true;
      },
    },
    tabToNextCell: () => false,
    focusGridInnerElement: ({ fromBottom }) => {
      if (!fromBottom || !enterRows()) boxes[fromBottom ? "amount" : "date"]?.focus();
      return true;
    },
    onSortChanged: (e) => {
      const s = e.api.getColumnState().find((c) => c.sort);
      const next = s ? `${s.colId}:${s.sort}` : "date:desc";
      if (next !== `${sort.by}:${sort.dir}`) onsort(next);
    },
    animateRows: false,
    enableCellTextSelection: true,
    getRowId: ({ data }) => data.id,
    getRowHeight: ({ data }) => (isTotal(data) ? foot + 1 : 40),
    onGridSizeChanged: (e) => (width = e.clientWidth),
    onBodyScroll: () => onscroll?.(),
    onCellClicked: (e) => {
      if (!getSelection()?.toString()) press(e.data, e.column.getColId(), e.event?.target ?? null);
    },
    onCellKeyDown: (e) => {
      if ((e.event as KeyboardEvent).key === "Enter" && "column" in e) press(e.data, e.column.getColId(), e.event!.target);
    },
  };

  $effect(() => {
    width = host.clientWidth;
    api = untrack(() => createGrid(host, options));
    const off = on(host, "keydown", onheaderkey, { capture: true });
    return () => {
      off();
      api?.destroy();
    };
  });

  $effect(() => {
    const px = JSON.parse(sizes);
    untrack(() => api?.setGridOption("columnDefs", defs(px)));
  });
  const order = $derived(`${sort.by}:${sort.dir}`);
  $effect(() => {
    void sizes;
    const [colId, dir] = order.split(":") as [ColumnId, Sort["dir"]];
    api?.applyColumnState({ state: [{ colId, sort: dir }], defaultState: { sort: null } });
  });
  $effect(() => {
    void compact;
    api?.setGridOption("rowData", rows);
    api?.refreshCells({ force: true });
  });
  $effect(() => {
    void show;
    void compact;
    api?.setGridOption("pinnedBottomRowData", [{ id: "total", ...totals }]);
    api?.refreshCells({ force: true, rowNodes: [api.getPinnedBottomRow(0)!] });
  });
  $effect(() => {
    for (const { colId } of columns) {
      const box = boxes[colId], text = drafts[colId].text;
      if (box && box.value !== text) box.value = text;
    }
  });
  $effect(() => {
    void scrollKey;
    untrack(() => {
      if (api && rows.length) api.ensureIndexVisible(0, "top");
    });
  });
  snapshot({
    id: "transactions-table",
    capture: () => Math.round((api?.getVerticalPixelRange().top ?? 0) / 40),
    restore: (row) => {
      if (row > 0 && row < rows.length) api?.ensureIndexVisible(row, "top");
    },
  });
</script>

<svelte:window {onkeydown} />

<div bind:this={host} class="okane-grid h-full w-full" style:--foot="{foot}px"></div>

<style>
  .okane-grid :global(.ag-row) {
    cursor: pointer;
  }
  .okane-grid :global(.okane-first) {
    padding-left: 1rem;
  }
  .okane-grid :global(.okane-last) {
    padding-right: 1rem;
    border-right-color: transparent;
  }
  .okane-grid :global(.ag-cell.okane-first) {
    padding-left: calc(1rem - 1px);
  }
  .okane-grid :global(.ag-cell.okane-last) {
    padding-right: calc(1rem - 1px);
  }
  .okane-grid :global(.ag-right-aligned-header .ag-sort-indicator-container) {
    margin-right: 0.375rem;
  }
  .okane-grid :global(.ag-header-cell:hover .ag-header-cell-resize::after) {
    background: var(--border);
  }
  .okane-grid :global(.ag-cell.ag-cell-focus:focus) {
    border-color: transparent;
    border-left-color: transparent;
  }
  .okane-grid :global(.ag-cell:focus-visible),
  .okane-grid :global(.ag-header-cell:focus-visible) {
    box-shadow: inset 0 0 0 2px var(--ring);
  }
  .okane-grid :global(.ag-scrollbar-invisible > .ag-body-vertical-scroll-start-spacer) {
    visibility: hidden;
  }
  .okane-grid :global(.okane-pick:hover) {
    background: var(--accent);
  }
  .okane-grid :global(.ag-row:not(.ag-row-pinned) .ag-cell) {
    line-height: 37px !important;
  }
  .okane-grid :global(.okane-pill),
  .okane-grid :global(.okane-bank) {
    position: relative;
    top: -1px;
  }
  .okane-grid :global(.okane-bank) {
    width: 1.5rem;
    height: 1.5rem;
    margin-right: 0.5rem;
    vertical-align: middle;
  }
  .okane-grid :global(.okane-muted) {
    color: var(--muted-foreground);
  }
  .okane-grid :global(.okane-num) {
    font-variant-numeric: tabular-nums;
  }
  .okane-grid :global(.okane-in) {
    color: var(--viz-income);
  }
  .okane-grid :global(.okane-out) {
    color: var(--viz-expense);
  }
  .okane-grid :global(.okane-struck) {
    text-decoration: line-through;
  }
  .okane-grid :global(.okane-payee) {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    container-type: inline-size;
  }
  .okane-grid :global(.okane-payee[data-inside]) {
    padding-left: 1.5rem;
  }
  .okane-grid :global(.okane-chevron) {
    flex-shrink: 0;
    color: var(--muted-foreground);
  }
  .okane-grid :global(.okane-payee[data-open="true"] .okane-chevron) {
    transform: rotate(90deg);
  }
  .okane-grid :global(.okane-name),
  .okane-grid :global(.okane-note) {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .okane-grid :global(.okane-name) {
    flex: 0 1 auto;
  }
  .okane-grid :global(.okane-note) {
    flex: 0 1000 auto;
    min-width: 3rem;
    font-size: 14px;
  }
  @container (max-width: 14rem) {
    .okane-grid :global(.okane-note) {
      display: none;
    }
  }
  .okane-grid :global(.okane-tag) {
    flex-shrink: 0;
    padding: 0 0.375rem;
    border-radius: 0.25rem;
    border: 1px solid var(--border);
    color: var(--muted-foreground);
    font-size: 13px;
    line-height: 1.125rem;
  }
  .okane-grid :global(.okane-tag[data-s="pending"]) {
    border-color: transparent;
    background: color-mix(in oklab, var(--pending) 25%, transparent);
    color: color-mix(in oklab, var(--pending) 40%, var(--foreground));
  }
  .okane-grid :global(.ag-header-group-cell .ag-header-cell-comp-wrapper) {
    position: static;
  }
  .okane-grid :global(.okane-search) {
    position: absolute;
    inset: 0;
    display: flex;
    cursor: text;
  }
  .okane-grid :global(.okane-search button) {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 2rem;
    color: var(--muted-foreground);
    cursor: pointer;
  }
  .okane-grid :global(.okane-search button:hover) {
    color: var(--foreground);
  }
  .okane-grid :global(.okane-search input:placeholder-shown + button) {
    display: none;
  }
  .okane-grid :global(.ag-body-vertical-scroll:not(.ag-scrollbar-invisible) .ag-body-vertical-scroll-start-spacer) {
    background: linear-gradient(var(--border), var(--border)) 0 39px / 100% 1px no-repeat;
  }
  .okane-grid :global(.okane-search input) {
    width: 100%;
    min-width: 0;
    padding: 0 0.75rem;
    outline: none;
    background: transparent;
    color: var(--foreground);
    font-size: 15px;
    font-weight: 400;
  }
  .okane-grid :global(.okane-search-date input) {
    padding-left: 1rem;
  }
  .okane-grid :global(.okane-search-amount input) {
    padding-right: 1rem;
    text-align: right;
  }
  .okane-grid :global(.okane-search input::placeholder) {
    color: var(--muted-foreground);
  }
  .okane-grid :global(.okane-search:hover) {
    background: color-mix(in oklab, var(--muted) 50%, transparent);
  }
  .okane-grid :global(.okane-search:has(input:focus-visible)) {
    box-shadow: inset 0 0 0 2px var(--ring);
  }
  .okane-grid :global(.okane-search:has(input:not(:placeholder-shown))) {
    background: var(--accent);
  }
  .okane-grid :global(.ag-row-pinned) {
    cursor: default;
    background: color-mix(in oklab, var(--muted) 50%, var(--card));
    font-weight: 600;
  }
  .okane-grid :global(.ag-row-pinned .ag-cell) {
    line-height: var(--foot);
  }
  .okane-grid :global(.ag-row-pinned .okane-pick:hover) {
    background: none;
  }
  .okane-grid :global(.okane-count) {
    display: flex;
    flex-wrap: wrap;
    height: var(--foot);
    overflow: hidden;
    color: var(--muted-foreground);
    font-weight: 400;
  }
  .okane-grid :global(.okane-count > span) {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .okane-grid :global(.okane-count > span[data-missing]) {
    flex: 1 1 3rem;
  }
  .okane-grid :global(.okane-two) {
    display: inline-grid;
    align-content: center;
    justify-items: end;
    height: var(--foot);
    line-height: 1.2;
    vertical-align: top;
  }
  .okane-grid :global(.okane-second) {
    color: var(--muted-foreground);
    font-size: 13px;
    font-weight: 400;
  }
  .okane-grid :global(.okane-label) {
    margin-right: 0.5rem;
    color: var(--muted-foreground);
    font-weight: 400;
  }
</style>
