<script lang="ts">
  import { untrack } from "svelte";
  import { Action } from "#lib/client/action.svelte.ts";
  import { createManualTransaction, newId, withCategory } from "#lib/client/commands/index.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { currencyAlpha } from "#lib/currency.ts";
  import { localised } from "#lib/numbers.ts";
  import { deviceNow } from "#lib/time.ts";
  import type { TxPage } from "./filters.svelte.ts";
  import WhenFields, { stamp } from "./when-fields.svelte";

  let { accounts, categories, onadded, onclosed }: { accounts: TxPage["manualAccounts"]; categories: Option[]; onadded: (id: string) => void; onclosed: () => void } = $props();

  const act = new Action();
  const id = newId(), now = deviceNow();
  let open = $state(true);
  let made = $state("");
  let amountBox = $state<HTMLInputElement | null>(null);
  let side = $state<"out" | "in">("out");
  const f = $state({ amount: "", accountId: untrack(() => accounts[0]?.id ?? ""), description: "", category: "", day: now.slice(0, 10), time: now.slice(11) });

  const save = () =>
    act.run((l) => {
      const plain = f.amount.trim().replace(/^[-−+]\s*/, "");
      return withCategory(l, made, createManualTransaction(l, { ...f, id, date: stamp(f.day, f.time), amount: plain && side === "out" ? `-${plain}` : plain }));
    });

  async function add(e: SubmitEvent) {
    e.preventDefault();
    if (!(await save())) return;
    open = false;
    onadded(id);
  }
</script>

<Popup
  bind:open
  title="New cash entry"
  size="md"
  bodyClass="sm:grid-cols-2"
  busy={act.pending}
  error={act.error}
  onsubmit={add}
  oninput={() => act.reset()}
  {onclosed}
  onOpenAutoFocus={(e) => {
    e.preventDefault();
    if (!matchMedia("(pointer: coarse)").matches || matchMedia("(any-pointer: fine)").matches) amountBox?.focus();
  }}
>
  <Field label="Amount" for="a-amount">
    <div class="flex items-center gap-2 sm:not-pointer-coarse:h-8">
      <Segmented label="Direction" items={[{ value: "out", label: "Out" }, { value: "in", label: "In" }]} bind:value={side} />
      <Input id="a-amount" bind:ref={amountBox} bind:value={f.amount} class="num" inputmode="decimal" placeholder={localised("0.00")} autocomplete="off" />
    </div>
  </Field>
  <Field label="Account" for="a-account">
    <AppSelect id="a-account" options={accounts.map((a) => ({ value: a.id, label: `${a.title ?? a.externalId} · ${currencyAlpha(a.currency)}` }))} bind:value={f.accountId} />
  </Field>
  <Field label="Payee" for="a-description">
    <Input id="a-description" bind:value={f.description} autocomplete="off" />
  </Field>
  <Field label="Category" for="a-category">
    <AppCombobox id="a-category" options={categories} bind:value={f.category} add="Category" bind:made />
  </Field>
  <WhenFields id="a-date" bind:day={f.day} bind:time={f.time} />
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Add</Button>
  {/snippet}
</Popup>
