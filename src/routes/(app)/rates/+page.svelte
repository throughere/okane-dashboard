<script lang="ts">
  import { showDay } from "#lib/client/dates.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import FigureStrip from "#lib/components/app/figure-strip.svelte";
  import type { Figure } from "#lib/components/app/page-chrome.svelte.ts";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import LineChart from "#lib/components/charts/line-chart.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import RefreshIcon from "@lucide/svelte/icons/refresh-cw";
  import Converter from "./converter.svelte";
  import { currencyAlpha, currencyName, formatMoney } from "#lib/currency.ts";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { api, ApiError, Unauthorized } from "#lib/client/api.ts";
  import { CommandError } from "#lib/client/commands/index.ts";

  const data = $derived(pages.rates(db.ledger, { search: hash }));
  const act = new Action();
  const updating = $derived(act.pending);

  const UAH = 980;
  const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const weekday = (iso: string) => WEEK[new Date(`${iso}T00:00:00Z`).getUTCDay()];

  const kop = (rate: number) => Math.round(rate * data.unit * 10000) / 100;
  const money = (rate: number) => formatMoney(kop(rate), UAH);
  const delta = (now: number, before: number) => Math.round(kop(now)) - Math.round(kop(before));
  const pct = (now: number, before: number) => (now / before - 1) * 100;
  const signed = (v: number, text: string) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${text}`;
  const tone = (v: number) => (v > 0 ? "text-[var(--viz-income)]" : v < 0 ? "text-[var(--viz-expense)]" : "text-muted-foreground");
  const pctText = (v: number) => signed(v, `${Math.abs(v).toFixed(2)}%`);
  const deltaText = (v: number) => signed(v, formatMoney(Math.abs(v), UAH));

  const PERIODS = [
    { value: "1m", label: "1M" },
    { value: "3m", label: "3M" },
    { value: "1y", label: "1Y" },
    { value: "5y", label: "5Y" },
    { value: "all", label: "All" },
  ];
  const PERIOD_NAME: Record<string, string> = { "1m": "month", "3m": "3 months", "1y": "year", "5y": "5 years", all: "all time" };

  const link = (patch: Record<string, string>) => {
    const p = hash.copy();
    for (const [k, v] of Object.entries(patch)) p.set(k, v);
    return hashHref(page.url.pathname, p);
  };

  const unitText = $derived(`${data.unit.toLocaleString("en-GB")} ${currencyAlpha(data.quote)}`);
  const points = $derived.by(() => {
    const s = data.series;
    const step = Math.max(1, Math.ceil(s.length / 300));
    return s.filter((_, i) => i % step === 0 || i === s.length - 1).map((r) => ({ key: r.day, label: showDay(r.day), value: kop(r.rate) }));
  });
  const latestDay = $derived(data.latest ? showDay(data.latest.day) : "");
  const first = $derived(data.series[0]);
  const last = $derived(data.series.at(-1));
  const periodChange = $derived(first && last && data.series.length > 1 ? { abs: delta(last.rate, first.rate), pct: pct(last.rate, first.rate) } : null);
  const recent = $derived(data.table.filter((r) => !["Sat", "Sun"].includes(weekday(r.day))).slice(0, 8));
  const changeTone = (v: number): Figure["tone"] => (v > 0 ? "income" : v < 0 ? "expense" : "neutral");
  const dayChange = $derived(data.latest && data.previous ? { abs: delta(data.latest.rate, data.previous.rate), pct: pct(data.latest.rate, data.previous.rate) } : null);

  const figures = $derived.by<Figure[]>(() => {
    if (!data.latest) return [];
    const out: Figure[] = [
      {
        label: `${unitText} · ${weekday(data.latest.day)} ${showDay(data.latest.day)}`,
        value: money(data.latest.rate),
        hint: dayChange ? `${pctText(dayChange.pct)} since ${showDay(data.previous!.day)}` : undefined,
      },
      {
        label: `Change over the ${PERIOD_NAME[data.period]}`,
        value: periodChange ? deltaText(periodChange.abs) : "—",
        tone: changeTone(periodChange?.abs ?? 0),
        hint: periodChange && first ? `${pctText(periodChange.pct)} since ${showDay(first.day)}` : undefined,
      },
    ];
    if (data.stats) {
      out.push(
        { label: "High", value: money(data.stats.high.rate), hint: showDay(data.stats.high.day) },
        { label: "Low", value: money(data.stats.low.rate), hint: showDay(data.stats.low.day) },
        { label: "Average", value: money(data.stats.average), hint: `over the ${PERIOD_NAME[data.period]}` },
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
        if (e instanceof ApiError && !(e instanceof Unauthorized)) throw new CommandError("Could not reach the National Bank. Try again later.");
        throw e;
      }
    });
    if (added != null) act.success = added ? `${added} new rate${added > 1 ? "s" : ""}` : "Already up to date";
  }
</script>

<svelte:head><title>{currencyAlpha(data.quote)} rate · Okane</title></svelte:head>

<PageChrome
  title="Exchange rates"
  help={{
    title: "Exchange rates",
    body: [
      "Official daily rates of the National Bank of Ukraine. Each transaction uses the rate of its own day.",
      "If a rate is missing, press Update.",
    ],
  }}
>
  {#snippet controls()}
    <CurrencyPicker value={String(data.quote)} pinned={data.pinned} exclude={[UAH]} class="w-28 shrink-0" onchange={(v) => goto(link({ c: v }))} />
  {/snippet}
  {#snippet actions()}
    <Button size="sm" variant="outline" class="h-8 gap-1.5" disabled={updating} onclick={update}>
      <RefreshIcon class="size-4 {updating ? 'animate-spin' : ''}" /><span class="max-sm:hidden">Update</span>
    </Button>
  {/snippet}
</PageChrome>

{#if act.error}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{:else if act.success}
  <p class="text-muted-foreground mb-4 text-sm" role="status">{act.success}</p>
{/if}

{#if !data.latest}
  <Panel>
    <p class="text-muted-foreground py-16 text-center text-sm">No {currencyAlpha(data.quote)} rates yet. Press Update.</p>
  </Panel>
{:else}
  <div class="grid gap-4">
    <FigureStrip size="page" figures={figures} />

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Panel title="{currencyName(data.quote)} · {unitText} in hryvnia">
        {#snippet actions()}
          <Segmented size="xs" items={PERIODS} value={data.period} onchange={(v) => goto(link({ p: v }))} />
        {/snippet}
        {#if points.length > 1}
          <LineChart rows={points} currency={UAH} height={394} zero={false} precise />
        {:else}
          <p class="text-muted-foreground py-16 text-center text-sm">Not enough rates for this period.</p>
        {/if}
      </Panel>

      <div class="grid content-start items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
        <Panel title="Convert">
          {#snippet meta()}<span>{latestDay} rate</span>{/snippet}
          {#key data.quote}
            <Converter quote={data.quote} rate={data.latest.rate} unit={data.unit} />
          {/key}
        </Panel>

        <Panel title="Recent days" flush>
          {#snippet meta()}<span>{unitText}</span>{/snippet}
          <table class="table-lines w-full text-sm">
            <tbody>
              {#each recent as r (r.day)}
                {@const d = r.before == null ? 0 : delta(r.rate, r.before)}
                <tr class="border-b last:border-0">
                  <td class="py-2 pl-4 whitespace-nowrap">
                    <span class="text-muted-foreground inline-block w-11">{weekday(r.day)}</span>{showDay(r.day)}
                  </td>
                  <td class="num py-2 text-right font-medium">{money(r.rate)}</td>
                  <td class="num w-24 py-2 pr-4 text-right {tone(d)}" title={d && r.before != null ? pctText(pct(r.rate, r.before)) : undefined}>
                    {d ? deltaText(d) : "—"}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  </div>
{/if}
