<script lang="ts">
  import { tick } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { currencyAlpha } from "#lib/currency.ts";
  import { showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import type { pages } from "#lib/engine/index.ts";
  import { fileDrop } from "./file-drop.svelte.ts";
  import FiguresTable, { counted } from "./figures-table.svelte";

  type Connection = ReturnType<typeof pages.connections>["connections"][number];
  type Account = Connection["accounts"][number];

  let {
    conn,
    about,
    format,
    busy,
    failed,
    onimport,
    onfiles,
    onundo,
    onrename,
    onremove,
    onclose,
  }: {
    conn: Connection;
    about: string;
    format: string | null;
    busy: boolean;
    failed: string | null;
    onimport: () => void;
    onfiles: (files: File[]) => void;
    onundo: () => void;
    onrename: (label: string) => Promise<boolean>;
    onremove: () => void;
    onclose: () => void;
  } = $props();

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
    name = null;
    focusOn("c-rename");
  }

  async function rename(e: SubmitEvent) {
    e.preventDefault();
    const label = name?.trim();
    if (!label || label === conn.label || (await onrename(label))) stopRename();
  }

  function askRemove(on: boolean) {
    removing = on;
    focusOn(on ? "c-keep" : "c-remove");
  }

  function onEscape(e: KeyboardEvent) {
    if (name == null && !removing) return;
    e.preventDefault();
    if (name != null) stopRename();
    else askRemove(false);
  }

  function onOpen(e: Event) {
    e.preventDefault();
    focusOn(format ? "c-import" : "c-all");
  }
</script>

{#snippet account(a: Account)}
  <div class="flex min-w-0 items-baseline gap-2">
    {#if a.transactions}
      <a href={hashHref("/transactions", { account: a.id })} title="Show its transactions"
        class="after:focus-visible:ring-ring truncate font-medium outline-none after:absolute after:inset-0 after:focus-visible:ring-2 after:focus-visible:ring-inset">{a.label}</a>
    {:else}
      <span class="truncate font-medium">{a.label}</span>
    {/if}
    <span class="text-muted-foreground shrink-0 text-xs">{currencyAlpha(a.currency)}</span>
  </div>
  <span class="text-muted-foreground block text-xs @min-[35rem]:hidden">{counted(a.transactions, "transaction")}</span>
{/snippet}

<Dialog.Root open onOpenChange={(o) => !o && !busy && onclose()}>
  <Dialog.Content onOpenAutoFocus={onOpen} onEscapeKeydown={onEscape} {...format && !busy && fileDrop.target("popup", onfiles)} class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 {conn.accounts.length ? 'sm:max-w-[min(76rem,calc(100%-2rem))]' : 'sm:max-w-xl'}">
    <Dialog.Header class="flex-row items-center gap-3 border-b py-3.5 pr-12 pl-4">
      <BankLogo provider={conn.provider} />
      <div class="grid min-w-0 flex-1">
        {#if name == null}
          <Dialog.Title class="flex min-w-0 text-lg leading-7">
            <button type="button" id="c-rename" title="Rename" onclick={startRename}
              class="group/name focus-visible:ring-ring -ml-1.5 flex min-w-0 items-center gap-2 rounded-md px-1.5 outline-none focus-visible:ring-2">
              <span class="truncate">{conn.label}</span>
              <PencilIcon class="text-muted-foreground group-hover/name:text-foreground size-4 shrink-0 transition-colors" />
              <span class="sr-only">Rename</span>
            </button>
          </Dialog.Title>
          <Dialog.Description class="truncate text-xs">
            {#if conn.importedAt}<span class="xl:hidden">Last import {showDeviceTime(conn.importedAt)}</span><span class="max-xl:hidden">{about}</span>{:else}{about}{/if}
          </Dialog.Description>
        {:else}
          <Dialog.Title class="sr-only">Rename {conn.label}</Dialog.Title>
          <form onsubmit={rename} class="flex max-w-md items-center gap-2">
            <Input id="c-name" bind:value={name} aria-label="Name" autocomplete="off" class="min-w-0 flex-1 text-base md:text-base" />
            <Button type="submit" disabled={busy}>Save</Button>
            <Button type="button" variant="outline" disabled={busy} onclick={stopRename}>Cancel</Button>
          </form>
        {/if}
      </div>
    </Dialog.Header>

    {#if conn.accounts.length}
      <FiguresTable title="Account" rows={conn.accounts} total={conn} name={account} dense class="bg-popover min-h-0 overflow-y-auto" />
    {:else}
      <p class="text-muted-foreground px-4 py-9 text-center text-sm">
        {format ? `Nothing imported yet. Export a statement as ${format} in the bank's app, then import it here.` : "No accounts yet"}
      </p>
    {/if}

    {#if failed}<p role="alert" class="text-destructive border-t px-4 py-2.5 text-sm">{failed}</p>{/if}

    <footer class="flex items-center gap-2 border-t px-4 py-3 max-sm:flex-wrap">
      {#if removing}
        <p class="min-w-0 pr-2 text-sm max-sm:flex-1">Delete {conn.label}{conn.transactions ? ` and its ${counted(conn.transactions, "transaction")}` : ""}?</p>
        <Button type="button" id="c-keep" variant="outline" disabled={busy} onclick={() => askRemove(false)}>Cancel</Button>
        <Button type="button" variant="destructive" disabled={busy} onclick={onremove}>{busy ? "Deleting…" : "Delete"}</Button>
      {:else}
        {#if conn.deletable}
          <Button type="button" id="c-remove" variant="ghost" class="text-destructive hover:text-destructive -ml-2.5 gap-1.5" disabled={busy} onclick={() => askRemove(true)}>
            <TrashIcon class="size-4" /> Delete
          </Button>
        {/if}
        {#if format && imported}
          <Button type="button" variant="ghost" class="gap-1.5" disabled={busy} onclick={onundo}><UndoIcon class="size-4" /> Undo last import</Button>
        {/if}
        <div class="ml-auto flex gap-2 max-sm:order-first max-sm:w-full max-sm:*:flex-1">
          {#if conn.transactions}<Button id="c-all" variant="outline" href={hashHref("/transactions", { connection: conn.id })}>All transactions</Button>{/if}
          {#if format}
            <Button type="button" id="c-import" class="gap-1.5" disabled={busy} onclick={onimport}><UploadIcon class="size-4" /> Import {format}</Button>
          {/if}
        </div>
      {/if}
    </footer>

    {#if fileDrop.over === "popup"}
      <div class="bg-popover/70 pointer-events-none absolute inset-0 z-20 grid place-items-center backdrop-blur-sm">
        <p class="flex items-center gap-2 text-base font-medium"><UploadIcon class="size-5" /> Drop to import</p>
        <div class="outline-foreground/60 absolute inset-1 rounded-[inherit] outline-2 -outline-offset-2 outline-dashed"></div>
      </div>
    {/if}
  </Dialog.Content>
</Dialog.Root>
