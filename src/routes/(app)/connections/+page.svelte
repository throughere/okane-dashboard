<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import BankIcon from "@lucide/svelte/icons/landmark";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import { SEPARATE } from "#lib/engine/pages.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { commitPlan } from "#lib/client/plan.ts";
  import { createConnection, ensureCashConnection } from "#lib/client/commands/index.ts";
  import { pendingMirrorChanges, statementFormat, type Plan } from "#lib/bank/index.ts";
  import ConnectionEditor, { methodOf, plain, type Connection } from "./connection-editor.svelte";
  import { fileDrop } from "./file-drop.svelte.ts";
  import FiguresTable, { counted } from "./figures-table.svelte";
  import MirrorsDialog from "./mirrors-dialog.svelte";

  const SHOWN = "okane:connections-currency";
  let shown = $state(localStorage.getItem(SHOWN) ?? "");
  const data = $derived(pages.connections(db.ledger, { search: new URLSearchParams({ c: shown }) }));
  const waiting = $derived(pendingMirrorChanges(db.store));
  const act = new Action();
  let editor = $state<ReturnType<typeof ConnectionEditor>>();

  function show(currency: string) {
    shown = currency;
    localStorage.setItem(SHOWN, currency);
  }

  const filesFor = (c: Connection) => (statementFormat(c.provider) ? (files: File[]) => void editor?.importFiles(c, files) : undefined);

  let editingId = $state<string | null>(null);
  const editing = $derived(data.connections.find((c) => c.id === editingId) ?? null);
  let adding = $state(false);
  let newProvider = $state("");
  $effect(() => {
    if (adding && !newProvider) newProvider = data.providers[0]?.id ?? "";
  });

  let ensured = false;
  $effect(() => {
    if (ensured || data.connections.some((c) => !c.deletable)) return;
    ensured = true;
    db.run((l) => ensureCashConnection(l)).catch(() => undefined);
  });

  const perform = async (fn: () => Promise<unknown>) => (await act.task(() => plain(fn).then(() => true))) === true;

  async function create(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await perform(() => db.run((l) => createConnection(l, { provider: f.get("provider"), label: f.get("label") })))) adding = false;
  }

  function startAdding() {
    act.reset();
    adding = true;
  }

  let rebuilding = $state(false);

  function openMirrors() {
    act.reset();
    rebuilding = true;
  }

  async function confirmMirrors(plan: Plan) {
    if (await perform(() => commitPlan()(plan))) rebuilding = false;
  }

  const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
</script>

<svelte:head><title>Connections · Okane</title></svelte:head>

<PageChrome
  title="Connections"
  help={{
    title: "Connections",
    body: [
      "The banks you import statements from, and cash you enter by hand. Press one to import, undo the last import, rename or delete it, or drop files on its row.",
      "You see every change before anything is saved. Transactions already there are skipped.",
      "Revolut savings are a separate file: export it from the day you opened them.",
      "Jars, deposits, bonds and investments have no statement, so they are worked out from your transfers. The number on “Update jars and bonds” is how many changes wait for you.",
      "Money in and out include transfers between your own accounts.",
    ],
  }}
