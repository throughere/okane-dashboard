<script lang="ts">
  import { count } from "#lib/count.ts";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { keepPlace } from "#lib/client/place.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Sparkline from "#lib/components/app/sparkline.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import Field from "#lib/components/app/field.svelte";
  import NoRates from "#lib/components/app/no-rates.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import SecondTotal from "#lib/components/app/second-total.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import PeriodPicker, { type Pick } from "#lib/components/app/period-picker.svelte";
  import { SERIES } from "#lib/components/charts/chart-utils.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import BankIcon from "@lucide/svelte/icons/landmark";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import PlugIcon from "@lucide/svelte/icons/plug";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { formatMoney, currencyAlpha } from "#lib/currency.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { bankHref, pages } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { createCashAccount, ensureCashConnection, newId } from "#lib/client/commands/index.ts";
  import { fitColumns, roomFor } from "#lib/fit-columns.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import ConnectionEditor from "../connections/connection-editor.svelte";
  import AccountDialog from "./account-dialog.svelte";
  import OverviewDialog from "./overview-dialog.svelte";
  import { detailOf, nameOf, ownAmount, placeOf, transactionsHref, type Account, type Shown, type View } from "./account.ts";

  const data = $derived(pages.accounts(db.ledger, { search: hash }));
  const act = new Action();

  let editingId = $state<string | null>(null);
  const editing = $derived(data.accounts.find((a) => a.id === editingId) ?? null);
  let connectionId = $state<string | null>(null);
  const connection = $derived(connectionId ? (pages.connections(db.ledger, { search: hash }).connections.find((c) => c.id === connectionId) ?? null) : null);
  let charting = $state<{ accountId: string | null; view: View } | null>(null);
  const charted = $derived(data.accounts.find((a) => a.id === charting?.accountId) ?? null);
  let adding = $state(false);
  let newAccount = newId();
  let newName = $state("");
  let newCurrency = $state("");

  const chart = (accountId: string | null, view: View) => (charting = { accountId, view });

  function editCharted() {
    editingId = charted?.id ?? null;
    charting = null;
  }

  function editChartedConnection() {
    connectionId = charted?.connectionId ?? null;
    charting = null;
  }

  function show(change: (p: URLSearchParams) => void) {
    const p = hash.copy();
    change(p);
    return goto(hashHref(page.url.pathname, p), { replace: true, reset: false });
  }

  const setCurrency = (code: string) => show((p) => p.set("c", code));

  const setPeriod = (pick: Pick) =>
    show((p) => {
      for (const k of ["p", "from", "to"]) p.delete(k);
      for (const [k, v] of Object.entries(pick)) p.set(k === "range" ? "p" : k, v);
    });

  function startAdding() {
    act.reset();
    newAccount = newId();
    newName = "";
    newCurrency = String(db.ledger.currency);
    adding = true;
  }

  async function addCash(e: SubmitEvent) {
    e.preventDefault();
    let connectionId = data.cashConnectionId;
    if (!connectionId) connectionId = (await act.run((l) => ensureCashConnection(l)))?.id ?? null;
    if (!connectionId) return;
    if (await act.run((l) => createCashAccount(l, { id: newAccount, connectionId, title: newName, currency: newCurrency }))) adding = false;
  }

  const worth = (a: Account) => (a.shown.currency === data.show ? a.shown.net : 0);
  const sumShown = (list: Account[]) => list.reduce((sum, a) => sum + worth(a), 0);

  function unrated(list: Account[], what: Sum = "net") {
    const sums = new Map<number, number>();
    for (const { shown } of list) if (shown.currency !== data.show && shown[what]) sums.set(shown.currency, (sums.get(shown.currency) ?? 0) + shown[what]);
    return [...sums];
  }

  const groups = $derived.by(() => {
    const by = new Map<string, Account[]>();
    for (const a of data.accounts) by.set(a.connectionId, [...(by.get(a.connectionId) ?? []), a]);
    return [...by.values()]
      .map((accounts) => ({
        id: accounts[0].connectionId,
        label: accounts[0].connectionLabel,
        provider: accounts[0].provider,
        accounts,
        transactions: accounts.reduce((sum, a) => sum + a.transactions, 0),
        total: sumShown(accounts),
        rated: accounts.some((a) => a.shown.currency === data.show),
        unrated: unrated(accounts),
      }))
      .sort((a, b) => b.transactions - a.transactions);
  });

  function sumUp(accounts: Account[], currency: number): Shown {
    const known = accounts.map((a) => a.shown).filter((s) => s.currency === currency);
    const sum = (of: (s: Shown) => number) => known.reduce((n, s) => n + of(s), 0);
    return {
      currency,
      transactions: accounts.reduce((n, a) => n + a.shown.transactions, 0),
      income: sum((s) => s.income),
      expense: sum((s) => s.expense),
      net: sum((s) => s.net),
      opening: sum((s) => s.opening),
      own: { opening: 0, net: 0 },
      lastAt: accounts.reduce<string | null>((last, { shown: { lastAt } }) => (lastAt && (!last || lastAt > last) ? lastAt : last), null),
      steps: data.period.steps.map((_, i) => ({
        transactions: accounts.reduce((n, a) => n + a.shown.steps[i].transactions, 0),
        income: sum((s) => s.steps[i].income),
        expense: sum((s) => s.steps[i].expense),
        balance: sum((s) => s.steps[i].balance),
      })),
    };
  }
  const summary = $derived(sumUp(data.accounts, data.show));
  const second = $derived(data.second && sumUp(data.second.accounts, db.ledger.second!));
  const owed = $derived(-sumShown(data.accounts.filter((a) => worth(a) < 0)));
  const holdings = $derived.by(() => {
    const held = data.accounts.filter((a) => worth(a) > 0).sort((a, b) => worth(b) - worth(a));
    const sum = sumShown(held);
    const top = held
      .map((a, i) => ({ id: a.id, name: nameOf(a), share: worth(a) / sum, colour: SERIES[i] as string }))
      .filter((h) => h.share >= 0.01)
      .slice(0, SERIES.length);
    const rest = 1 - top.reduce((n, h) => n + h.share, 0);
    return rest >= 0.005 && held.length ? [...top, { id: "other", name: "Other", share: rest, colour: "var(--viz-neutral)" }] : top;
  });

  const allTime = $derived(data.period.key === "all");
  const cashOnly = $derived(data.accounts.every((a) => a.isCash));

  type Sum = "opening" | "income" | "expense" | "net";
  type Column = "connection" | "account" | "graph" | "count" | "used" | Sum;

  const place = keepPlace("accounts");
  let width = $state(0);
  const COLUMNS: Column[] = ["connection", "account", "graph", "count", "used", "opening", "income", "expense", "net"];
  const written = (what: Sum, round: boolean) =>
    [...data.accounts, null].flatMap((a) => {
      const shown = a?.shown ?? summary, own = a && (what === "opening" || what === "net") ? ownAmount(a, what, round) : null;
      return [formatMoney(shown[what], shown.currency, round), ...(own ? [own] : []), ...(!a && second ? [formatMoney(second[what], second.currency, round)] : [])];
    });
  const room = (k: Column | "name", round: boolean) => {
    if (k === "name") return 195;
    if (k === "connection") return (width < 1290 ? 66 : 56) + roomFor(groups.map((g) => formatMoney(g.total, data.show, round)), width < 1290 ? 134 : 110);
    if (k === "account") return round ? 130 : 160;
    if (k === "graph" || k === "count" || k === "used") return 115;
    return roomFor(written(k, round), allTime || k === "income" || k === "expense" ? 110 : 140);
  };
  const fit = $derived(
    fitColumns<Column>(width, [["connection", "account", "income", "expense", "net"], allTime ? [] : ["opening"], ["count"], ["graph"], ["used"]], 2, room),
  );
  const listed = $derived(fitColumns<"name" | "net">(width, [["name", "net"]], 1, room));
  const whole = $derived(fit.fits ? fit.whole : listed.whole);
  const shown = $derived(COLUMNS.filter((k) => fit.shown.has(k)));

  const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  const CELL_FOCUS = "outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
  const CELL = "relative transition-colors hover:bg-muted";
  const FILL = `cursor-pointer ${CELL_FOCUS}`;
