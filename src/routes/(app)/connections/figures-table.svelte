<script lang="ts" module>
  import { formatMoney } from "#lib/currency.ts";
  import { fitColumns, roomFor } from "#lib/fit-columns.ts";

  export type Figures = {
    transactions: number;
    pending?: number;
    firstAt: string | null;
    lastAt: string | null;
    importedAt: string | null;
    money: { currency: number; income: number; expense: number; net: number }[];
    own?: { currency: number; net: number } | null;
    second?: { currency: number; income: number; expense: number; net: number } | null;
  };

  type Sum = "income" | "expense" | "net";
  type Column = "name" | "count" | "first" | "last" | "import" | Sum;

  const GROUPS: Column[][] = [["name", "net"], ["count", "last"], ["income", "expense"], ["first"], ["import"]];

  export function fitFigures(width: number, rows: Figures[], total: Figures, dense = false) {
    const written = (what: Sum, whole: boolean) =>
      [...rows, total].flatMap((f) => [
        ...f.money.map((m) => formatMoney(m[what], m.currency, whole)),
        ...(f.second ? [formatMoney(f.second[what], f.second.currency, whole)] : []),
        ...(f.own && what === "net" ? [formatMoney(f.own.net, f.own.currency, whole)] : []),
      ]);
    const fit = fitColumns(width, GROUPS, 3, (k, whole) => {
      if (k === "name") return dense ? 185 : 200;
      if (k === "import") return 165;
      if (k === "count" || k === "first" || k === "last") return 115;
      return roomFor(written(k, whole), 100) + (dense && k === "net" ? 4 : 0);
    });
    return { ...fit, narrow: !fit.shown.has("count") };
  }
</script>

