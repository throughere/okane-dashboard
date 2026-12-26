<script lang="ts">
  import { tick } from "svelte";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import { currencyAlpha } from "#lib/currency.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { deleteAccount, renameAccount } from "#lib/client/commands/index.ts";
  import { counted, isMirrored, nameOf, placeOf, type Account } from "./account.ts";

  let { account, onclose }: { account: Account; onclose: () => void } = $props();

  const act = new Action();
  let content = $state<HTMLElement | null>(null);
  let cancel = $state<HTMLElement | null>(null);
  let confirming = $state(false);
  // svelte-ignore state_referenced_locally
  let title = $state(account.title ?? "");
  const renamed = $derived(title.trim() !== "" && title.trim() !== account.title);

  async function rename(e: SubmitEvent) {
    e.preventDefault();
    if (await act.run((l) => renameAccount(l, { id: account.id, title }))) onclose();
  }

  async function askDelete() {
    confirming = true;
    await tick();
    cancel?.focus();
  }

  async function remove() {
    if (await act.run((l) => deleteAccount(l, { id: account.id }))) onclose();
  }
</script>

<Dialog.Root open onOpenChange={(o) => !o && onclose()}>
  <Dialog.Content
    bind:ref={content}
    class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      if (matchMedia("(pointer: coarse)").matches) content?.focus();
      else content?.querySelector("input")?.select();
    }}
  >
    <Dialog.Header class="flex-row items-center gap-3 border-b py-4 pr-12 pl-5">
      <BankLogo provider={account.provider} />
      <div class="grid min-w-0">
        <Dialog.Title class="truncate text-lg leading-7">{nameOf(account)}</Dialog.Title>
        <Dialog.Description class="truncate text-xs">{placeOf(account)} · {currencyAlpha(account.currency)}</Dialog.Description>
      </div>
    </Dialog.Header>

    <form onsubmit={rename} class="flex min-h-0 flex-col">
      <div class="grid content-start gap-4 overflow-y-auto px-5 py-5">
        {#if act.error}<p class="text-destructive text-sm" role="alert">{act.error}</p>{/if}
        <div class="grid gap-2">
          <Label for="a-title">Name</Label>
          <Input id="a-title" bind:value={title} placeholder={nameOf(account)} autocomplete="off" />
        </div>
        <p class="text-muted-foreground text-sm">
          {#if account.firstAt && account.lastAt}
            {counted(account.transactions, "transaction")} from <span class="num">{showDay(account.firstAt)}</span> to <span class="num">{showDay(account.lastAt)}</span>
          {:else}
            No transactions yet.{#if account.isCash}{" "}Add one on the Transactions page with “Cash entry”.{/if}
          {/if}
        </p>
      </div>

      <footer class="flex flex-wrap items-center gap-2 border-t px-5 py-3">
        {#if confirming}
          <p class="min-w-0 flex-1 basis-60 text-sm">
            Delete this account{#if account.transactions}{" "}and its {counted(account.transactions, "transaction")}{/if}?
            <span class="text-muted-foreground block text-xs">
              {isMirrored(account) ? "“Update jars and bonds” on the Connections page brings it back." : account.isCash ? "This can’t be undone." : "To get it back you would import its statements again."}
            </span>
          </p>
          <div class="ml-auto flex gap-2">
            <Button bind:ref={cancel} type="button" variant="outline" disabled={act.pending} onclick={() => (confirming = false)}>Cancel</Button>
            <Button type="button" variant="destructive" disabled={act.pending} onclick={remove}>Delete</Button>
          </div>
        {:else}
          <Button type="button" variant="ghost" class="text-destructive hover:text-destructive -ml-2.5 gap-1.5" onclick={askDelete}><TrashIcon class="size-4" /> Delete</Button>
          <Button type="button" variant="outline" class="ml-auto" onclick={onclose}>Cancel</Button>
          <Button type="submit" disabled={act.pending || !renamed}>Save</Button>
        {/if}
      </footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
