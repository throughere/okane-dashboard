<script lang="ts">
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { Action } from "#lib/client/action.svelte.ts";
  import { clearOverride, deleteManualTransaction, saveOverride, withCategory } from "#lib/client/commands/index.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { currencyAlpha, currencyExponent, formatMoney, fromMinor } from "#lib/currency.ts";
  import { NO_CATEGORY } from "#lib/engine/index.ts";
  import { localDay, localTime } from "#lib/time.ts";
  import type { Tx } from "./filters.svelte.ts";
  import WhenFields, { stamp } from "./when-fields.svelte";

  let { row: tx, categories, onclosed }: { row: Tx; categories: Option[]; onclosed: () => void } = $props();

  const act = new Action();
  let open = $state(true);
  let asking = $state(false);
  let made = $state("");

  const read = (t: Tx) => ({
    category: t.category ?? "",
    description: t.description ?? "",
    amount: fromMinor(t.amount, t.currency).toFixed(currencyExponent(t.currency)).replace("-", "−"),
    day: localDay(t.date),
    time: localTime(t.date),
    status: t.status,
    excluded: t.excluded,
    note: t.note ?? "",
  });
  type Fields = ReturnType<typeof read>;
  let seen = untrack(() => read(tx));
  const f = $state({ ...seen });

  $effect.pre(() => {
    const fresh = read(tx);
    untrack(() => {
      Object.assign(f, Object.fromEntries(Object.entries(fresh).filter(([k]) => f[k as keyof Fields] === seen[k as keyof Fields])));
      seen = fresh;
    });
  });

  const STATUSES: Option[] = [
    { value: "booked", label: "Booked" },
    { value: "pending", label: "Pending" },
    { value: "information", label: "Info only", hint: "left out" },
  ];

  const facts = $derived([
    { label: tx.byHand ? "Payee before" : "Bank’s payee", value: tx.importedDescription && tx.importedDescription !== tx.description ? tx.importedDescription : null },
    { label: tx.byHand ? "Amount before" : "Bank’s amount", value: tx.importedAmount !== tx.amount ? formatMoney(tx.importedAmount, tx.currency) : null },
    { label: "Original amount", value: tx.originalCurrency && tx.originalCurrency !== tx.currency ? formatMoney(tx.originalAmount ?? 0, tx.originalCurrency) : null },
    { label: "Bank fee", value: tx.commission ? formatMoney(tx.commission, tx.currency) : null },
  ].filter((x) => x.value));

  const alike = $derived([
    ...(tx.description ? [{ label: tx.description, href: hashHref("/transactions", { q: tx.description }) }] : []),
    { label: categories.find((c) => c.value === (tx.category ?? ""))?.label ?? tx.category ?? "Uncategorised", href: hashHref("/transactions", { category: tx.category ?? NO_CATEGORY }) },
    { label: tx.account, href: hashHref("/transactions", { account: tx.accountId }) },
  ]);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (await act.run((l) => withCategory(l, made, saveOverride(l, { ...f, id: tx.id, date: stamp(f.day, f.time) })))) open = false;
  }

  function show(e: MouseEvent, href: string) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open = false;
    goto(href);
  }

  async function revert() {
    if (await act.run((l) => clearOverride(l, { id: tx.id }))) open = false;
  }

  async function remove() {
    const { id } = tx;
    if ((await act.run((l) => deleteManualTransaction(l, { id }))) || !db.get(id)) asking = open = false;
  }
</script>

<Popup
  bind:open
  title={tx.description ?? "No payee"}
  size="md"
  bodyClass="sm:grid-cols-2"
  busy={act.pending}
  error={asking ? null : act.error}
  onsubmit={save}
  oninput={() => act.reset()}
  {onclosed}
>
  {#snippet lead()}<BankLogo provider={tx.provider} class="size-10" />{/snippet}
  {#snippet heading()}
    <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-0.5">
      <div class="grid min-w-0 flex-1 basis-40 gap-0.5">
        <Dialog.Title class="truncate leading-snug" title={tx.description}>{tx.description ?? "No payee"}</Dialog.Title>
        <Dialog.Description class="truncate text-xs">{tx.account} · {tx.connection}</Dialog.Description>
      </div>
      <Money value={tx.amount} currency={tx.currency} size="lg" class="{tx.moved && !tx.excluded ? '' : 'text-muted-foreground!'} {tx.excluded ? 'line-through' : ''}" />
    </div>
  {/snippet}

  <div class="grid min-w-0 content-start gap-1.5">
    <div class="flex items-baseline justify-between gap-3">
      <Label for="e-category">Category</Label>
      {#if tx.ruled && f.category === tx.category}<span class="text-muted-foreground text-xs leading-none">Set by a rule</span>{/if}
    </div>
    <AppCombobox id="e-category" options={categories} bind:value={f.category} add="Category" bind:made />
  </div>
  <Field label="Payee" for="e-description">
    <Input id="e-description" bind:value={f.description} autocomplete="off" />
  </Field>
  <Field label="Amount in {currencyAlpha(tx.currency)}" for="e-amount">
    <Input id="e-amount" bind:value={f.amount} class="num" autocomplete="off" />
  </Field>
  <WhenFields id="e-date" bind:day={f.day} bind:time={f.time} />
  <Field label="Status" for="e-status">
    <AppSelect id="e-status" options={STATUSES} bind:value={f.status} />
  </Field>
  <label class="border-input dark:bg-input/30 flex h-8 cursor-pointer items-center justify-between gap-4 self-end rounded-md border px-2.5 touch:h-10">
    Leave out of totals
    <Switch bind:checked={f.excluded} aria-label="Leave out of totals" />
  </label>
  <Field label="Note" for="e-note" class="sm:col-span-2">
    <Textarea id="e-note" bind:value={f.note} rows={1} class="touch:min-h-10" />
  </Field>

  {#if facts.length}
    <dl class="flex flex-wrap gap-x-7 gap-y-1 text-[0.9375rem] sm:col-span-2">
      {#each facts as fact (fact.label)}
        <div class="flex min-w-0 gap-2.5">
          <dt class="text-muted-foreground shrink-0">{fact.label}</dt>
          <dd class="num truncate" title={fact.value}>{fact.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}

  <div class="grid min-w-0 auto-cols-[minmax(0,max-content)] grid-flow-col items-center justify-start gap-1.5 border-t pt-4 max-sm:flex max-sm:flex-wrap sm:col-span-2 sm:gap-2">
    <span class="text-muted-foreground mr-0.5 text-[0.9375rem] whitespace-nowrap">Show all</span>
    {#each alike as a (a.href)}
      <Button variant="outline" size="sm" class="min-w-0 font-normal max-sm:px-2 pointer-coarse:h-9" href={a.href} onclick={(e: MouseEvent) => show(e, a.href)}><span class="truncate">{a.label}</span></Button>
    {/each}
  </div>

  {#snippet start()}
    {#if tx.byHand}<Button variant="destructive-ghost" disabled={act.pending} onclick={() => (asking = true)}>Delete</Button>{/if}
    {#if tx.edited}<Button variant="ghost" disabled={act.pending} class="text-muted-foreground" onclick={revert}>Undo edits</Button>{/if}
  {/snippet}
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} class={tx.byHand && tx.edited ? "max-sm:hidden" : ""} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Save</Button>
  {/snippet}
</Popup>

<Confirm bind:open={asking} title={tx.description ? `Delete “${tx.description}”?` : "Delete this cash entry?"} busy={act.pending} error={act.error} onconfirm={remove} />