<script lang="ts" generics="Row extends Figures & { id: string }">
  import { count } from "#lib/count.ts";
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import Money from "#lib/components/app/money.svelte";
  import SecondTotal from "#lib/components/app/second-total.svelte";
  import { showDay, showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import { fileDrop } from "./file-drop.svelte.ts";

  let {
    title,
    rows,
    total,
    name,
    href,
    onpress,
    filesFor,
    dense = false,
    fill = false,
    width,
    place,
    class: klass,
  }: {
    title: string;
    rows: Row[];
    total: Figures;
    name: Snippet<[row: Row, narrow: boolean]>;
    href?: (row: Row | null) => string;
    onpress?: (row: Row) => void;
    filesFor?: (row: Row) => ((files: File[]) => void) | undefined;
    dense?: boolean;
    fill?: boolean;
    width?: number;
    place?: Attachment<HTMLElement>;
    class: string;
  } = $props();

  const COLUMNS: Column[] = ["name", "count", "first", "last", "import", "income", "expense", "net"];
  const LABEL: Record<Column, string> = {
    name: "", count: "Transactions", first: "First used", last: "Last used", import: "Last import", income: "Money in", expense: "Money out", net: "Balance",
  };

  let measured = $state(0);
  const fit = $derived(fitFigures(width ?? measured, rows, total, dense));
  const shown = $derived(COLUMNS.filter((k) => fit.shown.has(k)));

  function press(e: MouseEvent, row: Row) {
    if (!(e.target as Element).closest("a")) onpress?.(row);
  }

  const height = $derived(!dense ? "h-16" : rows.some((r) => r.own) ? "h-13" : "h-11");
  const [LEFT, RIGHT, SIDES] = $derived(dense ? ["pl-5", "pr-5", "px-5"] : ["pl-4", "pr-4", "px-4 md:px-6"]);
  const LINK = "outline-none underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
  const DATE = "num text-muted-foreground text-right font-normal";
  const DROP = "bg-foreground/[0.07] outline-foreground/60 outline-2 -outline-offset-2 outline-dashed";
</script>

{#snippet columns()}
  <colgroup>{#each shown as k (k)}<col style={fit.share(k)} />{/each}</colgroup>
{/snippet}

{#snippet sums(f: Figures, k: Sum)}
  {#each f.money as m (m.currency)}
    <Money value={m[k]} currency={m.currency} tone={k === "net" ? "plain" : "auto"} whole={fit.whole} class="block" />
  {:else}
    <span class="text-muted-foreground font-normal">—</span>
  {/each}
  {#if k === "net" && f.own}<SecondTotal value={f.own.net} currency={f.own.currency} whole={fit.whole} />{/if}
  {#if f.second}<SecondTotal value={f.second[k]} currency={f.second.currency} whole={fit.whole} />{/if}
{/snippet}

{#snippet figures(f: Figures, link: string | undefined, pending: boolean)}
  {#each shown.slice(1) as k (k)}
    {#if k === "count"}
      <td class="num text-right transition-colors {link && f.transactions ? 'hover:bg-muted relative' : ''} {f.transactions ? '' : 'text-muted-foreground'}">
        {#if link && f.transactions}
          <a href={link} title="Show these transactions" class={LINK}>{formatNumber(f.transactions)}</a>
        {:else}
          {formatNumber(f.transactions)}
        {/if}
        {#if pending && f.pending}<span class="text-muted-foreground block text-xs">{f.pending} pending</span>{/if}
      </td>
    {:else if k === "first"}
      <td class={DATE}>{f.firstAt ? showDay(f.firstAt) : "—"}</td>
    {:else if k === "last"}
      <td class={DATE}>{f.lastAt ? showDay(f.lastAt) : "—"}</td>
    {:else if k === "import"}
      <td class={DATE}>{f.importedAt ? showDeviceTime(f.importedAt) : "—"}</td>
    {:else if k !== "name"}
      <td class="py-1 text-right whitespace-nowrap {k === 'net' ? `${RIGHT} font-semibold` : ''}">{@render sums(f, k)}</td>
    {/if}
  {/each}
{/snippet}

{#snippet totalRow()}
  <tr class="bg-muted/50 h-11 font-semibold">
    <th scope="row" class="py-1 text-left font-semibold {LEFT}">Total</th>
    {@render figures(total, href?.(null), false)}
  </tr>
{/snippet}

<div bind:clientWidth={measured} class="flex min-w-0 flex-col {fill && !fit.narrow ? 'relative min-h-96 low:min-h-0' : ''} {fill ? 'flex-1' : ''} {klass}">
  {#if fit.narrow}
    <ul class={dense ? "" : "-mb-px"}>
      {#each rows as row (row.id)}
        {@const onfiles = filesFor?.(row)}
        <li class="active:bg-muted/50 relative flex items-center gap-3 border-b py-2 text-[0.9375rem] {dense ? 'last:border-0' : ''} {SIDES} {onfiles && fileDrop.over === row.id ? DROP : ''}" {...(onfiles ? fileDrop.target(row.id, onfiles) : {})}>
          <div class="min-w-0 flex-1">{@render name(row, true)}</div>
          <div class="text-right leading-5 font-semibold whitespace-nowrap">{@render sums(row, "net")}</div>
        </li>
      {/each}
    </ul>
    {#if rows.length > 1}
      <div class="sticky bottom-0 mt-auto bg-inherit text-[0.9375rem] font-semibold {dense ? '' : 'pb-[env(safe-area-inset-bottom)]'}">
        <div class="bg-muted/50 flex min-h-11 items-center justify-between gap-2 border-t py-1 {SIDES}">
          <span class="min-w-0 truncate">Total <span class="num text-muted-foreground ml-2 font-normal">{count(total.transactions, "transaction")}</span></span>
          <div class="text-right whitespace-nowrap">{@render sums(total, "net")}</div>
        </div>
      </div>
    {/if}
  {:else}
    <div {@attach place} class="flex flex-1 flex-col bg-inherit {fill ? 'absolute inset-0 scroll-pt-10 scroll-pb-11 overflow-auto low:static low:overflow-visible' : ''}">
      <table class="table-lines w-full table-fixed bg-inherit text-[0.9375rem]">
        {@render columns()}
        <thead class="bg-inherit shadow-[inset_0_-1px_0_var(--border)] {dense || fill ? 'sticky top-0 z-10' : ''}">
          <tr class="th {dense ? 'h-9' : 'h-10'}">
            {#each shown as k (k)}
              <th class="font-medium {k === 'name' ? LEFT : 'text-right'} {k === 'net' ? RIGHT : ''}">{LABEL[k] || title}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.id)}
            {@const onfiles = filesFor?.(row)}
            <tr class="relative border-b transition-colors {fill ? '' : 'last:border-0'} {height} {onpress ? 'cursor-pointer' : ''} {onpress || row.transactions ? 'hover:bg-muted/50' : ''} {onfiles && fileDrop.over === row.id ? DROP : ''}"
              onclick={(e) => press(e, row)} {...(onfiles ? fileDrop.target(row.id, onfiles) : {})}>
              <td class="py-1.5 {LEFT}">{@render name(row, false)}</td>
              {@render figures(row, href?.(row), true)}
            </tr>
          {/each}
        </tbody>
        {#if !fill && rows.length > 1}
          <tfoot class="bg-inherit shadow-[inset_0_1px_0_var(--border)] {dense ? 'sticky bottom-0 z-10' : ''}">{@render totalRow()}</tfoot>
        {/if}
      </table>
      {#if fill}
        <table class="table-lines -mt-px w-full flex-1 table-fixed" aria-hidden="true">
          {@render columns()}
          <tbody><tr>{#each shown as k (k)}<td></td>{/each}</tr></tbody>
        </table>
        {#if rows.length > 1}
          <div class="sticky bottom-0 z-10 bg-inherit pb-[env(safe-area-inset-bottom)]">
            <table class="table-lines w-full table-fixed bg-inherit text-[0.9375rem]" aria-label="Total">
              {@render columns()}
              <tfoot class="shadow-[inset_0_1px_0_var(--border)]">{@render totalRow()}</tfoot>
            </table>
          </div>
        {/if}
      {/if}
    </div>
  {/if}
</div>
