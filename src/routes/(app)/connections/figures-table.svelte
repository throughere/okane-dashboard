<script lang="ts" module>
  export type Figures = {
    transactions: number;
    pending?: number;
    firstAt: string | null;
    lastAt: string | null;
    importedAt: string | null;
    money: { currency: number; income: number; expense: number; net: number }[];
    own?: { currency: number; net: number } | null;
  };

  export const counted = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;
</script>

<script lang="ts" generics="Row extends Figures & { id: string }">
  import type { Snippet } from "svelte";
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { showDay, showDeviceTime } from "#lib/client/dates.svelte.ts";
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
    class: klass,
  }: {
    title: string;
    rows: Row[];
    total: Figures;
    name: Snippet<[Row]>;
    href?: (row: Row | null) => string;
    onpress?: (row: Row) => void;
    filesFor?: (row: Row) => ((files: File[]) => void) | undefined;
    dense?: boolean;
    class: string;
  } = $props();

  function press(e: MouseEvent, row: Row) {
    if (!(e.target as Element).closest("a")) onpress?.(row);
  }

  const height = $derived(!dense ? "h-16" : rows.some((r) => r.own) ? "h-13" : "h-11");

  const MID = "hidden @min-[35rem]:table-cell";
  const WIDE = "hidden @min-[54rem]:table-cell";
  const FULL = "hidden @min-[74rem]:table-cell";
  const DATE = "num text-muted-foreground text-right whitespace-nowrap";
  const DROP = "bg-foreground/[0.07] outline-foreground/60 outline-2 -outline-offset-2 outline-dashed";
</script>

{#snippet money(f: Figures, what: "income" | "expense" | "net")}
  {#each f.money as m (m.currency)}
    <Money value={m[what]} currency={m.currency} tone={what === "net" ? "plain" : "auto"} class="block" />
  {:else}
    <span class="text-muted-foreground font-normal">—</span>
  {/each}
{/snippet}

{#snippet figures(f: Figures, link: string | undefined)}
  <td class="num {MID} py-2 text-right transition-colors {link && f.transactions ? 'hover:bg-muted relative' : ''} {f.transactions ? '' : 'text-muted-foreground'}">
    {#if link && f.transactions}
      <a href={link} title="Show these transactions"
        class="outline-none underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">{f.transactions.toLocaleString("en-GB")}</a>
    {:else}
      {f.transactions.toLocaleString("en-GB")}
    {/if}
    {#if f.pending}<span class="text-muted-foreground block text-xs">{f.pending} pending</span>{/if}
  </td>
  <td class="{FULL} {DATE}">{f.firstAt ? showDay(f.firstAt) : "—"}</td>
  <td class="{MID} {DATE}">{f.lastAt ? showDay(f.lastAt) : "—"}</td>
  <td class="{FULL} {DATE}">{f.importedAt ? showDeviceTime(f.importedAt) : "—"}</td>
  <td class="{WIDE} py-2 text-right whitespace-nowrap">{@render money(f, "income")}</td>
  <td class="{WIDE} py-2 text-right whitespace-nowrap">{@render money(f, "expense")}</td>
  <td class="{f.own ? 'py-0.5' : 'py-2'} pr-4 text-right font-semibold whitespace-nowrap">
    {@render money(f, "net")}
    {#if f.own}<span class="num text-muted-foreground block text-xs leading-tight font-normal">{formatMoney(f.own.net, f.own.currency)}</span>{/if}
  </td>
{/snippet}

<div class="@container {klass}">
  <table class="table-lines w-full table-fixed bg-inherit text-[0.9375rem]">
    <colgroup>
      <col />
      <col class="hidden @min-[35rem]:table-column @min-[35rem]:w-28 @min-[74rem]:w-[9.5%]" />
      <col class="hidden @min-[74rem]:table-column @min-[74rem]:w-[9.5%]" />
      <col class="hidden @min-[35rem]:table-column @min-[35rem]:w-28 @min-[74rem]:w-[9.5%]" />
      <col class="hidden @min-[74rem]:table-column @min-[74rem]:w-[13.5%]" />
      <col class="hidden @min-[54rem]:table-column @min-[54rem]:w-37 @min-[74rem]:w-[12%]" />
      <col class="hidden @min-[54rem]:table-column @min-[54rem]:w-37 @min-[74rem]:w-[12%]" />
      <col class="w-34 @min-[35rem]:w-37 @min-[74rem]:w-[12%]" />
    </colgroup>
    <thead class="{dense ? 'sticky top-0 z-10' : ''} bg-inherit shadow-[inset_0_-1px_0_var(--border)]">
      <tr class="th {dense ? 'h-9' : 'h-10'}">
        <th class="pl-4 font-medium">{title}</th>
        <th class="{MID} text-right font-medium">Transactions</th>
        <th class="{FULL} text-right font-medium">First used</th>
        <th class="{MID} text-right font-medium">Last used</th>
        <th class="{FULL} text-right font-medium">Last import</th>
        <th class="{WIDE} text-right font-medium">Money in</th>
        <th class="{WIDE} text-right font-medium">Money out</th>
        <th class="pr-4 text-right font-medium">Balance</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as row (row.id)}
        {@const onfiles = filesFor?.(row)}
        <tr class="relative border-b transition-colors last:border-0 {height} {onpress ? 'cursor-pointer' : ''} {onpress || row.transactions ? 'hover:bg-muted/50' : ''} {onfiles && fileDrop.over === row.id ? DROP : ''}"
          onclick={(e) => press(e, row)} {...onfiles && fileDrop.target(row.id, onfiles)}>
          <td class="py-1.5 pl-4">{@render name(row)}</td>
          {@render figures(row, href?.(row))}
        </tr>
      {/each}
    </tbody>
    {#if rows.length > 1}
      <tfoot class="{dense ? 'sticky bottom-0 z-10' : ''} bg-inherit shadow-[inset_0_2px_0_var(--border)]">
        <tr class="h-12 font-medium">
          <td class="py-2 pl-4">
            Total
            <span class="text-muted-foreground block text-xs font-normal @min-[35rem]:hidden">{counted(total.transactions, "transaction")}</span>
          </td>
          {@render figures(total, href?.(null))}
        </tr>
      </tfoot>
    {/if}
  </table>
</div>
