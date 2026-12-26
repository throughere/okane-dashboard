<script lang="ts">
  import AppSelect from "#lib/components/app/app-select.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import FilterMenu, { type ChoiceGroup } from "#lib/components/app/filter-menu.svelte";
  import PeriodPicker from "#lib/components/app/period-picker.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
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
    { value: "description:asc", label: "Payee A–Z" },
  ];
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="flex h-dvh max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-fit sm:max-h-[calc(100dvh-2rem)] sm:max-w-md sm:rounded-xs">
    <Dialog.Header class="border-b px-5 py-4"><Dialog.Title>Filters</Dialog.Title></Dialog.Header>
    <div class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto px-5 py-5">
      <div class="grid gap-1.5">
        <span class="text-sm font-medium">Period</span>
        <PeriodPicker phoneButton full value={f.period.key} from={f.period.from ?? ""} to={f.period.to ?? ""} label={f.period.label} onpick={set.period} onclear={() => set.period(null)} />
      </div>
      <Segmented full items={[{ value: "all", label: "All" }, { value: "in", label: "Money in" }, { value: "out", label: "Money out" }]} value={f.dir} onchange={set.dir} />
      <div class="grid gap-1.5">
        <span class="text-sm font-medium">Accounts</span>
        <FilterMenu full name="accounts" all="All accounts" groups={accounts} value={f.accounts} counts={found.counts.accounts} onchange={set.accounts} />
      </div>
      <div class="grid gap-1.5">
        <span class="text-sm font-medium">Categories</span>
        <FilterMenu full name="categories" all="All categories" badges groups={categories} value={f.categories} counts={found.counts.categories} onchange={set.categories} />
      </div>
      <MoreFilters {data} {found} />
      <div class="grid grid-cols-2 gap-3 border-t pt-4">
        <div class="grid gap-1.5">
          <Label for="pf-sort">Order</Label>
          <AppSelect id="pf-sort" options={SORTS} value={`${f.sort.by}:${f.sort.dir}`} onchange={set.sort} />
        </div>
        <div class="grid gap-1.5">
          <Label for="pf-currency">Totals in</Label>
          <CurrencyPicker id="pf-currency" value={String(found.show)} pinned={data.currencies} onchange={set.currency} />
        </div>
      </div>
    </div>
    <footer class="flex gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <Button variant="outline" class="flex-1" disabled={!activeCount(data)} onclick={set.all}>Clear</Button>
      <Button class="flex-1" onclick={() => (open = false)}>Show {found.totals.transactions.toLocaleString("en-GB")}</Button>
    </footer>
  </Dialog.Content>
</Dialog.Root>
