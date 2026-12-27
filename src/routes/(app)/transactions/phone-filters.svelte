<script lang="ts">
  import { count } from "#lib/count.ts";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import Field from "#lib/components/app/field.svelte";
  import FilterMenu, { type ChoiceGroup } from "#lib/components/app/filter-menu.svelte";
  import PeriodPicker from "#lib/components/app/period-picker.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import MoreFilters from "./more-filters.svelte";
  import { activeCount, set, type Found, type TxPage } from "./filters.svelte.ts";

  let {
    open = $bindable(),
    data,
    found,
    accounts,
    categories,
  }: { open: boolean; data: TxPage; found: Found; accounts: ChoiceGroup[]; categories: ChoiceGroup[] } = $props();

  const f = $derived(data.filter);
  const SORTS = [
    { value: "date:desc", label: "Newest first" },
    { value: "date:asc", label: "Oldest first" },
    { value: "amount:desc", label: "Most money in" },
    { value: "amount:asc", label: "Most money out" },
    { value: "description:asc", label: "Payee A to Z" },
  ];
</script>

<Popup bind:open title="Filters" class="max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none" bodyClass="grid-cols-[minmax(0,1fr)]">
  <Field label="Period">
    <PeriodPicker phoneButton full value={f.period.key} from={f.period.from ?? ""} to={f.period.to ?? ""} label={f.period.label} onpick={set.period} onclear={() => set.period(null)} />
  </Field>
  <Segmented label="Direction" full items={[{ value: "all", label: "All" }, { value: "in", label: "In" }, { value: "out", label: "Out" }]} value={f.dir} onchange={set.dir} />
  <Field label="Accounts">
    <FilterMenu full name="accounts" all="All accounts" groups={accounts} value={f.accounts} counts={found.counts.accounts} onchange={set.accounts} />
  </Field>
  <Field label="Categories">
    <FilterMenu full name="categories" all="All categories" badges groups={categories} value={f.categories} counts={found.counts.categories} onchange={set.categories} />
  </Field>
  <MoreFilters {data} {found} />
  <div class="grid grid-cols-2 gap-3 border-t pt-4">
    <Field label="Order" for="pf-sort">
      <AppSelect id="pf-sort" options={SORTS} value={`${f.sort.by}:${f.sort.dir}`} onchange={set.sort} />
    </Field>
    <Field label="Currency" for="pf-currency">
      <CurrencyPicker id="pf-currency" value={String(found.show)} pinned={data.currencies} onchange={set.currency} />
    </Field>
  </div>
  {#snippet start()}
    <Button variant="ghost" class="text-muted-foreground" disabled={!activeCount(data) && !data.drill} onclick={set.all}>Clear</Button>
  {/snippet}
  {#snippet footer()}
    <Button onclick={() => (open = false)}>Show {count(found.totals.transactions, "transaction")}</Button>
  {/snippet}
</Popup>
