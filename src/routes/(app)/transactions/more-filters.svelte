<script lang="ts">
  import { Draft } from "#lib/client/draft.svelte.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { currencyAlpha } from "#lib/currency.ts";
  import { MARKS, type Mark } from "#lib/engine/index.ts";
  import { formatNumber, swapPoint } from "#lib/numbers.ts";
  import { typedAmount, set, type Found, type TxPage } from "./filters.svelte.ts";

  let { data, found }: { data: TxPage; found: Found } = $props();

  const uid = $props.id();
  const min = new Draft(() => String(data.filter.min ?? ""), (v) => set.min(v, found.show), typedAmount, swapPoint);
  const max = new Draft(() => String(data.filter.max ?? ""), (v) => set.max(v, found.show), typedAmount, swapPoint);
  const toggle = (m: Mark) => set.marks(data.filter.marks.includes(m) ? data.filter.marks.filter((x) => x !== m) : [...data.filter.marks, m]);
</script>

<fieldset class="grid gap-2">
  <legend class="mb-1.5 text-sm leading-none font-medium">Amount in {currencyAlpha(found.show)}</legend>
  <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
    <Input class="num h-8" inputmode="decimal" placeholder="From" aria-label="Amount from" value={min.text} oninput={(e) => min.type(e.currentTarget.value, 350)} />
    <span class="text-muted-foreground">–</span>
    <Input class="num h-8" inputmode="decimal" placeholder="To" aria-label="Amount to" value={max.text} oninput={(e) => max.type(e.currentTarget.value, 350)} />
  </div>
</fieldset>

<fieldset>
  <legend class="mb-1 text-sm font-medium">Show only</legend>
  {#each MARKS as m (m.value)}
    {@const n = found.counts.marks.get(m.value) ?? 0}
    <label class="hover:bg-muted -mx-2 flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-[0.9375rem] max-sm:py-2" for="{uid}-{m.value}">
      <Checkbox id="{uid}-{m.value}" checked={data.filter.marks.includes(m.value)} onCheckedChange={() => toggle(m.value)} />
      {m.label}
      <span class="num text-muted-foreground ml-auto text-xs {n ? '' : 'opacity-50'}">{formatNumber(n)}</span>
    </label>
  {/each}
</fieldset>