>
  {#snippet controls()}
    <CurrencyPicker value={data.show == null ? SEPARATE : String(data.show)} extra={[{ value: SEPARATE, label: "Separate" }]} pinned={data.currencies}
      class="w-28 shrink-0" onchange={show} />
  {/snippet}
  {#snippet actions()}
    <Button size="sm" variant="outline" class="gap-1.5" title={waiting ? `${counted(waiting, "change")} to approve` : undefined} disabled={act.pending} onclick={openMirrors}>
      <LayersIcon class="size-4" /><span class="max-sm:sr-only">Update jars and bonds</span>
      {#if waiting}<span class="bg-primary text-primary-foreground num -mr-1 rounded-full px-1.5 text-xs leading-5">{waiting.toLocaleString("en-GB")}</span>{/if}
    </Button>
    <Button size="sm" class="gap-1.5" onclick={startAdding}><PlusIcon class="size-4" /><span class="max-sm:sr-only">Connection</span></Button>
  {/snippet}
</PageChrome>

{#if act.error}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{/if}

{#if data.missingRates}
  <p class="text-muted-foreground mb-4 text-sm" role="status">Some amounts stay in their own currency: no exchange rate yet. <a href="/rates" class="underline underline-offset-2">Update rates</a></p>
{/if}

<ConnectionEditor bind:this={editor} conn={editing} onclose={() => (editingId = null)} />

{#snippet connection(c: Connection)}
  <button type="button" class="{FOCUS} flex w-full min-w-0 cursor-pointer items-center gap-3 text-left">
    <BankLogo provider={c.provider} />
    <span class="grid min-w-0">
      <span class="truncate font-medium">{c.label}</span>
      {#if fileDrop.over === c.id}
        <span class="truncate text-xs font-medium">Drop to import</span>
      {:else}
        <span class="text-muted-foreground truncate text-xs @min-[35rem]:hidden">{counted(c.transactions, "transaction")}</span>
        <span class="text-muted-foreground truncate text-xs @max-[35rem]:hidden">{c.accounts.length ? `${counted(c.accounts.length, "account")} · ` : ""}{methodOf(c)}</span>
      {/if}
    </span>
  </button>
{/snippet}

<Panel flush>
  <FiguresTable title="Connection" rows={data.connections} total={data.total} name={connection} onpress={(c) => (editingId = c.id)} {filesFor}
    href={(c) => (c ? hashHref("/transactions", { connection: c.id }) : "/transactions")} class="bg-card" />
</Panel>

{#if !data.connections.some((c) => c.deletable && c.transactions)}
  {@const connected = data.connections.some((c) => c.deletable)}
  <Panel class="mt-4">
    <EmptyState
      icon={BankIcon}
      title={connected ? "No transactions imported yet" : "No bank connected yet"}
      body={connected
        ? "Press the connection above and import a statement file to bring in its transactions."
        : "Add a connection for each bank you use, then upload the statement file its app lets you download."}
    >
      {#snippet action()}
        {#if !connected}<Button onclick={startAdding} class="gap-1.5"><PlusIcon class="size-4" />Add a connection</Button>{/if}
      {/snippet}
    </EmptyState>
  </Panel>
{/if}

<Dialog.Root open={adding} onOpenChange={(o) => (adding = o)}>
  <Dialog.Content class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
    <Dialog.Header class="border-b px-5 py-4">
      <Dialog.Title class="text-lg">New connection</Dialog.Title>
      <Dialog.Description class="sr-only">Choose the bank and a name for it.</Dialog.Description>
    </Dialog.Header>
    <form onsubmit={create} class="flex min-h-0 flex-col">
      <div class="grid content-start gap-4 overflow-y-auto px-5 py-5">
        <div class="grid gap-2">
          <Label for="n-provider">Bank</Label>
          <AppSelect id="n-provider" name="provider" bind:value={newProvider}
            options={data.providers.map((p) => ({ value: p.id, label: p.label, bank: p.id, hint: `${statementFormat(p.id)} statement` }))} />
        </div>
        <div class="grid gap-2">
          <Label for="n-label">Name</Label>
          <Input id="n-label" name="label" placeholder={data.providers.find((p) => p.id === newProvider)?.label} />
        </div>
      </div>
      {#if act.error}<p role="alert" class="text-destructive border-t px-5 py-2.5 text-sm">{act.error}</p>{/if}
      <footer class="flex justify-end gap-2 border-t px-5 py-3">
        <Button type="button" variant="outline" onclick={() => (adding = false)}>Cancel</Button>
        <Button type="submit" disabled={act.pending}>Add</Button>
      </footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

{#if rebuilding}
  <MirrorsDialog busy={act.pending} failed={act.error} onconfirm={confirmMirrors} oncancel={() => (rebuilding = false)} />
{/if}
