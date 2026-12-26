<script lang="ts">
  import { BANK_LOGOS } from "#lib/bank-logos.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { localTime } from "#lib/time.ts";
  import {
    createGrid,
    ModuleRegistry,
    AllCommunityModule,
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
  import { Draft } from "#lib/client/draft.svelte.ts";
  import { formatMoney } from "#lib/currency.ts";
  import { categoryColor } from "#lib/category-look.ts";
  import type { Column as ColumnId, FoundRow, Sort, TxFilter } from "#lib/engine/index.ts";

  ModuleRegistry.registerModules([AllCommunityModule]);

  type Total = { id: "total"; transactions: number; skipped: number; missing: number; income: number; expense: number; own: { currency: number; income: number; expense: number }[] };
  type Line = FoundRow | Total;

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
    rows: FoundRow[];
    totals: Omit<Total, "id">;
    show: number;
    find: TxFilter["find"];
    sort: Sort;
    looks?: Record<string, { icon: string | null; color: string | null }>;
    scrollKey?: string;
    onopen: (row: FoundRow) => void;
    oncategory: (row: FoundRow, cell: HTMLElement) => void;
    onsort: (sort: string) => void;
    onfind: (column: ColumnId, text: string) => void;
    onscroll?: () => void;
  } = $props();

  let host: HTMLDivElement;
  let width = $state(0);
  const compact = $derived(width > 0 && width < 900);
  let api: GridApi<Line> | undefined;

  const isTotal = (r: Line | undefined): r is Total => r?.id === "total";

  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const tint = (v: number) => (v > 0 ? "okane-in" : v < 0 ? "okane-out" : "okane-muted");
  const tag = (text: string, kind = "") => `<span class="okane-tag" data-s="${kind}">${text}</span>`;

  const n = (v: number) => v.toLocaleString("en-GB");
  const sum = (v: number, own: (o: Total["own"][number]) => number, label = "") => {
    const exact = totals.own.filter((o) => own(o)).map((o) => formatMoney(own(o), o.currency)).join("  ");
    return `<span class="okane-num ${tint(v)}" title="${exact}">${label && !compact ? `<span class="okane-label">${label}</span>` : ""}${formatMoney(v, show)}</span>`;
  };
  const counted = () =>
    `${n(totals.transactions)} transaction${totals.transactions === 1 ? "" : "s"}` +
    (totals.skipped ? ` · ${n(totals.skipped)} not counted` : "") +
    (totals.missing ? ` · ${n(totals.missing)} without an exchange rate` : "");

  const TOTAL: Record<ColumnId, () => string> = {
    date: () => "Total",
    description: () => `<span class="okane-label">${counted()}</span>`,
    category: () => sum(totals.income, (o) => o.income, "In"),
    account: () => sum(totals.expense, (o) => o.expense, "Out"),
    amount: () => sum(totals.income + totals.expense, (o) => o.income + o.expense),
  };

  type Cell = ICellRendererParams<Line, string | null> & { data: FoundRow };
  type Column = Omit<ColDef<Line>, "field"> & { colId: ColumnId };

  const amountClass = (p: CellClassParams<Line>) => {
    const r = p.data as FoundRow;
    return `ag-right-aligned-cell okane-last okane-num ${isTotal(p.data) ? "" : r.excluded ? "okane-muted okane-struck" : r.moved ? tint(r.amount) : "okane-muted"}`;
  };

  const columns: Column[] = [
    {
      colId: "date",
      headerName: "Date",
      width: 168,
      cellClass: "okane-first",
      headerClass: "okane-first",
      cellRenderer: ({ data }: Cell) => {
        const d = new Date(data.date);
        return `<span class="okane-num">${showDay(d)}</span>${compact ? "" : `<span class="okane-muted okane-num"> ${localTime(d)}</span>`}`;
      },
    },
    {
      colId: "description",
      headerName: "Payee",
      sortingOrder: ["asc", "desc"],
      flex: 1.7,
      minWidth: 200,
      cellRenderer: ({ data }: Cell) => {
        const text = data.description ? esc(data.description) : `<span class="okane-muted">No payee</span>`;
        const note = data.note ? `<span class="okane-muted okane-note">${esc(data.note)}</span>` : "";
        const tags = [
          data.status === "pending" ? tag("Pending", "pending") : "",
          data.status === "information" ? tag("Info only") : "",
          data.excluded ? tag("Left out") : "",
          data.edited ? tag("Edited") : "",
        ].join("");
        return `<span class="okane-payee"><span class="okane-name">${text}</span>${note}${tags}</span>`;
      },
    },
    {
      colId: "category",
      headerName: "Category",
      sortingOrder: ["asc", "desc"],
      flex: 1,
      minWidth: 190,
      cellClass: "okane-pick",
      cellRenderer: ({ data }: Cell) => {
        if (!data.category) return `<span class="okane-muted">Uncategorised</span>`;
        const look = looks[data.category];
        const hue = categoryColor(look?.color);
        const icon = look?.icon ? `<span class="okane-pill-icon">${esc(look.icon)}</span>` : "";
        return `<span class="okane-pill"${hue ? ` style="--c: ${hue}"` : ""}>${icon}${esc(data.category)}</span>`;
      },
    },
    {
      colId: "account",
      headerName: "Account",
      sortingOrder: ["asc", "desc"],
      flex: 1,
      minWidth: 170,
      cellRenderer: ({ data }: Cell) => {
        const logo = BANK_LOGOS[data.provider];
        const tile = logo ? `<span class="bank-logo okane-bank" style="${logo.style}" title="${esc(data.connection)}"><img src="${logo.src}" alt="" /></span>` : "";
        return `${tile}<span title="${esc(data.account)}">${esc(data.account)}</span>`;
      },
    },
    {
      colId: "amount",
      headerName: "Amount",
      width: 168,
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

  class SearchBox implements IHeaderGroupComp {
    #gui = document.createElement("label");
    init({ colId, name }: IHeaderGroupParams & { colId: ColumnId; name: string }) {
      const input = document.createElement("input");
      input.placeholder = "Search";
      input.autocomplete = "off";
      input.setAttribute("aria-label", `Search ${name.toLowerCase()}`);
      input.value = drafts[colId].text;
      input.oninput = () => drafts[colId].type(input.value, input.value ? 200 : 0);
      input.onkeydown = (e) => e.stopPropagation();
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = "×";
      clear.setAttribute("aria-label", `Clear the ${name.toLowerCase()} search`);
      clear.onclick = () => {
        drafts[colId].type("", 0);
        input.focus();
      };
      this.#gui.className = `okane-search okane-search-${colId}`;
      this.#gui.append(input, clear);
      boxes[colId] = input;
    }
    getGui() {
      return this.#gui;
    }
  }

  const NARROW: Partial<Record<ColumnId, Partial<Column>>> = {
    date: { width: 124 },
    description: { minWidth: 136 },
    category: { minWidth: 145 },
    account: { minWidth: 140 },
    amount: { width: 144 },
  };

  const defs = (narrow: boolean): ColGroupDef<Line>[] =>
    columns.map((c) => ({
      groupId: `search-${c.colId}`,
      headerGroupComponent: SearchBox,
      headerGroupComponentParams: { colId: c.colId, name: c.headerName },
      suppressStickyLabel: true,
      children: [{
        ...c,
        ...(narrow ? NARROW[c.colId] : {}),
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
    rowBorder: { color: "color-mix(in oklab, var(--border) 60%, transparent)" },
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
    columnDefs: defs(false),
    groupHeaderHeight: 40,
    suppressHeaderFocus: true,
    suppressNoRowsOverlay: true,
    defaultColDef: {
      sortable: true, resizable: true, filter: false, suppressHeaderFilterButton: true, suppressMovable: true,
      comparator: () => 0,
      sortingOrder: ["desc", "asc"],
    },
    onSortChanged: (e) => {
      const s = e.api.getColumnState().find((c) => c.sort);
      const next = s ? `${s.colId}:${s.sort}` : "date:desc";
      if (next !== `${sort.by}:${sort.dir}`) onsort(next);
    },
    animateRows: false,
    enableCellTextSelection: true,
    suppressCellFocus: true,
    getRowId: ({ data }) => data.id,
    getRowHeight: ({ data }) => (isTotal(data) ? 44 : 40),
    onGridSizeChanged: (e) => (width = e.clientWidth),
    onBodyScroll: () => onscroll?.(),
    onCellClicked: (e) => {
      if (!e.data || isTotal(e.data) || getSelection()?.toString()) return;
      const cell = (e.event?.target as Element | null)?.closest<HTMLElement>(".ag-cell");
      if (e.column.getColId() === "category" && cell) oncategory(e.data, cell);
      else onopen(e.data);
    },
  };

  $effect(() => {
    api = untrack(() => createGrid(host, options));
    return () => api?.destroy();
  });

  $effect(() => {
    const narrow = compact;
    untrack(() => api?.setGridOption("columnDefs", defs(narrow)));
  });
  const order = $derived(`${sort.by}:${sort.dir}`);
  $effect(() => {
    void compact;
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
</script>

<div bind:this={host} class="okane-grid h-full w-full"></div>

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
  .okane-grid :global(.ag-header-cell:hover .ag-header-cell-resize::after) {
    background: var(--border);
  }
  .okane-grid :global(.okane-pick:hover) {
    background: var(--accent);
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
  }
  .okane-grid :global(.okane-name),
  .okane-grid :global(.okane-note) {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .okane-grid :global(.okane-name) {
    flex: 0 1 auto;
  }
  .okane-grid :global(.okane-name:has(+ .okane-note)) {
    flex-shrink: 0;
    max-width: 70%;
  }
  .okane-grid :global(.okane-note) {
    flex: 0 1 auto;
    font-size: 14px;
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
    flex-shrink: 0;
    width: 2rem;
    color: var(--muted-foreground);
    font-size: 18px;
    font-weight: 400;
    cursor: pointer;
  }
  .okane-grid :global(.okane-search button:hover) {
    color: var(--foreground);
  }
  .okane-grid :global(.okane-search input:placeholder-shown + button) {
    display: none;
  }
  .okane-grid :global(.ag-body-vertical-scroll-start-spacer) {
    background: linear-gradient(var(--border), var(--border)) 0 40px / 100% 1px no-repeat;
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
    color: color-mix(in oklab, var(--muted-foreground) 70%, transparent);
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
  .okane-grid :global(.ag-row-pinned .okane-pick:hover) {
    background: none;
  }
  .okane-grid :global(.okane-label) {
    margin-right: 0.5rem;
    color: var(--muted-foreground);
    font-weight: 400;
  }
</style>
