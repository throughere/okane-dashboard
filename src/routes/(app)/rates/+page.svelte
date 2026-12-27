<script lang="ts">
  import { showDay } from "#lib/client/dates.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import FigureStrip from "#lib/components/app/figure-strip.svelte";
  import type { Figure } from "#lib/components/app/page-chrome.svelte.ts";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import LineChart from "#lib/components/charts/line-chart.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import SwapIcon from "@lucide/svelte/icons/arrow-left-right";
  import RefreshIcon from "@lucide/svelte/icons/refresh-cw";
  import CoinsIcon from "@lucide/svelte/icons/coins";
  import Converter from "./converter.svelte";
  import { currencyAlpha, currencyName, formatRate } from "#lib/currency.ts";
  import { shortWeekday } from "#lib/dates.ts";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { api, ApiError, Unauthorized } from "#lib/client/api.ts";
  import { CommandError } from "#lib/client/commands/index.ts";
  import { formatNumber, localised } from "#lib/numbers.ts";

  const data = $derived(pages.rates(db.ledger, { search: hash }));
  const act = new Action(true);
  const updating = $derived(act.pending);

  const weekday = (iso: string) => shortWeekday(new Date(`${iso}T00:00:00Z`).getUTCDay());

  const size = $derived(data.latest ? data.latest.rate * data.unit : 0);
  const digits = $derived(size < 10 ? 4 : size < 1000 ? 2 : 0);
  const steps = (rate: number) => Math.round(rate * data.unit * 10 ** digits);
  const written = (n: number) => formatRate(n / 10 ** digits, data.base, digits);
  const money = (rate: number) => written(steps(rate));
  const delta = (now: number, before: number) => steps(now) - steps(before);
  const pct = (now: number, before: number) => (now / before - 1) * 100;
  const signed = (v: number, text: string) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${text}`;
  const tone = (v: number) => (v > 0 ? "text-[var(--viz-income)]" : v < 0 ? "text-[var(--viz-expense)]" : "text-muted-foreground");
  const pctText = (v: number) => signed(v, `${localised(Math.abs(v).toFixed(2))}%`);
  const deltaText = (v: number) => signed(v, written(Math.abs(v)));

  const PERIODS = [
    { value: "1m", label: "1M" },
    { value: "3m", label: "3M" },
    { value: "1y", label: "1Y" },
    { value: "5y", label: "5Y" },
    { value: "all", label: "All" },
  ];
  const CHANGE: Record<string, string> = { "1m": "Change in a month", "3m": "Change in 3 months", "1y": "Change in a year", "5y": "Change in 5 years" };

  const link = (patch: Record<string, string>) => {
    const p = hash.copy();
    for (const [k, v] of Object.entries(patch)) p.set(k, v);
    return hashHref(page.url.pathname, p);
  };

  const pair = (c: number, to: number) => goto(link({ c: String(c), to: String(to) }), { replace: true, reset: false });
  const swap = () => pair(data.base, data.quote);

  const unitText = $derived(`${formatNumber(data.unit)} ${currencyAlpha(data.quote)}`);
  const points = $derived.by(() => {
    const s = data.series;
    const step = Math.max(1, Math.ceil(s.length / 800));
    const kept = new Set([data.stats?.high.day, data.stats?.low.day, s.at(-1)?.day]);
    return s.filter((r, i) => i % step === 0 || kept.has(r.day)).map((r) => ({ key: r.day, label: showDay(r.day), value: steps(r.rate) }));
  });
  const first = $derived(data.series[0]);
  const last = $derived(data.series.at(-1));
  const change = $derived(first && last && data.series.length > 1 ? { abs: delta(last.rate, first.rate), pct: pct(last.rate, first.rate) } : null);

  let width = $state(0);
  const wide = $derived(width >= 896);
  const ROW = 40;
  let room = $state(0);
  const recent = $derived(data.table.slice(0, wide ? Math.max(1, Math.floor(room / ROW)) : 8));

  const figures = $derived.by<Figure[]>(() => {
    if (!data.latest) return [];
    const day = showDay(data.latest.day);
    const out: Figure[] = [
      { label: unitText, value: money(data.latest.rate), hint: data.previous ? `${day} · ${pctText(pct(data.latest.rate, data.previous.rate))}` : day },
      {
        label: CHANGE[data.period] ?? `Change since ${first?.day.slice(0, 4) ?? ""}`,
        value: change ? deltaText(change.abs) : "—",
        tone: !change?.abs ? "neutral" : change.abs > 0 ? "income" : "expense",
        hint: change ? pctText(change.pct) : undefined,
      },
    ];
    if (data.stats) {
      out.push(
        { label: "High", value: money(data.stats.high.rate), hint: showDay(data.stats.high.day) },
        { label: "Low", value: money(data.stats.low.rate), hint: showDay(data.stats.low.day) },
        { label: "Average", value: money(data.stats.average) },
      );
    }
    return out;
  });

  async function update() {
    const added = await act.task(async () => {
      try {
        const r = await api.rates.refresh();
        db.rates = (await api.rates.list()).rates;
        return r.added;
      } catch (e) {
        if (e instanceof ApiError && !(e instanceof Unauthorized)) throw new CommandError("Couldn’t get the rates. Try again later.");
        throw e;
      }
    });
    if (added != null) notice.say(added ? "Updated" : "Up to date");
  }
</script>

<svelte:head><title>Exchange rates · Okane</title></svelte:head>

<PageChrome
  title="Exchange rates"
  help={{ title: "Exchange rates", body: ["Rates of the National Bank of Ukraine. Each transaction uses the rate of its day."] }}
>
  {#snippet controls()}
    <div class="flex items-center gap-1">
      <CurrencyPicker value={String(data.quote)} pinned={data.currencies} class="w-20 shrink-0" onchange={(v) => (Number(v) === data.base ? swap() : pair(Number(v), data.base))} />
      <Button size="icon-sm" variant="ghost" class="max-sm:w-9" onclick={swap} aria-label="Swap" title="Swap"><SwapIcon class="size-4" /></Button>
      <CurrencyPicker value={String(data.base)} pinned={data.currencies} class="w-20 shrink-0" onchange={(v) => (Number(v) === data.quote ? swap() : pair(data.quote, Number(v)))} />
    </div>
  {/snippet}
  {#snippet actions()}
    <Button size="sm" variant="outline" class="gap-1.5" disabled={updating} onclick={update} aria-label="Update">
      <RefreshIcon class="size-4 {updating ? 'animate-spin' : ''}" /><span class="max-sm:hidden">Update</span>
    </Button>
  {/snippet}
</PageChrome>

{#if !data.latest}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={CoinsIcon} title="No rates yet">
      {#snippet action()}<Button variant="outline" disabled={updating} onclick={update}><RefreshIcon class={updating ? "animate-spin" : ""} />Update</Button>{/snippet}
    </EmptyState>
  </Panel>
{:else}
  <div class="@container flex flex-1 flex-col gap-4" bind:clientWidth={width}>
    <FigureStrip {figures} />

    <div class="flex flex-1 flex-col gap-4 @4xl:grid @4xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Panel title="{currencyAlpha(data.quote)} in {currencyAlpha(data.base)}" class="flex-1" bodyClass="relative min-h-72 sm:min-h-96 @4xl:min-h-64">
        {#snippet actions()}
          <Segmented label="Period" size="xs" items={PERIODS} value={data.period} onchange={(v) => goto(link({ p: v }), { replace: true, reset: false })} />
        {/snippet}
        {#if points.length > 1}
          <div class="absolute inset-3 sm:inset-4"><LineChart name={currencyName(data.quote)} rows={points} currency={data.base} zero={false} text={written} endLabel={false} /></div>
        {:else}
          <p class="text-muted-foreground absolute inset-0 grid place-items-center text-sm">No rates for this period</p>
        {/if}
      </Panel>

      <div class="flex min-w-0 flex-col gap-4">
        <Panel title="Convert">
          {#key `${data.quote} ${data.base}`}
            <Converter quote={data.quote} base={data.base} rate={data.latest.rate} unit={data.unit} />
          {/key}
        </Panel>

        <Panel title="Recent days" flush class="@4xl:flex-1" bodyClass="relative">
          <div class="@4xl:absolute @4xl:inset-0" bind:clientHeight={room}>
            <table class="table-lines h-full w-full text-[0.9375rem]">
              <tbody>
                {#each recent as r (r.day)}
                  {@const d = r.before == null ? 0 : delta(r.rate, r.before)}
                  <tr class="h-10 border-b last:border-0">
                    <td class="w-full px-4 whitespace-nowrap max-[24rem]:px-2">
                      <span class="text-muted-foreground inline-block w-10 max-[22.5rem]:hidden">{weekday(r.day)}</span>{showDay(r.day)}
                    </td>
                    <td class="num px-4 text-right font-medium max-[24rem]:px-2">{money(r.rate)}</td>
                    <td class="num min-w-20 px-4 text-right max-[24rem]:min-w-0 max-[24rem]:px-2 {tone(d)}" title={d && r.before != null ? pctText(pct(r.rate, r.before)) : undefined}>
                      {r.before == null ? "" : signed(d, formatNumber(Math.abs(d) / 10 ** digits, { minimumFractionDigits: digits, maximumFractionDigits: digits }))}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  </div>
{/if}
