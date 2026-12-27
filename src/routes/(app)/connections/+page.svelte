<script lang="ts">
  import { untrack } from "svelte";
  import { count } from "#lib/count.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import Field from "#lib/components/app/field.svelte";
  import NoRates from "#lib/components/app/no-rates.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import BankIcon from "@lucide/svelte/icons/landmark";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import { gotoHash, hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { keepPlace } from "#lib/client/place.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import { isMirror } from "#lib/engine/mirrors.ts";
  import { SEPARATE } from "#lib/engine/pages.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { commitPlan } from "#lib/client/plan.ts";
  import { createConnection, ensureCashConnection, newConnectionName, newId } from "#lib/client/commands/index.ts";
  import { banksFor, pendingMirrorChanges, statementFormat, type Plan } from "#lib/bank/index.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import ConnectionEditor, { plain, type Connection } from "./connection-editor.svelte";
  import { fileDrop } from "./file-drop.svelte.ts";
  import FiguresTable, { fitFigures } from "./figures-table.svelte";
  import MirrorsDialog from "./mirrors-dialog.svelte";

  const phone = new IsMobile(640);
  const place = keepPlace("connections");
  const SHOWN = "okane:connections-shown";
  let shown = $state(localStorage.getItem(SHOWN) ?? "");
  const data = $derived(pages.connections(db.ledger, { search: new URLSearchParams({ c: shown }) }));
  const waiting = $derived(pendingMirrorChanges(db.store));
  const act = new Action();
  let editor = $state<ReturnType<typeof ConnectionEditor>>();

  function show(currency: string) {
    shown = currency === String(db.ledger.currency) ? "" : currency;
    if (shown) localStorage.setItem(SHOWN, shown);
    else localStorage.removeItem(SHOWN);
  }

  const filesFor = (c: Connection) => (statementFormat(c.provider) ? (files: File[]) => void editor?.importFiles(c, files) : undefined);

  let editingId = $state<string | null>(null);
  const editing = $derived(data.connections.find((c) => c.id === editingId) ?? null);
  let adding = $state(false);
  const banks = $derived(banksFor(db.ledger.country));
  let provider = $state("");
  let label = $state("");
  let newConnection = newId();

  const connected = $derived(data.connections.some((c) => c.deletable));
  const empty = $derived(!data.connections.some((c) => c.deletable && c.transactions));
  let width = $state(0);
  const narrow = $derived(width > 0 && fitFigures(width, data.connections, data.total).narrow);

  let ensured = false;
  $effect(() => {
    if (ensured || data.connections.some((c) => !c.deletable)) return;
    ensured = true;
    db.run((l) => ensureCashConnection(l)).catch(() => undefined);
  });

  const perform = async (fn: () => Promise<unknown>) => (await act.task(() => plain(fn).then(() => true))) === true;

  async function create(e: SubmitEvent) {
    e.preventDefault();
    const added = await act.task(() => plain(() => db.run((l) => createConnection(l, { id: newConnection, provider, label }))));
    if (!added) return;
    adding = false;
    editingId = added.id ?? null;
  }

  function startAdding() {
    act.reset();
    newConnection = newId();
    label = "";
    provider = db.ledger.country ? banks[0].id : "";
    adding = true;
  }

  $effect(() => {
    if (!hash.has("new")) return;
    untrack(startAdding);
    void gotoHash({}, { replace: true, reset: false });
  });

  let rebuilding = $state(false);

  function openMirrors() {
    act.reset();
    rebuilding = true;
  }

  async function confirmMirrors(plan: Plan) {
    if (await perform(() => commitPlan()(plan))) rebuilding = false;
  }

  const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  const WHOLE_ROW = "outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
</script>

<svelte:head><title>Connections · Okane</title></svelte:head>

