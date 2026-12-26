<script lang="ts">
  import { untrack } from "svelte";
  import { Action } from "#lib/client/action.svelte.ts";
  import { clearOverride, saveOverride } from "#lib/client/commands/index.ts";
  import { showTime } from "#lib/client/dates.svelte.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import Money from "#lib/components/app/money.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { currencyAlpha, currencyExponent, formatMoney, fromMinor } from "#lib/currency.ts";
  import { NO_CATEGORY } from "#lib/engine/index.ts";
  import type { Row } from "./filters.svelte.ts";
  import WhenFields from "./when-fields.svelte";

  let { row, categories, onclose }: { row: Row; categories: Option[]; onclose: () => void } = $props();

  const act = new Action();
  const start = untrack(() => row);
  let content = $state<HTMLElement | null>(null);
  let category = $state(start.category ?? "");
  let status = $state(start.status);
  let excluded = $state(start.excluded);

  const STATUSES: Option[] = [
    { value: "booked", label: "Booked" },
    { value: "pending", label: "Pending" },
    { value: "information", label: "Info only", hint: "not counted" },
  ];

  const facts = $derived(
    [
      { label: "Bank’s payee", value: row.importedDescription && row.importedDescription !== row.description ? row.importedDescription : null },
      { label: "Bank’s amount", value: row.importedAmount !== row.amount ? formatMoney(row.importedAmount, row.currency) : null },
      { label: "Paid in", value: row.originalCurrency && row.originalCurrency !== row.currency ? formatMoney(row.originalAmount ?? 0, row.originalCurrency) : null },
      { label: "Bank fee", value: row.commission ? formatMoney(row.commission, row.currency) : null },
      { label: "Shop code (MCC)", value: row.mcc == null ? null : String(row.mcc) },
      { label: "Category", value: row.ruled && row.category ? "Set by a rule" : null },
    ].filter((f) => f.value),
  );
  const alike = $derived([
    ...(row.description ? [{ label: row.description, href: hashHref("/transactions", { q: row.description }) }] : []),
    { label: categories.find((c) => c.value === (row.category ?? ""))?.label ?? row.category ?? "Uncategorised", href: hashHref("/transactions", { category: row.category ?? NO_CATEGORY }) },
    { label: row.account, href: hashHref("/transactions", { account: row.accountId }) },
  ]);

  async function save(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (await act.run((l) => saveOverride(l, f as never))) onclose();
  }

  async function revert() {
    if (await act.run((l) => clearOverride(l, { id: row.id }))) onclose();
  }
</script>

<Dialog.Root open onOpenChange={(o) => !o && onclose()}>
  <Dialog.Content
    bind:ref={content}
    class="flex h-dvh max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-fit sm:max-h-[calc(100dvh-2rem)] sm:max-w-2xl sm:rounded-xs"
    onOpenAutoFocus={(e) => {
      e.preventDefault();
      content?.focus();
    }}
  >
    <Dialog.Header class="flex-row flex-wrap items-center gap-x-4 gap-y-2 border-b py-3.5 pr-12 pl-5">
      <div class="flex min-w-0 flex-1 basis-60 items-center gap-3">
        <BankLogo provider={row.provider} />
        <div class="grid min-w-0">
          <Dialog.Title class="truncate text-lg leading-7">{row.description ?? "No payee"}</Dialog.Title>
          <Dialog.Description class="num truncate text-xs">{row.account} · {row.connection} · {showTime(row.date)}</Dialog.Description>
        </div>
      </div>
      <Money value={row.amount} currency={row.currency} size="lg" class={row.excluded ? "line-through" : ""} />
    </Dialog.Header>

    <form onsubmit={save} class="flex min-h-0 flex-1 flex-col">
      <input type="hidden" name="id" value={row.id} />
      <div class="grid flex-1 content-start gap-x-4 gap-y-4 overflow-y-auto px-5 py-5 sm:grid-cols-2">
        {#if act.error}<p class="text-destructive text-sm sm:col-span-2" role="alert">{act.error}</p>{/if}
        <div class="grid content-start gap-1.5">
          <Label for="e-category">Category</Label>
          <AppCombobox id="e-category" name="category" options={categories} bind:value={category} searchPlaceholder="Find a category" />
        </div>
        <div class="grid content-start gap-1.5">
          <Label for="e-description">Payee</Label>
          <Input id="e-description" name="description" class="h-8" value={start.description ?? ""} autocomplete="off" />
        </div>
        <div class="grid content-start gap-1.5">
          <Label for="e-amount">Amount in {currencyAlpha(row.currency)}</Label>
          <Input id="e-amount" name="amount" class="num h-8" value={fromMinor(start.amount, start.currency).toFixed(currencyExponent(start.currency))} autocomplete="off" />
        </div>
        <WhenFields id="e-date" at={start.date} />
        <div class="grid content-start gap-1.5">
          <Label for="e-status">Status</Label>
          <AppSelect id="e-status" name="status" options={STATUSES} bind:value={status} />
        </div>
        <label class="flex items-center justify-between gap-4 self-end rounded-lg border px-3 py-1.5">
          <span class="grid">
            <span class="text-[0.9375rem] leading-5">Leave out of totals</span>
            <span class="text-muted-foreground text-xs">Still listed, never summed</span>
          </span>
          <Switch bind:checked={excluded} aria-label="Leave out of totals" />
          <input type="hidden" name="excluded" value={String(excluded)} />
        </label>
        <div class="grid gap-1.5 sm:col-span-2">
          <Label for="e-note">Note</Label>
          <Textarea id="e-note" name="note" rows={2} value={start.note ?? ""} placeholder="Only you see this" />
        </div>

        {#if facts.length}
          <dl class="flex flex-wrap gap-x-7 gap-y-1 border-t pt-4 text-[0.9375rem] sm:col-span-2">
            {#each facts as f (f.label)}
              <div class="flex min-w-0 gap-2.5">
                <dt class="text-muted-foreground shrink-0">{f.label}</dt>
                <dd class="num truncate" title={f.value}>{f.value}</dd>
              </div>
            {/each}
          </dl>
        {/if}

        <div class="flex min-w-0 flex-wrap items-center gap-2 border-t pt-4 sm:col-span-2">
          <span class="text-muted-foreground text-[0.9375rem]">Show all from</span>
          {#each alike as a (a.href)}
            <Button variant="outline" size="sm" class="max-w-56 min-w-0 shrink font-normal" href={a.href} onclick={onclose}><span class="truncate">{a.label}</span></Button>
          {/each}
        </div>
      </div>

      <footer class="flex items-center gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {#if row.edited}
          <Button type="button" variant="ghost" disabled={act.pending} class="text-muted-foreground -ml-2.5" onclick={revert}>Undo my edits</Button>
        {/if}
        <Button type="button" variant="outline" class="ml-auto" onclick={onclose}>Cancel</Button>
        <Button type="submit" disabled={act.pending}>Save</Button>
      </footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
