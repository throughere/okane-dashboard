<script lang="ts">
  import { untrack } from "svelte";
  import { count, importAgain } from "#lib/count.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { currencyAlpha } from "#lib/currency.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { takeFresh } from "#lib/client/form.ts";
  import { deleteAccount, renameAccount } from "#lib/client/commands/index.ts";
  import { isMirrored, nameOf, placeOf, type Account } from "./account.ts";

  let { account, onclose }: { account: Account; onclose: () => void } = $props();

  const act = new Action();
  let content = $state<HTMLElement | null>(null);
  let open = $state(true);
  let removing = $state(false);
  const read = () => ({ title: account.title ?? "" });
  let seen = read();
  const form = $state(read());
  $effect.pre(() => {
    const now = read();
    untrack(() => (seen = takeFresh(form, seen, now)));
  });
  const lost = $derived.by(() => {
    if (!account.transactions) return undefined;
    const theirs = `Its ${count(account.transactions, "transaction")} will be deleted too.`;
    if (isMirrored(account)) return `${theirs} “Update jars and bonds” brings it back.`;
    return account.isCash ? theirs : `${theirs} ${importAgain(account.transactions)}`;
  });

  async function rename(e: SubmitEvent) {
    e.preventDefault();
    if (form.title.trim() === account.title || (await act.run((l) => renameAccount(l, { id: account.id, title: form.title })))) open = false;
  }

  function askRemove() {
    act.reset();
    removing = true;
  }

  async function remove() {
    if (await act.run((l) => deleteAccount(l, { id: account.id }))) onclose();
  }
</script>

{#snippet lead()}<BankLogo provider={account.provider} class="size-10" />{/snippet}

<Popup bind:open bind:ref={content} title={nameOf(account)} about="{placeOf(account)} · {currencyAlpha(account.currency)}" {lead}
  error={removing ? null : act.error} busy={act.pending} onsubmit={rename} onclosed={onclose}
  onOpenAutoFocus={(e) => {
    e.preventDefault();
    if (matchMedia("(pointer: coarse)").matches) content?.focus();
    else content?.querySelector("input")?.select();
  }}>
  <Field label="Name" for="a-title">
    <Input id="a-title" bind:value={form.title} autocomplete="off" oninput={() => act.reset()} />
  </Field>
  <p class="text-muted-foreground text-sm">
    {#if account.firstAt && account.lastAt}
      {count(account.transactions, "transaction")} from <span class="num whitespace-nowrap">{showDay(account.firstAt)} to {showDay(account.lastAt)}</span>
    {:else}
      No transactions yet
    {/if}
  </p>
  {#snippet start()}<Button variant="destructive-ghost" onclick={askRemove}>Delete</Button>{/snippet}
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Save</Button>
  {/snippet}
</Popup>

<Confirm bind:open={removing} title="Delete “{nameOf(account)}”?" body={lost} busy={act.pending} error={removing ? act.error : null} onconfirm={remove} />
