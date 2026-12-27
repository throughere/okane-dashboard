<script lang="ts">
  import Money from "#lib/components/app/money.svelte";
  import { HOLDERS } from "#lib/drill.ts";
  import { pickMetric } from "#lib/stat.ts";
  import type { ReportConfig, WidgetData } from "#lib/engine/widgets.ts";
  import { formatNumber } from "#lib/numbers.ts";

  let {
    data,
    config: c,
    groupLabel,
    metricLabel,
    hrefFor,
    class: klass = "",
  }: {
    data: WidgetData;
    config: ReportConfig;
    groupLabel: string;
    metricLabel: string;
    hrefFor: (key: string | null) => string | undefined;
    class?: string;
  } = $props();

  const isCount = $derived(c.metric === "count");
  const balance = $derived(c.metric === "balance");
  const flows = $derived(balance || c.metric === "net");
  const tone = $derived(balance ? "plain" : "auto");
  const totals = $derived(data.totals && (!balance || HOLDERS.includes(c.group)) ? data.totals : null);
  const sum = (f: (r: WidgetData["rows"][number]) => number) => data.rows.reduce((a, r) => a + f(r), 0);
  const cell = "text-right whitespace-nowrap";
</script>

{#snippet amounts(r: { count: number; income: number; expense: number; value: number }, plain: "auto" | "plain")}
  {#if !isCount}<td class="num {cell} @max-[26rem]:hidden">{formatNumber(r.count)}</td>{/if}
  {#if flows}
    <td class="{cell} @max-2xl:hidden"><Money value={r.income} currency={data.currency} /></td>
    <td class="{cell} @max-2xl:hidden"><Money value={r.expense} currency={data.currency} /></td>
  {/if}
  <td class="{cell} pr-4">
    {#if isCount}<span class="num">{formatNumber(r.value)}</span>{:else}<Money value={r.value} currency={data.currency} tone={plain} />{/if}
  </td>
{/snippet}

<section class="bg-card @container flex min-w-0 flex-col overflow-hidden rounded-xs border {klass}">
  <div class="min-h-0 flex-1 overflow-y-auto">
    <table class="table-lines h-full w-full text-[0.9375rem]">
      <thead class="bg-card sticky top-0 z-10">
        <tr class="th h-10 shadow-[inset_0_-1px_0_var(--border)]">
          <th class="w-full pl-4 font-medium @2xl:w-1/3">{groupLabel}</th>
          {#if !isCount}<th class="text-right font-medium @max-[26rem]:hidden">Transactions</th>{/if}
          {#if flows}
            <th class="text-right font-medium @max-2xl:hidden">Income</th>
            <th class="text-right font-medium @max-2xl:hidden">Spending</th>
          {/if}
          <th class="pr-4 text-right font-medium">{metricLabel}</th>
        </tr>
      </thead>
      <tbody>
        {#each data.rows as r (r.key)}
          {@const href = r.key === "__other" ? undefined : hrefFor(r.key)}
          <tr class="hover:bg-muted/50 h-10 border-b">
            <td class="max-w-0 pl-4" title={r.label}>
              <svelte:element this={href ? "a" : "div"} {href} class="truncate rounded-xs {href ? '-mx-1 block px-1 outline-none pointer-coarse:-my-2 pointer-coarse:py-2 focus-visible:ring-2 focus-visible:ring-ring hover:underline' : ''}">{r.label}</svelte:element>
            </td>
            {@render amounts(r, tone)}
          </tr>
        {/each}
        <tr class="max-lg:hidden" aria-hidden="true">
          <td class="p-0"></td>
          {#if !isCount}<td class="p-0 @max-[26rem]:hidden"></td>{/if}
          {#if flows}<td class="p-0 @max-2xl:hidden"></td><td class="p-0 @max-2xl:hidden"></td>{/if}
          <td class="p-0"></td>
        </tr>
      </tbody>
      {#if totals && data.rows.length > 1}
        <tfoot class="bg-card sticky bottom-0 z-10">
          <tr class="bg-muted/50 h-11 font-semibold shadow-[inset_0_1px_0_var(--border)]">
            <td class="pl-4">Total</td>
            {@render amounts({ count: sum((r) => r.count), income: sum((r) => r.income), expense: sum((r) => r.expense), value: balance ? totals.net : pickMetric(totals, c.metric) }, tone)}
          </tr>
        </tfoot>
      {/if}
    </table>
  </div>
</section>