{#snippet mirrors()}
  {#if waiting !== 0 || db.ledger.accounts.some((a) => isMirror(a.body.externalId))}
    <Button size="sm" variant="outline" class="gap-1.5" title={waiting ? `${count(waiting, "change")} to approve` : undefined} disabled={act.pending} onclick={openMirrors}>
      <LayersIcon class="size-4" />Update jars and bonds
      {#if waiting}<span class="bg-primary text-primary-foreground num -mr-1 rounded-full px-1.5 text-xs leading-5">{formatNumber(waiting)}</span>{/if}
    </Button>
  {/if}
{/snippet}

<PageChrome
  title="Connections"
  fillControls={connected}
  help={phone.current ? undefined : { title: "Connections", body: ["Press a bank to import a statement, or drop the file on its row. Amounts use today’s exchange rate."] }}
>
  {#snippet controls()}
    <CurrencyPicker value={data.show == null ? SEPARATE : String(data.show)} extra={[{ value: SEPARATE, label: "Separate" }]} pinned={data.currencies}
      class="w-auto min-w-20 shrink-0" onchange={show} />
    {#if phone.current}{@render mirrors()}{/if}
  {/snippet}
  {#snippet actions()}
    {#if !phone.current}{@render mirrors()}{/if}
    {#if connected}<Button size="sm" class="gap-1.5" onclick={startAdding}><PlusIcon class="size-4" />Connection</Button>{/if}
  {/snippet}
</PageChrome>

<ConnectionEditor bind:this={editor} conn={editing} onclose={() => (editingId = null)} />

{#snippet connection(c: Connection, narrow: boolean)}
  <button type="button" class="flex w-full min-w-0 cursor-pointer items-center text-left {narrow ? `gap-3 ${WHOLE_ROW}` : `gap-2.5 ${FOCUS}`}" title={c.label} onclick={narrow ? () => (editingId = c.id) : undefined}>
    <BankLogo provider={c.provider} class="size-10" />
    <span class="grid min-w-0">
      <span class="truncate font-medium {narrow ? 'leading-5' : ''}">{c.label}</span>
      {#if fileDrop.over === c.id}
        <span class="truncate text-xs font-medium">Drop to import</span>
      {:else if narrow}
        <span class="text-muted-foreground num truncate text-xs">{formatNumber(c.transactions)}{c.transactions === 1 ? " transaction" : " transactions"}</span>
      {:else if c.accounts.length}
        <span class="text-muted-foreground truncate text-xs">{count(c.accounts.length, "account")}</span>
      {/if}
    </span>
  </button>
{/snippet}

{#snippet add()}<Button onclick={startAdding}><PlusIcon /> Connection</Button>{/snippet}

{#snippet figures()}
  <FiguresTable title="Connection" rows={data.connections} total={data.total} name={connection} onpress={(c) => (editingId = c.id)} {filesFor} fill={!empty} {width} {place}
    href={(c) => (c ? hashHref("/transactions", { connection: c.id }) : hashHref("/transactions", { p: "all" }))} class="bg-card" />
{/snippet}

{#snippet nothing()}
  <EmptyState icon={BankIcon} title={connected ? "No transactions yet" : "No banks yet"} action={connected ? undefined : add}
    body={connected ? "Press the bank above to import a statement." : undefined} />
{/snippet}

<div bind:clientWidth={width}></div>
{#if narrow}
  <div class="bg-card -m-4 flex flex-1 flex-col md:-m-6">
    {#if data.missingRates}<NoRates class="border-b px-4 py-2.5 md:px-6" />{/if}
    {@render figures()}
    {#if empty}{@render nothing()}{/if}
  </div>
{:else}
  {#if data.missingRates}<NoRates class="mb-4" />{/if}
  <Panel flush class={empty ? "" : "flex-1"} bodyClass="flex flex-col">{@render figures()}</Panel>
  {#if empty}<Panel class="mt-4 flex-1" bodyClass="flex">{@render nothing()}</Panel>{/if}
{/if}

<Popup bind:open={adding} title="New connection" error={act.error} busy={act.pending} onsubmit={create}>
  <Field label="Bank" for="n-provider">
    <AppSelect id="n-provider" bind:value={provider} options={banks.map((p) => ({ value: p.id, label: p.label, bank: p.id }))} />
  </Field>
  <Field label="Name" for="n-label">
    <Input id="n-label" bind:value={label} placeholder={provider && newConnectionName(db.ledger, provider)} autocomplete="off" oninput={() => act.reset()} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (adding = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Add</Button>
  {/snippet}
</Popup>

{#if rebuilding}
  <MirrorsDialog busy={act.pending} failed={act.error} onconfirm={confirmMirrors} onclose={() => (rebuilding = false)} />
{/if}
