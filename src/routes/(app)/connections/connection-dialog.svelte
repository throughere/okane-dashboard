<script lang="ts">
  import { count, importAgain } from "#lib/count.ts";
  import { tick } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { currencyAlpha } from "#lib/currency.ts";
  import { showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import type { pages } from "#lib/engine/index.ts";
  import { statementFile } from "#lib/bank/index.ts";
  import { fileDrop } from "./file-drop.svelte.ts";
  import FiguresTable from "./figures-table.svelte";

  type Connection = ReturnType<typeof pages.connections>["connections"][number];
  type Account = Connection["accounts"][number];

  let {
    conn,
    format,
    busy,
    failed,
    onimport,
    onfiles,
    onundo,
    onrename,
    onedit,
    onremove,
    onclose,
  }: {
    conn: Connection;
    format: string | null;
    busy: boolean;
    failed: string | null;
    onimport: () => void;
    onfiles: (files: File[]) => void;
    onundo: () => void;
    onrename: (label: string) => Promise<boolean>;
    onedit: () => void;
    onremove: () => void;
    onclose: () => void;
  } = $props();

  let open = $state(true);
  let name = $state<string | null>(null);
  let removing = $state(false);
  const imported = $derived(conn.accounts.some((a) => a.importedAt && a.transactions));

  async function focusOn(id: string) {
    await tick();
    document.getElementById(id)?.focus();
  }

  async function startRename() {
    name = conn.label;
    await focusOn("c-name");
    (document.activeElement as HTMLInputElement).select();
  }

  function stopRename() {
    onedit();
    name = null;
    focusOn("c-rename");
  }

  async function rename(e: SubmitEvent) {
    e.preventDefault();
    const label = name?.trim() ?? "";
    if (label === conn.label || (await onrename(label))) stopRename();
  }

  function onEscape(e: KeyboardEvent) {
    if (name == null) return;
    e.preventDefault();
    stopRename();
  }

  function onOpen(e: Event) {
    e.preventDefault();
    focusOn(format ? "c-import" : "c-all");
  }
</script>

{#snippet account(a: Account, narrow: boolean)}
  <div class="flex min-w-0 items-baseline gap-2">
    {#if a.transactions}
      <a href={hashHref("/transactions", { account: a.id })} title={a.label}
        class="after:focus-visible:ring-ring truncate font-medium outline-none after:absolute after:inset-0 after:focus-visible:ring-2 after:focus-visible:ring-inset">{a.label}</a>
    {:else}
      <span class="truncate font-medium" title={a.label}>{a.label}</span>
    {/if}
    <span class="text-muted-foreground shrink-0 text-xs">{currencyAlpha(a.currency)}</span>
  </div>
  {#if narrow}<span class="text-muted-foreground block truncate text-xs">{count(a.transactions, "transaction")}</span>{/if}
{/snippet}

{#snippet lead()}<BankLogo provider={conn.provider} class="size-10" />{/snippet}

{#snippet heading()}
  {#if name == null}
    <Dialog.Title class="flex min-w-0 leading-snug">
      <button type="button" id="c-rename" title={conn.label} onclick={startRename}
        class="group/name focus-visible:ring-ring -ml-1.5 flex min-w-0 items-center gap-2 rounded-md px-1.5 outline-none focus-visible:ring-2 max-sm:py-1">
        <span class="truncate">{conn.label}</span>
        <PencilIcon class="text-muted-foreground group-hover/name:text-foreground size-4 shrink-0 transition-colors" />
        <span class="sr-only">Rename</span>
      </button>
    </Dialog.Title>
    {#if conn.importedAt}<p class="text-muted-foreground num truncate text-xs xl:hidden">Imported {showDeviceTime(conn.importedAt)}</p>{/if}
  {:else}
    <Dialog.Title class="sr-only">Rename {conn.label}</Dialog.Title>
    <form onsubmit={rename} class="flex max-w-lg flex-wrap items-center gap-2">
      <Input id="c-name" bind:value={name} aria-label="Name" autocomplete="off" oninput={onedit} class="min-w-0 flex-1 max-sm:basis-full" />
      <Button type="button" variant="ghost" disabled={busy} onclick={stopRename}>Cancel</Button>
      <Button type="submit" disabled={busy}>Save</Button>
    </form>
  {/if}
{/snippet}

{#snippet start()}
  {#if conn.deletable}
    <Button id="c-remove" variant="destructive-ghost" disabled={busy} onclick={() => (removing = true)}>Delete</Button>
  {/if}
  {#if format && imported}
    <Button variant="ghost" disabled={busy} onclick={onundo}><UndoIcon /> Undo last import</Button>
  {/if}
{/snippet}

{#snippet footer()}
  {#if conn.transactions}<Button id="c-all" variant="outline" href={hashHref("/transactions", { connection: conn.id })}><span class="max-sm:sr-only">Show</span> {count(conn.transactions, "transaction")}</Button>{/if}
  {#if format}<Button id="c-import" disabled={busy} onclick={onimport}><UploadIcon class="max-[24rem]:hidden" /> Import {format}</Button>{/if}
{/snippet}

<Popup bind:open {busy} title={conn.label} size={conn.accounts.length ? "xl" : "md"} flush {lead} {heading}
  error={removing ? null : failed} start={conn.deletable ? start : undefined} footer={conn.transactions || format ? footer : undefined} onclosed={onclose}
  onOpenAutoFocus={onOpen} onEscapeKeydown={onEscape} {...(format ? fileDrop.target("popup", (files) => busy || onfiles(files)) : {})}>
  {#if conn.accounts.length}
    <FiguresTable title="Account" rows={conn.accounts} total={conn} name={account} dense class="bg-popover" />
  {:else}
    <div class="grid gap-1 px-5 py-10 text-center">
      <p>{format ? "Nothing imported yet" : "No accounts yet"}</p>
      {#if format}<p class="text-muted-foreground text-sm">Export a statement from your bank as {statementFile(conn.provider)}.</p>{/if}
    </div>
  {/if}

  {#if fileDrop.over === "popup" && !busy}
    <div class="bg-popover/70 pointer-events-none absolute inset-0 z-20 grid place-items-center backdrop-blur-sm">
      <p class="flex items-center gap-2 text-base font-medium"><UploadIcon class="size-5" /> Drop to import</p>
      <div class="outline-foreground/60 absolute inset-1 rounded-[inherit] outline-2 -outline-offset-2 outline-dashed"></div>
    </div>
  {/if}
</Popup>

<Confirm bind:open={removing} title="Delete “{conn.label}”?" {busy} error={removing ? failed : null} onconfirm={onremove}
  body={conn.transactions ? `Its ${count(conn.transactions, "transaction")} will be deleted too. ${importAgain(conn.transactions)}` : undefined} />
