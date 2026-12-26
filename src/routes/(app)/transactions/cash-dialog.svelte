<script lang="ts">
  import { untrack } from "svelte";
  import { Action } from "#lib/client/action.svelte.ts";
  import { createManualTransaction } from "#lib/client/commands/index.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { currencyAlpha } from "#lib/currency.ts";
  import type { TxPage } from "./filters.svelte.ts";
  import WhenFields from "./when-fields.svelte";

  let { accounts, categories, onclose }: { accounts: TxPage["manualAccounts"]; categories: Option[]; onclose: () => void } = $props();

  const act = new Action();
  let side = $state<"out" | "in">("out");
  let amount = $state("");
  let account = $state(untrack(() => accounts[0]?.id ?? ""));
  let category = $state("");
  const signed = $derived(`${side === "out" ? "-" : ""}${amount.trim().replace(/^[-−+]\s*/, "")}`);

  async function add(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (await act.run((l) => createManualTransaction(l, f as never))) onclose();
  }
</script>

<Dialog.Root open onOpenChange={(o) => !o && onclose()}>
  <Dialog.Content class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
    <Dialog.Header class="border-b px-5 py-4">
      <Dialog.Title>Cash entry</Dialog.Title>
      <Dialog.Description>Money that moved without a bank.</Dialog.Description>
    </Dialog.Header>
    <form onsubmit={add} class="flex min-h-0 flex-col">
      <div class="grid content-start gap-4 overflow-y-auto px-5 py-5 sm:grid-cols-2">
        {#if act.error}<p class="text-destructive text-sm sm:col-span-2" role="alert">{act.error}</p>{/if}
        <div class="grid content-start gap-1.5">
          <Label for="a-amount">Amount</Label>
          <div class="flex gap-2">
            <Segmented items={[{ value: "out", label: "Out" }, { value: "in", label: "In" }]} bind:value={side} />
            <Input id="a-amount" bind:value={amount} class="num h-8 min-w-0" inputmode="decimal" placeholder="250.00" autocomplete="off" required />
          </div>
          <input type="hidden" name="amount" value={signed} />
        </div>
        <div class="grid content-start gap-1.5">
          <Label for="a-account">Account</Label>
          <AppSelect id="a-account" name="accountId" options={accounts.map((a) => ({ value: a.id, label: `${a.title ?? a.externalId} · ${currencyAlpha(a.currency)}` }))} bind:value={account} />
        </div>
        <div class="grid content-start gap-1.5">
          <Label for="a-description">Payee</Label>
          <Input id="a-description" name="description" class="h-8" placeholder="Market" autocomplete="off" />
        </div>
        <div class="grid content-start gap-1.5">
          <Label for="a-category">Category</Label>
          <AppCombobox id="a-category" name="category" options={categories} bind:value={category} searchPlaceholder="Find a category" />
        </div>
        <WhenFields id="a-date" />
      </div>
      <footer class="flex justify-end gap-2 border-t px-5 py-3">
        <Button type="button" variant="outline" onclick={onclose}>Cancel</Button>
        <Button type="submit" disabled={act.pending}>Add</Button>
      </footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
