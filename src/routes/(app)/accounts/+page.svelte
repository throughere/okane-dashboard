<script lang="ts">
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Sparkline from "#lib/components/app/sparkline.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import PeriodPicker, { type Pick } from "#lib/components/app/period-picker.svelte";
  import { SERIES } from "#lib/components/charts/chart-utils.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import BankIcon from "@lucide/svelte/icons/landmark";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import PlugIcon from "@lucide/svelte/icons/plug";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { DISPLAY_CURRENCIES, formatMoney, currencyAlpha } from "#lib/currency.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { createCashAccount, ensureCashConnection } from "#lib/client/commands/index.ts";
  import ConnectionEditor from "../connections/connection-editor.svelte";
  import AccountDialog from "./account-dialog.svelte";
  import OverviewDialog from "./overview-dialog.svelte";
  import { counted, kindOf, nameOf, ownAmount, placeOf, transactionsHref, type Account, type Shown, type View } from "./account.ts";

  const data = $derived(pages.accounts(db.ledger, { search: hash }));
  const act = new Action();

  let editingId = $state<string | null>(null);
  const editing = $derived(data.accounts.find((a) => a.id === editingId) ?? null);
  let connectionId = $state<string | null>(null);
  const connection = $derived(connectionId ? (pages.connections(db.ledger, { search: hash }).connections.find((c) => c.id === connectionId) ?? null) : null);
  let charting = $state<{ accountId: string | null; view: View } | null>(null);
  const charted = $derived(data.accounts.find((a) => a.id === charting?.accountId) ?? null);
  let adding = $state(false);
  let newCurrency = $state("980");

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
    return goto(hashHref(page.url.pathname, p), { reset: false });
  }

  const setCurrency = (code: string) => show((p) => p.set("c", code));

  const setPeriod = (pick: Pick) =>
    show((p) => {
      for (const k of ["p", "from", "to"]) p.delete(k);
      for (const [k, v] of Object.entries(pick)) p.set(k === "range" ? "p" : k, v);
    });

  async function addCash(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    let connectionId = data.cashConnectionId;
    if (!connectionId) connectionId = (await act.run((l) => ensureCashConnection(l)))?.id ?? null;
    if (!connectionId) return;
    if (await act.run((l) => createCashAccount(l, { ...f, connectionId }))) adding = false;
  }

  const worth = (a: Account) => (a.shown.currency === data.show ? a.shown.net : 0);
  const sumShown = (list: Account[]) => list.reduce((sum, a) => sum + worth(a), 0);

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
      }))
      .sort((a, b) => b.transactions - a.transactions);
  });

  const summary = $derived.by<Shown>(() => {
    const known = data.accounts.map((a) => a.shown).filter((s) => s.currency === data.show);
    const sum = (of: (s: Shown) => number) => known.reduce((n, s) => n + of(s), 0);
    return {
      currency: data.show,
      transactions: data.accounts.reduce((n, a) => n + a.shown.transactions, 0),
      income: sum((s) => s.income),
      expense: sum((s) => s.expense),
      net: sum((s) => s.net),
      opening: sum((s) => s.opening),
      own: { opening: 0, net: 0 },
      lastAt: data.accounts.reduce<string | null>((last, { shown: { lastAt } }) => (lastAt && (!last || lastAt > last) ? lastAt : last), null),
      steps: data.period.steps.map((_, i) => ({
        transactions: data.accounts.reduce((n, a) => n + a.shown.steps[i].transactions, 0),
        income: sum((s) => s.steps[i].income),
        expense: sum((s) => s.steps[i].expense),
        balance: sum((s) => s.steps[i].balance),
      })),
    };
  });
  const owed = $derived(sumShown(data.accounts.filter((a) => worth(a) < 0)));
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

  const longest = $derived(
    Math.max(...[...data.accounts.map((a) => a.shown), summary].flatMap((m) =>
      [m.opening, m.income, m.expense, m.net].map((v) => formatMoney(v, m.currency).length),
    )),
  );
  const long = $derived(longest > 16);
  const roomy = $derived(longest > 14);
  const moneyColumn = $derived(roomy ? "w-43" : "w-37 min-[1600px]:w-[11.2%]");
  const graphCell = $derived(roomy ? "hidden min-[1800px]:table-cell" : "hidden min-[1600px]:table-cell");
  const countCell = $derived(roomy ? "hidden min-[1600px]:table-cell" : "hidden min-[1400px]:table-cell");
  const USED = "hidden min-[1600px]:table-cell";

  const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  const CELL_FOCUS = "outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
  const CELL = "relative transition-colors hover:bg-muted";
  const FILL = `cursor-pointer ${CELL_FOCUS}`;