</script>

<svelte:head><title>Accounts · Okane</title></svelte:head>

<PageChrome
  title="Accounts"
  fillControls
  help={{
    title: "Accounts",
    body: [`${fit.fits ? "Press an amount for its graph, a name to edit it. " : ""}Amounts use today’s exchange rate. Transfers between your own accounts count as money in and out.`],
  }}
>
  {#snippet controls()}
    <PeriodPicker phoneButton value={data.period.key} from={data.period.from ?? ""} to={data.period.to ?? ""} label={data.period.label} onpick={setPeriod} />
    <CurrencyPicker value={String(data.show)} pinned={data.currencies} class="w-20 shrink-0" onchange={setCurrency} />
  {/snippet}
  {#snippet actions()}
    <Button size="sm" class="gap-1.5" onclick={startAdding}><PlusIcon class="size-4" /> Cash account</Button>
  {/snippet}
</PageChrome>

<ConnectionEditor conn={connection} onclose={() => (connectionId = null)} />

{#snippet overall()}
  <div class="flex flex-col gap-x-6 gap-y-3 px-4 py-3 lg:flex-row lg:items-center {fit.fits ? '' : 'border-b md:px-6'}">
    <div class="grid shrink-0 gap-0.5">
      <span class="text-muted-foreground text-xs">Total balance{data.period.until ? ` on ${showDay(data.period.until)}` : ""}</span>
      <span class="flex flex-wrap items-baseline gap-x-2.5">
        <Money value={summary.net} currency={data.show} tone="plain" size="lg" {whole} class="leading-7" />
        {#if owed && owed !== -summary.net}<span class="num text-muted-foreground text-xs">{formatMoney(owed, data.show, whole)} owed</span>{/if}
      </span>
      {#if second}<SecondTotal value={second.net} currency={second.currency} {whole} class="text-sm!" />{/if}
    </div>
    {#if holdings.length}
      <div class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-2 lg:border-l lg:pl-6">
        <div class="flex h-2.5 gap-[2px]" aria-hidden="true">
          {#each holdings as h (h.id)}
            <span class="min-w-[3px] first:rounded-l-full last:rounded-r-full" style="flex: {h.share * 100} 1 0; background: {h.colour}"></span>
          {/each}
        </div>
        <ul class="flex flex-wrap gap-x-4 gap-y-1 text-[0.9375rem] max-sm:hidden">
          {#each holdings as h (h.id)}
            <li class="flex max-w-72 min-w-0 items-center gap-2" title={h.name}>
              <i class="size-2.5 shrink-0 rounded-[3px]" style="background: {h.colour}"></i>
              <span class="truncate">{h.name}</span>
              <span class="num text-muted-foreground">{Math.round(h.share * 100)}%</span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet balance(a: Account, at: "opening" | "net")}
  {@const own = ownAmount(a, at, whole)}
  <Money value={a.shown[at]} currency={a.shown.currency} tone="plain" {whole} class="block {at === 'net' ? 'font-semibold' : ''}" />
  {#if own}<span class="num text-muted-foreground block text-xs">{own}</span>{/if}
{/snippet}

{#snippet held(a: Account, at: "opening" | "net")}
  <button type="button" class="text-right {FILL}" onclick={() => chart(a.id, "balance")}>{@render balance(a, at)}</button>
{/snippet}

{#snippet also(what: Sum)}
  {#each unrated(data.accounts, what) as [currency, value] (currency)}<Money {value} {currency} tone={what === "income" || what === "expense" ? "auto" : "plain"} {whole} class="block" />{/each}
{/snippet}

{#snippet total(what: Sum, view: View)}
  <button type="button" class="text-right {FILL}" onclick={() => chart(null, view)}>
    <Money value={summary[what]} currency={data.show} tone={view === "balance" ? "plain" : "auto"} {whole} class="block" />
    {@render also(what)}
    {#if second}<SecondTotal value={second[what]} currency={second.currency} {whole} />{/if}
  </button>
{/snippet}

{#snippet trend(shown: Shown, accountId: string | null)}
  {#if shown.steps.some((s) => s.balance)}
    <button type="button" tabindex="-1" aria-label="Balance graph" class="block w-full {FILL}" onclick={() => chart(accountId, "balance")}>
      <Sparkline points={shown.steps.map((s) => s.balance)} w={120} h={26} area />
    </button>
  {:else}
    <span class="text-muted-foreground">—</span>
  {/if}
{/snippet}

{#snippet moves(shown: Shown, accountId: string | null)}
  {#if shown.transactions}
    <a href={transactionsHref(accountId, data.period)} class="underline-offset-4 hover:underline {CELL_FOCUS}"
      title="Show these transactions">{formatNumber(shown.transactions)}</a>
  {:else}
    0
  {/if}
{/snippet}

{#snippet flow(shown: Shown, accountId: string | null, view: "income" | "expense")}
  <button type="button" class={FILL} onclick={() => chart(accountId, view)}>
    <Money value={shown[view]} currency={shown.currency} {whole} />
  </button>
{/snippet}

{#snippet columns()}
  <colgroup>{#each shown as k (k)}<col style={fit.share(k)} />{/each}</colgroup>
{/snippet}

{#snippet noBank()}
  <EmptyState icon={BankIcon} title="No bank accounts yet">
    {#snippet action()}<Button href={bankHref(db.ledger)}>Import a statement</Button>{/snippet}
  </EmptyState>
{/snippet}

<div bind:clientWidth={width}></div>
{#if fit.fits || !groups.length}
  {#if data.missingRates}<NoRates class="mb-4" />{/if}
  {#if data.accounts.some((a) => a.transactions)}<Panel flush class="mb-4">{@render overall()}</Panel>{/if}
  {#if groups.length}
    <Panel flush class={cashOnly ? "" : "min-h-96 flex-1 low:min-h-0"} bodyClass="relative">
      <div {@attach place} class={cashOnly ? "" : "absolute inset-0 scroll-pt-10 scroll-pb-11 overflow-auto low:static low:overflow-visible"}>
        <div class="flex min-h-full flex-col">
          <table class="table-lines w-full table-fixed text-[0.9375rem]">
            {@render columns()}
            <thead class="bg-card sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)]">
              <tr class="th h-10">
                <th class="pl-4 font-medium">Connection</th>
                <th class="font-medium">Account</th>
                {#if fit.shown.has("graph")}<th class="font-medium">Balance graph</th>{/if}
                {#if fit.shown.has("count")}<th class="text-right font-medium">Transactions</th>{/if}
                {#if fit.shown.has("used")}<th class="text-right font-medium">Last used</th>{/if}
                {#if fit.shown.has("opening")}<th class="text-right font-medium">Opening balance</th>{/if}
                <th class="text-right font-medium">Money in</th>
                <th class="text-right font-medium">Money out</th>
                <th class="pr-4 text-right font-medium">{allTime ? "Balance" : "Closing balance"}</th>
              </tr>
            </thead>
            {#each groups as g (g.id)}
              <tbody class="border-b {cashOnly && data.accounts.length === 1 ? 'last:border-0' : ''}">
                {#each g.accounts as a, i (a.id)}
                  <tr class="h-12 border-b last:border-0">
                    {#if !i}
                      <td rowspan={g.accounts.length} class="{CELL} py-1 pl-4">
                        <button type="button" class="flex w-full min-w-0 items-center gap-2.5 text-left {FILL}" title={g.label} onclick={() => (connectionId = g.id)}>
                          <BankLogo provider={g.provider} class="size-10" />
                          <span class="grid min-w-0">
                            <span class="truncate font-medium">{g.label}</span>
                            {#if g.rated}<span class="num leading-tight">{formatMoney(g.total, data.show, whole)}</span>{/if}
                            {#each g.unrated as [currency, net] (currency)}<span class="num leading-tight">{formatMoney(net, currency, whole)}</span>{/each}
                            {#if g.accounts.length > 1}<span class="text-muted-foreground text-xs">{count(g.accounts.length, "account")}</span>{/if}
                          </span>
                        </button>
                      </td>
                    {/if}
                    <td class="{CELL} py-1 pl-3 shadow-[inset_1px_0_0_var(--border)]">
                      <button type="button" class="grid w-full min-w-0 text-left {FILL}" title={nameOf(a)} onclick={() => (editingId = a.id)}>
                        <span class="truncate font-medium">{nameOf(a)}</span>
                        <span class="text-muted-foreground truncate text-xs">{detailOf(a)}</span>
                      </button>
                    </td>
                    {#if fit.shown.has("graph")}<td class={a.shown.steps.some((s) => s.balance) ? CELL : ""}>{@render trend(a.shown, a.id)}</td>{/if}
                    {#if fit.shown.has("count")}<td class="num text-right {a.shown.transactions ? CELL : 'text-muted-foreground'}">{@render moves(a.shown, a.id)}</td>{/if}
                    {#if fit.shown.has("used")}<td class="num text-muted-foreground text-right">{a.shown.lastAt ? showDay(a.shown.lastAt) : "—"}</td>{/if}
                    {#if fit.shown.has("opening")}<td class="{CELL} text-right whitespace-nowrap">{@render held(a, "opening")}</td>{/if}
                    <td class="{CELL} text-right whitespace-nowrap">{@render flow(a.shown, a.id, "income")}</td>
                    <td class="{CELL} text-right whitespace-nowrap">{@render flow(a.shown, a.id, "expense")}</td>
                    <td class="{CELL} pr-4 text-right whitespace-nowrap">{@render held(a, "net")}</td>
                  </tr>
                {/each}
              </tbody>
            {/each}
          </table>
          {#if !cashOnly}
            <table class="table-lines -mt-px w-full flex-1 table-fixed" aria-hidden="true">
              {@render columns()}
              <tbody><tr>{#each shown as k (k)}<td></td>{/each}</tr></tbody>
            </table>
          {/if}
          {#if data.accounts.length > 1}
            <table class="table-lines bg-card sticky bottom-0 z-10 w-full table-fixed text-[0.9375rem]" aria-label="Total">
              {@render columns()}
              <tfoot class="shadow-[inset_0_1px_0_var(--border)]">
                <tr class="bg-muted/50 h-11 font-semibold">
                  <th scope="row" class="pl-4 text-left font-semibold">Total</th>
                  <td class="text-muted-foreground font-normal">{count(data.accounts.length, "account")}</td>
                  {#if fit.shown.has("graph")}<td class={summary.steps.some((s) => s.balance) ? CELL : ""}>{@render trend(summary, null)}</td>{/if}
                  {#if fit.shown.has("count")}<td class="num text-right {summary.transactions ? CELL : ''}">{@render moves(summary, null)}</td>{/if}
                  {#if fit.shown.has("used")}<td class="num text-muted-foreground text-right font-normal">{summary.lastAt ? showDay(summary.lastAt) : "—"}</td>{/if}
                  {#if fit.shown.has("opening")}<td class="{CELL} py-1 text-right whitespace-nowrap">{@render total("opening", "balance")}</td>{/if}
                  <td class="{CELL} py-1 text-right whitespace-nowrap">{@render total("income", "income")}</td>
                  <td class="{CELL} py-1 text-right whitespace-nowrap">{@render total("expense", "expense")}</td>
                  <td class="{CELL} py-1 pr-4 text-right whitespace-nowrap">{@render total("net", "balance")}</td>
                </tr>
              </tfoot>
            </table>
          {/if}
        </div>
      </div>
    </Panel>
  {/if}
  {#if cashOnly}<Panel class="flex-1 {groups.length ? 'mt-4' : ''}" bodyClass="flex">{@render noBank()}</Panel>{/if}
{:else}
  <div class="bg-card -m-4 flex flex-1 flex-col md:-m-6">
    {#if data.missingRates}<NoRates class="border-b px-4 py-2.5 md:px-6" />{/if}
    {#if data.accounts.some((a) => a.transactions)}{@render overall()}{/if}
    <ul class="-mb-px">
      {#each groups.flatMap((g) => g.accounts) as a (a.id)}
        <li>
          <button type="button" class="active:bg-muted/50 {FOCUS} flex w-full cursor-pointer items-center gap-3 border-b px-4 py-2 text-left text-[0.9375rem] md:px-6" onclick={() => chart(a.id, "balance")}>
            <BankLogo provider={a.provider} class="size-10" />
            <span class="grid min-w-0 flex-1">
              <span class="truncate leading-5 font-medium">{nameOf(a)}</span>
              <span class="text-muted-foreground truncate text-xs">{nameOf(a) === a.connectionLabel ? currencyAlpha(a.currency) : a.connectionLabel}</span>
            </span>
            <span class="shrink-0 text-right leading-5 whitespace-nowrap">{@render balance(a, "net")}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if cashOnly}{@render noBank()}{/if}
    {#if data.accounts.length > 1}
      <div class="bg-card sticky bottom-0 mt-auto pb-[env(safe-area-inset-bottom)] text-[0.9375rem] font-semibold">
        <button type="button" class="bg-muted/50 active:bg-muted {FOCUS} flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 border-t px-4 py-1 text-left md:px-6" onclick={() => chart(null, "balance")}>
          <span class="min-w-0 truncate">Total <span class="text-muted-foreground num ml-2 font-normal">{count(data.accounts.length, "account")}</span></span>
          <span class="text-right whitespace-nowrap"><Money value={summary.net} currency={data.show} tone="plain" {whole} class="block" />{@render also("net")}{#if second}<SecondTotal value={second.net} currency={second.currency} {whole} />{/if}</span>
        </button>
      </div>
    {/if}
  </div>
{/if}

{#if editing}
  <AccountDialog account={editing} onclose={() => (editingId = null)} />
{/if}

{#snippet chartedLogo()}<BankLogo provider={charted!.provider} class="size-10" />{/snippet}
{#snippet chartedEdit()}
  <Button variant="ghost" onclick={editCharted}><PencilIcon class="max-sm:hidden" /> Edit account</Button>
  <Button variant="ghost" onclick={editChartedConnection}><PlugIcon class="max-sm:hidden" /> Edit connection</Button>
{/snippet}

{#if charting && (charted || !charting.accountId)}
  <OverviewDialog
    title={charted ? nameOf(charted) : "All accounts"}
    about={charted ? `${placeOf(charted)} · ${currencyAlpha(charted.currency)}` : count(data.accounts.length, "account")}
    accountId={charting.accountId}
    shown={charted?.shown ?? summary}
    own={charted && { opening: ownAmount(charted, "opening"), net: ownAmount(charted) }}
    period={data.period} {allTime}
    show={data.show}
    currencies={data.currencies}
    bind:view={charting.view}
    logo={charted ? chartedLogo : undefined}
    edit={charted ? chartedEdit : undefined}
    onperiod={setPeriod}
    oncurrency={setCurrency}
    onclose={() => (charting = null)}
  />
{/if}

<Popup bind:open={adding} title="New cash account" error={act.error} busy={act.pending} onsubmit={addCash}>
  <Field label="Name" for="n-title">
    <Input id="n-title" bind:value={newName} placeholder="Wallet" autocomplete="off" oninput={() => act.reset()} />
  </Field>
  <Field label="Currency" for="n-currency">
    <CurrencyPicker id="n-currency" bind:value={newCurrency} pinned={data.currencies} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (adding = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Add</Button>
  {/snippet}
</Popup>
