<script lang="ts">
  import SlidersIcon from "@lucide/svelte/icons/sliders-horizontal";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import FilterButton from "#lib/components/app/filter-button.svelte";
  import FilterMenu, { type ChoiceGroup } from "#lib/components/app/filter-menu.svelte";
  import PeriodPicker from "#lib/components/app/period-picker.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import MoreFilters from "./more-filters.svelte";
  import { moreLabel, set, type Found, type TxPage } from "./filters.svelte.ts";

  let {
    data,
    found,
    accounts,
    categories,
    filtered,
  }: { data: TxPage; found: Found; accounts: ChoiceGroup[]; categories: ChoiceGroup[]; filtered: boolean } = $props();

  const f = $derived(data.filter);
  const more = $derived(moreLabel(data));
</script>

<PeriodPicker value={f.period.key} from={f.period.from ?? ""} to={f.period.to ?? ""} label={f.period.label} onpick={set.period} onclear={() => set.period(null)} />
<FilterMenu name="accounts" all="All accounts" groups={accounts} value={f.accounts} counts={found.counts.accounts} onchange={set.accounts} />
<FilterMenu name="categories" all="All categories" badges groups={categories} value={f.categories} counts={found.counts.categories} onchange={set.categories} />
<Segmented items={[{ value: "all", label: "All" }, { value: "in", label: "In" }, { value: "out", label: "Out" }]} value={f.dir} onchange={set.dir} />
<Popover.Root>
  <Popover.Trigger>
    {#snippet child({ props })}
      <FilterButton {props} label={more.label ?? "More"} name="more filters" hint={more.hint || undefined} active={!!more.label} onclear={set.more}>
        {#snippet lead()}<SlidersIcon class="text-muted-foreground size-4 shrink-0" />{/snippet}
      </FilterButton>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-72 gap-4 p-4" align="start" collisionPadding={8}>
    <MoreFilters {data} {found} />
  </Popover.Content>
</Popover.Root>
<CurrencyPicker value={String(found.show)} pinned={data.currencies} class="h-8 w-24 shrink-0" onchange={set.currency} />
{#if filtered}
  <Button variant="ghost" class="text-muted-foreground h-8 shrink-0 px-2.5 text-[0.9375rem]" onclick={set.all}>Clear</Button>
{/if}