</script>

<svelte:head><title>Accounts · Okane</title></svelte:head>

<PageChrome
  title="Accounts"
  help={{
    title: "Accounts",
    body: [
      "Every card, jar, deposit and cash wallet you have, with its balance.",
      "Press an amount for graphs, a number of transactions to see them, or a name to edit.",
      "Money moved between your own accounts counts as both in and out.",
    ],
  }}
>
  {#snippet controls()}
    <PeriodPicker phoneButton value={data.period.key} from={data.period.from ?? ""} to={data.period.to ?? ""} label={data.period.label} onpick={setPeriod} />
    <CurrencyPicker value={String(data.show)} pinned={data.currencies} class="w-28 shrink-0" onchange={setCurrency} />
  {/snippet}
  {#snippet actions()}
    <Button size="sm" class="gap-1.5" onclick={() => (adding = true)}><PlusIcon class="size-4" /> Cash account</Button>
  {/snippet}
</PageChrome>

{#if act.error && !adding}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{/if}

<ConnectionEditor conn={connection} onclose={() => (connectionId = null)} />

{#if data.missingRates}
  <p class="text-muted-foreground mb-4 text-sm" role="status">Some accounts are in their own currency and left out of the total: no exchange rate yet. <a href="/rates" class="underline underline-offset-2">Update rates</a></p>
{/if}

{#if data.accounts.some((a) => a.transactions)}
  <Panel class="mb-4" bodyClass="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
    <div class="grid gap-1 md:border-r md:pr-8">
      <span class="text-muted-foreground text-xs">Total balance{data.period.until ? ` on ${showDay(data.period.until)}` : ""}</span>
      <Money value={summary.net} currency={data.show} tone="plain" size="lg" class="leading-none" />
      <span class="text-muted-foreground text-xs">
        {counted(data.accounts.length, "account")}{owed ? ` · ${formatMoney(-owed, data.show)} owed` : ""}
      </span>
    </div>
    {#if holdings.length}
      <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
        <div class="flex h-3 gap-[2px]" aria-hidden="true">
          {#each holdings as h (h.id)}
            <span class="min-w-[3px] first:rounded-l-full last:rounded-r-full" style="flex: {h.share * 100} 1 0; background: {h.colour}"></span>
          {/each}
        </div>
        <ul class="flex flex-wrap gap-x-6 gap-y-1 text-[0.9375rem]">
          {#each holdings as h (h.id)}
            <li class="flex max-w-full min-w-0 items-center gap-2">
              <i class="size-2.5 shrink-0 rounded-[3px]" style="background: {h.colour}"></i>
              <span class="truncate">{h.name}</span>
              <span class="num text-muted-foreground">{Math.round(h.share * 100)}%</span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </Panel>
{/if}

{#snippet balance(a: Account, at: "opening" | "net")}
  {@const own = ownAmount(a, at)}
  <Money value={a.shown[at]} currency={a.shown.currency} tone="plain" whole={long} class="block {at === 'net' && a.shown.net ? 'font-semibold' : ''}" />
  {#if own}<span class="num text-muted-foreground block text-xs">{own}</span>{/if}
{/snippet}

{#snippet held(a: Account, at: "opening" | "net")}
  <button type="button" class="text-right {FILL}" title="Show the balance over time" onclick={() => chart(a.id, "balance")}>{@render balance(a, at)}</button>
{/snippet}

{#snippet heldTotal(value: number)}
  <button type="button" class={FILL} title="Show the balance over time" onclick={() => chart(null, "balance")}>
    <Money {value} currency={data.show} tone="plain" whole={long} />
  </button>
{/snippet}

{#snippet trend(shown: Shown, accountId: string | null)}
  {#if shown.steps.some((s) => s.balance)}
    <button type="button" tabindex="-1" class="block w-full {FILL}" title="Show the balance over time" onclick={() => chart(accountId, "balance")}>
      <Sparkline points={shown.steps.map((s) => s.balance)} w={120} h={26} area />
    </button>
  {:else}
    <span class="text-muted-foreground">—</span>
  {/if}
{/snippet}

{#snippet count(shown: Shown, accountId: string | null)}
  {#if shown.transactions}
    <a href={transactionsHref(accountId, data.period)} class="underline-offset-4 hover:underline {CELL_FOCUS}"
      title="Show these transactions">{shown.transactions.toLocaleString("en-GB")}</a>
  {:else}
    0
  {/if}
{/snippet}

{#snippet flow(shown: Shown, accountId: string | null, view: "income" | "expense")}
  <button type="button" class={FILL} title="Show {view === 'income' ? 'money in' : 'money out'} over time" onclick={() => chart(accountId, view)}>
    <Money value={shown[view]} currency={shown.currency} whole={long} />
  </button>
{/snippet}

{#if groups.length}
  <Panel flush class="overflow-hidden">
    <ul class={roomy ? "min-[1400px]:hidden" : "xl:hidden"}>
      {#each groups.flatMap((g) => g.accounts) as a (a.id)}
        <li class="border-b last:border-0">
          <button type="button" class="hover:bg-muted/50 {FOCUS} flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors"
            onclick={() => chart(a.id, "balance")}>
            <BankLogo provider={a.provider} />
            <span class="grid min-w-0 flex-1">
              <span class="truncate text-sm font-medium">{nameOf(a)}</span>
              <span class="text-muted-foreground truncate text-xs">{placeOf(a)}</span>
            </span>
            <span class="shrink-0 text-right whitespace-nowrap">{@render balance(a, "net")}</span>
          </button>
        </li>
      {/each}
      {#if data.accounts.length > 1}
        <li>
          <button type="button" class="bg-muted/50 hover:bg-muted {FOCUS} flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors"
            onclick={() => chart(null, "balance")}>
            <span class="grid">
              <span class="text-sm font-semibold">Total</span>
              <span class="text-muted-foreground text-xs">{counted(data.accounts.length, "account")}</span>
            </span>
            <Money value={summary.net} currency={data.show} tone="plain" whole={long} class="font-semibold whitespace-nowrap" />
          </button>
        </li>
      {/if}
    </ul>
    <table class="table-lines w-full table-fixed text-[0.9375rem] {roomy ? 'hidden min-[1400px]:table' : 'hidden xl:table'}">
      <colgroup>
        <col class="w-52 min-[1600px]:w-[15.7%]" />
        <col />
        <col class="{roomy ? 'hidden min-[1800px]:table-column' : 'hidden min-[1600px]:table-column'} w-[9.4%]" />
        <col class="{roomy ? 'hidden min-[1600px]:table-column' : 'hidden min-[1400px]:table-column'} w-28 min-[1600px]:w-[8.65%]" />
        <col class="hidden w-[8.6%] min-[1600px]:table-column" />
        <col class={moneyColumn} />
        <col class={moneyColumn} />
        <col class={moneyColumn} />
        <col class={moneyColumn} />
      </colgroup>
      <thead>
        <tr class="th h-10 border-b">
          <th class="pl-4 font-medium">Connection</th>
          <th class="font-medium">Account</th>
          <th class="{graphCell} font-medium">Balance graph</th>
          <th class="{countCell} text-right font-medium">Transactions</th>
          <th class="{USED} text-right font-medium">Last used</th>
          <th class="text-right font-medium">Opening balance</th>
          <th class="text-right font-medium">Money in</th>
          <th class="text-right font-medium">Money out</th>
          <th class="pr-4 text-right font-medium">Closing balance</th>
        </tr>
      </thead>
      {#each groups as g (g.id)}
        <tbody class="border-b last:border-0">
          {#each g.accounts as a, i (a.id)}
            <tr class="h-12 border-b last:border-0">
              {#if !i}
                <td rowspan={g.accounts.length} class="{CELL} py-1 pl-4">
                  <button type="button" class="flex w-full min-w-0 items-center gap-2.5 text-left {FILL}" title="Edit this connection" onclick={() => (connectionId = g.id)}>
                    <BankLogo provider={g.provider} class="size-10" />
                    <span class="grid min-w-0">
                      <span class="truncate font-medium">{g.label}</span>
                      <span class="num truncate leading-tight">{formatMoney(g.total, data.show, long)}</span>
                      {#if g.accounts.length > 1}<span class="text-muted-foreground text-xs">{counted(g.accounts.length, "account")}</span>{/if}
                    </span>
                  </button>
                </td>
              {/if}
              <td class="{CELL} py-1 pl-3 shadow-[inset_1px_0_0_var(--border)]">
                <button type="button" class="grid w-full min-w-0 text-left {FILL}" title="Edit {nameOf(a)}" onclick={() => (editingId = a.id)}>
                  <span class="truncate font-medium">{nameOf(a)}</span>
                  <span class="text-muted-foreground truncate text-xs">{kindOf(a)} · {currencyAlpha(a.currency)}</span>
                </button>
              </td>
              <td class="{a.shown.steps.some((s) => s.balance) ? CELL : ''} {graphCell}">{@render trend(a.shown, a.id)}</td>
              <td class="num {countCell} text-right {a.shown.transactions ? CELL : 'text-muted-foreground'}">{@render count(a.shown, a.id)}</td>
              <td class="num text-muted-foreground {USED} text-right whitespace-nowrap">{a.shown.lastAt ? showDay(a.shown.lastAt) : "—"}</td>
              <td class="{CELL} text-right whitespace-nowrap">{@render held(a, "opening")}</td>
              <td class="{CELL} text-right whitespace-nowrap">{@render flow(a.shown, a.id, "income")}</td>
              <td class="{CELL} text-right whitespace-nowrap">{@render flow(a.shown, a.id, "expense")}</td>
              <td class="{CELL} pr-4 text-right whitespace-nowrap">{@render held(a, "net")}</td>
            </tr>
          {/each}
        </tbody>
      {/each}
      {#if data.accounts.length > 1}
        <tfoot>
          <tr class="bg-muted/50 h-11 font-semibold">
            <td class="pl-4">Total</td>
            <td class="text-muted-foreground font-normal">{counted(data.accounts.length, "account")}</td>
            <td class="{summary.steps.some((s) => s.balance) ? CELL : ''} {graphCell}">{@render trend(summary, null)}</td>
            <td class="num {countCell} text-right {summary.transactions ? CELL : ''}">{@render count(summary, null)}</td>
            <td class="num text-muted-foreground {USED} text-right font-normal whitespace-nowrap">{summary.lastAt ? showDay(summary.lastAt) : "—"}</td>
            <td class="{CELL} text-right whitespace-nowrap">{@render heldTotal(summary.opening)}</td>
            <td class="{CELL} text-right whitespace-nowrap">{@render flow(summary, null, "income")}</td>
            <td class="{CELL} text-right whitespace-nowrap">{@render flow(summary, null, "expense")}</td>
            <td class="{CELL} pr-4 text-right whitespace-nowrap">{@render heldTotal(summary.net)}</td>
          </tr>
        </tfoot>
      {/if}
    </table>
  </Panel>
{/if}

{#if data.accounts.every((a) => a.isCash)}
  <Panel class={groups.length ? "mt-4" : ""}>
    <EmptyState icon={BankIcon} title="No bank accounts yet" body="They show up after you import a bank statement.">
      {#snippet action()}<Button href="/connections">Go to Connections</Button>{/snippet}
    </EmptyState>
  </Panel>
{/if}

{#if editing}
  <AccountDialog account={editing} onclose={() => (editingId = null)} />
{/if}

{#snippet chartedLogo()}<BankLogo provider={charted!.provider} />{/snippet}
{#snippet chartedEdit()}
  <Button variant="outline" class="gap-1.5 max-sm:flex-1" onclick={editCharted}><PencilIcon class="size-4" /> Edit account</Button>
  <Button variant="outline" class="gap-1.5 max-sm:flex-1" onclick={editChartedConnection}><PlugIcon class="size-4" /> Edit connection</Button>
{/snippet}

{#if charting && (charted || !charting.accountId)}
  <OverviewDialog
    title={charted ? nameOf(charted) : "All accounts"}
    about={charted ? `${placeOf(charted)} · ${currencyAlpha(charted.currency)}` : counted(data.accounts.length, "account")}
    accountId={charting.accountId}
    shown={charted?.shown ?? summary}
    own={charted && { opening: ownAmount(charted, "opening"), net: ownAmount(charted) }}
    period={data.period}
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

<Dialog.Root open={adding} onOpenChange={(o) => (adding = o)}>
  <Dialog.Content class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
    <Dialog.Header class="border-b px-6 py-5">
      <Dialog.Title>New cash account</Dialog.Title>
      <Dialog.Description>You enter its transactions by hand.</Dialog.Description>
    </Dialog.Header>
    <form onsubmit={addCash} class="flex min-h-0 flex-col">
      <div class="grid content-start gap-5 overflow-y-auto px-6 py-6">
        {#if act.error}<p class="text-destructive text-sm" role="alert">{act.error}</p>{/if}
        <div class="grid gap-2">
          <Label for="n-title">Name</Label>
          <Input id="n-title" name="title" placeholder="Wallet" required />
        </div>
        <div class="grid gap-2">
          <Label for="n-currency">Currency</Label>
          <CurrencyPicker id="n-currency" name="currency" bind:value={newCurrency} pinned={DISPLAY_CURRENCIES} />
        </div>
      </div>
      <footer class="flex justify-end gap-2 border-t px-6 pt-4 pb-4">
        <Button type="button" variant="outline" onclick={() => (adding = false)}>Cancel</Button>
        <Button type="submit" disabled={act.pending}>Create</Button>
      </footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
