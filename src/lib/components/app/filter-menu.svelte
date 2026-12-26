<script lang="ts" module>
  export type Choice = { value: string; label: string; icon?: string | null; color?: string | null };
  export type ChoiceGroup = { key: string; label: string | null; bank?: string; items: Choice[] };
</script>

<script lang="ts">
  import { Command as CommandPrimitive } from "bits-ui";
  import CheckIcon from "@lucide/svelte/icons/check";
  import MinusIcon from "@lucide/svelte/icons/minus";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import FilterButton from "#lib/components/app/filter-button.svelte";
  import * as Command from "#lib/components/ui/command/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";

  let {
    groups,
    value,
    counts,
    all,
    name,
    badges = false,
    full = false,
    onchange,
  }: {
    groups: ChoiceGroup[];
    value: string[];
    counts: ReadonlyMap<string, number>;
    all: string;
    name: string;
    badges?: boolean;
    full?: boolean;
    onchange: (value: string[]) => void;
  } = $props();

  let open = $state(false);
  let query = $state("");
  $effect(() => {
    if (!open) query = "";
  });

  const chosen = $derived(new Set(value));
  const picked = $derived(groups.flatMap((g) => g.items.filter((i) => chosen.has(i.value)).map((i) => ({ ...i, group: g }))));
  const whole = $derived(picked.length > 1 && picked.length === picked[0].group.items.length && picked.every((p) => p.group === picked[0].group) ? picked[0].group : null);
  const label = $derived(!picked.length ? all : (whole?.label ?? `${picked[0].label}${picked.length > 1 ? ` +${picked.length - 1}` : ""}`));

  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => (g.label?.toLowerCase().includes(q) ? g : { ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(q)) }))
      .filter((g) => g.items.length);
  });

  const sum = (g: ChoiceGroup) => g.items.reduce((n, i) => n + (counts.get(i.value) ?? 0), 0);
  const some = (g: ChoiceGroup) => g.items.some((i) => chosen.has(i.value));
  const every = (g: ChoiceGroup) => g.items.every((i) => chosen.has(i.value));

  function toggle(items: Choice[]) {
    const ids = items.map((i) => i.value);
    const drop = ids.every((id) => chosen.has(id));
    onchange(drop ? value.filter((v) => !ids.includes(v)) : [...new Set([...value, ...ids])]);
  }

  const ROW = "data-selected:bg-muted flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 outline-hidden select-none";
</script>

{#snippet box(on: boolean, partly: boolean)}
  <span class="grid size-4 shrink-0 place-items-center rounded-[4px] border {on || partly ? 'bg-primary border-primary text-primary-foreground' : 'border-input dark:bg-input/30'}" aria-hidden="true">
    {#if on}<CheckIcon class="size-3" strokeWidth={3} />{:else if partly}<MinusIcon class="size-3" strokeWidth={3} />{/if}
  </span>
{/snippet}

{#snippet number(n: number)}
  <span class="num text-muted-foreground ml-auto pl-3 text-xs {n ? '' : 'opacity-50'}">{n.toLocaleString("en-GB")}</span>
{/snippet}

<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <FilterButton {props} {label} {name} {full} active={picked.length > 0} hint={picked.length > 1 ? picked.map((p) => p.label).join(", ") : undefined} onclear={() => onchange([])}>
        {#snippet lead()}
          {#if badges && picked.length && !whole}
            <CategoryBadge name={picked[0].label} icon={picked[0].icon} color={picked[0].color} bare class="-my-1 -ml-1 shrink-0" />
          {:else if picked[0]?.group.bank}
            <BankLogo provider={picked[0].group.bank} class="-ml-1 size-6" />
          {/if}
        {/snippet}
      </FilterButton>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="max-h-(--bits-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0 {full ? 'w-(--bits-popover-anchor-width)' : ''}" align="start" collisionPadding={8}>
    <Command.Root shouldFilter={false} disableInitialScroll class="min-h-0">
      <Command.Input placeholder="Find {name}" bind:value={query} />
      <Command.List class="max-h-104">
        {#if !shown.length}<p class="text-muted-foreground py-6 text-center text-sm">Nothing found</p>{/if}
        {#each shown as g (g.key)}
          <div class="p-1" role="group" aria-label={g.label ?? all}>
            {#if g.label}
              <CommandPrimitive.Item value="group:{g.key}" class={ROW} aria-checked={every(g) ? true : some(g) ? "mixed" : false} onSelect={() => toggle(g.items)}>
                {@render box(every(g), some(g))}
                {#if g.bank}<BankLogo provider={g.bank} class="size-6" />{/if}
                <span class="truncate text-sm font-medium">{g.label}</span>
                {@render number(sum(g))}
              </CommandPrimitive.Item>
            {/if}
            {#each g.items as i (i.value)}
              <CommandPrimitive.Item value="item:{i.value}" class="{ROW} {g.label ? 'pl-8.5' : ''}" aria-checked={chosen.has(i.value)} onSelect={() => toggle([i])}>
                {@render box(chosen.has(i.value), false)}
                {#if badges}<CategoryBadge name={i.label} icon={i.icon} color={i.color} bare />{/if}
                <span class="truncate text-[0.9375rem]">{i.label}</span>
                {@render number(counts.get(i.value) ?? 0)}
              </CommandPrimitive.Item>
            {/each}
          </div>
        {/each}
      </Command.List>
    </Command.Root>
    {#if picked.length}
      <div class="text-muted-foreground flex items-center justify-between border-t py-1 pr-1 pl-3.5 text-xs">
        {picked.length} selected
        <button type="button" class="hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 h-8 rounded-md px-2.5 text-sm outline-none focus-visible:ring-3" onclick={() => onchange([])}>Clear</button>
      </div>
    {/if}
  </Popover.Content>
</Popover.Root>
