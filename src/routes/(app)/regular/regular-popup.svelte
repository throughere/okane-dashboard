<script lang="ts">
  import { Action } from "#lib/client/action.svelte.ts";
  import { deleteRegular, setRegular } from "#lib/client/commands/index.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import BarChart from "#lib/components/charts/bar-chart.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { count } from "#lib/count.ts";
  import { formatMoney } from "#lib/currency.ts";
  import { drillHref } from "#lib/drill.ts";
  import { fold } from "#lib/fold.ts";
  import { EVERY, EVERY_LABEL, type Regular } from "#lib/engine/index.ts";
  import { formatNumber } from "#lib/numbers.ts";

  let { regular, show, onclosed }: { regular: Regular; show: number; onclosed: () => void } = $props();

  const BARS = 24;

  const act = new Action();
  let open = $state(true);
  let asking = $state(false);

  const r = $derived(regular);
  const one = $derived(r.payments.every((p) => p.currency === r.currency));
  const currency = $derived(one ? r.currency : show);
  const sums = $derived(r.payments.map((p) => (one ? p.amount : p.shown)));
  const [most, least] = $derived([Math.min(...sums), Math.max(...sums)]);
  const rows = $derived.by(() => {
    const by = new Map<string, number>();
    r.payments.forEach((p, i) => by.set(p.day, (by.get(p.day) ?? 0) - sums[i]));
    return [...by].slice(-BARS).map(([day, value]) => ({ key: day, label: showDay(day), value, income: 0, expense: 0 }));
  });
  const latest = $derived(r.payments.toReversed());
  const payees = $derived([...Map.groupBy(latest, (p) => fold(p.payee)).values()].map(([p]) => p.payee));

  const FACT = "flex min-h-8 items-center justify-between gap-3";

  const change = (every: string) => act.run((l) => setRegular(l, { ...r.target, every }));

  async function remove() {
    if (await act.run((l) => deleteRegular(l, r))) asking = open = false;
  }
</script>

{#snippet lead()}<BankLogo provider={r.account.provider} class="size-10" />{/snippet}

{#snippet fact(label: string, value: string)}
  <div class={FACT}><dt class="text-muted-foreground">{label}</dt><dd class="num text-right">{value}</dd></div>
{/snippet}

{#snippet amount(label: string, value: number, currency: number)}
  <div class={FACT}><dt class="text-muted-foreground">{label}</dt><dd class="whitespace-nowrap"><Money {value} {currency} /></dd></div>
{/snippet}

<Popup bind:open title={r.payee} about="{r.account.label} · {r.category ?? 'Uncategorised'}" size="lg" {lead} busy={act.pending} error={asking ? null : act.error} {onclosed} bodyClass="sm:grid-cols-2 sm:gap-x-8">
  {#if rows.length > 1}
    <div class="sm:col-span-2"><BarChart name="Payments" {rows} {currency} height={190} mode="net" minus hue="var(--viz-expense)" /></div>
  {/if}
  <dl class="grid min-w-0 grid-cols-1 content-start">
    <div class="{FACT} touch:min-h-10">
      <dt class="text-muted-foreground">How often</dt>
      <dd class="w-44"><AppSelect label="How often" options={EVERY.map((e) => ({ value: e, label: EVERY_LABEL[e] }))} bind:value={() => r.every, (every) => void change(every)} disabled={act.pending} /></dd>
    </div>
    {#if r.next}{@render fact("Next payment", showDay(r.next))}{/if}
    {@render fact("Last payment", showDay(r.last))}
    {@render fact("First payment", showDay(r.first))}
    {@render fact("Payments", formatNumber(r.payments.length))}
    {#if payees.length > 1}
      <div class="flex justify-between gap-3 py-1">
        <dt class="text-muted-foreground">Payees</dt>
        <dd class="min-w-0 text-right">{#each payees as p (p)}<div class="truncate" title={p}>{p}</div>{/each}</dd>
      </div>
    {/if}
  </dl>
  <dl class="grid min-w-0 grid-cols-1 content-start max-sm:-mt-4">
    {@render amount("Amount", r.amount, r.currency)}
    {@render amount("Per month", r.perMonth, show)}
    {@render amount("Per year", r.perYear, show)}
    {@render amount("Paid in total", r.paid, show)}
    {#if r.change}{@render fact("New price", `${formatMoney(r.change.from, r.change.currency)} → ${formatMoney(r.change.to, r.change.currency)}`)}{/if}
    {#if most !== least}
      {@render amount("Smallest", least, currency)}
      {@render amount("Biggest", most, currency)}
    {/if}
  </dl>
  <table class="w-full table-fixed text-sm max-sm:hidden sm:col-span-2">
    <colgroup><col class="w-28" /><col /><col class="w-[22%]" /><col class="w-[16%]" /><col class="w-28" /></colgroup>
    <thead>
      <tr class="th h-9 border-b text-left">
        <th class="font-medium">Date</th><th class="font-medium">Payee</th><th class="font-medium">Category</th><th class="font-medium">Account</th><th class="text-right font-medium">Amount</th>
      </tr>
    </thead>
    <tbody>
      {#each latest as p (p.id)}
        <tr class="h-9 border-b last:border-b-0">
          <td class="num text-muted-foreground">{showDay(p.day)}</td>
          <td class="truncate pr-3" title={p.payee}>{p.payee}</td>
          <td class="truncate pr-3" title={p.category}>{p.category ?? "Uncategorised"}</td>
          <td class="truncate pr-3" title={p.account}>{p.account}</td>
          <td class="text-right whitespace-nowrap"><Money value={p.amount} currency={p.currency} /></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <ul class="border-t sm:hidden">
    {#each latest as p (p.id)}
      <li class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b py-2 text-sm last:border-b-0">
        <span class="truncate">{p.payee}</span>
        <Money value={p.amount} currency={p.currency} />
        <span class="num text-muted-foreground col-span-2 truncate text-xs">{showDay(p.day)} · {p.category ?? "Uncategorised"} · {p.account}</span>
      </li>
    {/each}
  </ul>
  {#snippet start()}
    <Button variant="destructive-ghost" disabled={act.pending} onclick={() => (asking = true)}>Delete</Button>
  {/snippet}
  {#snippet footer()}
    <Button href={drillHref({ label: r.payee, regular: r.id, counted: true })}>Show {count(r.payments.length, "transaction")}</Button>
  {/snippet}
</Popup>

<Confirm bind:open={asking} title="Delete “{r.payee}”?" body={r.found ? "Its transactions stay. You can bring it back in Settings." : "Its transactions stay."} busy={act.pending} error={act.error} onconfirm={remove} />
