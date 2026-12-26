<script lang="ts" module>
  export type ValueOption = { value: string; label: string; hint?: string; group?: string };
</script>

<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { FILTER_FIELDS, type FilterCond, type FilterField } from "#lib/filters.ts";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import CheckIcon from "@lucide/svelte/icons/check";

  let {
    title,
    conds,
    fields,
    options,
    orByDefault = false,
    onchange,
  }: {
    title: string;
    conds: FilterCond[];
    fields: readonly { id: FilterField; label: string }[];
    options: Record<FilterField, ValueOption[]>;
    orByDefault?: boolean;
    onchange: (conds: FilterCond[]) => void;
  } = $props();

  let openPicker = $state<number | null>(null);

  const fieldLabel = (f: FilterField) => FILTER_FIELDS.find((x) => x.id === f)?.label ?? f;
  const applies = (cnd: FilterCond) => fields.some((f) => f.id === cnd.field);
  const valueLabel = (f: FilterField, v: string) => {
    const o = options[f].find((x) => x.value === v);
    return o ? (o.hint ? `${o.label} ${o.hint}` : o.label) : v || "—";
  };
  function grouped(opts: ValueOption[]) {
    const m = new Map<string, ValueOption[]>();
    for (const o of opts) m.set(o.group ?? "", [...(m.get(o.group ?? "") ?? []), o]);
    return [...m.entries()];
  }

  function add(field: FilterField) {
    onchange([...conds, { field, values: [], or: orByDefault || undefined }]);
    openPicker = conds.length;
  }
  const toggleJoin = (i: number) => onchange(conds.map((c, j) => (j === i ? { ...c, or: !c.or || undefined } : c)));
  const remove = (i: number) => onchange(conds.filter((_, j) => j !== i));
  const toggleValue = (i: number, v: string) =>
    onchange(
      conds.map((c, j) =>
        j !== i ? c : { ...c, values: c.values.includes(v) ? c.values.filter((x) => x !== v) : [...c.values, v] },
      ),
    );
</script>

<div class="grid min-w-0 gap-2">
  <div class="flex h-6 items-center">
    <span class="text-[0.9375rem] font-medium">{title}</span>
  </div>
  {#each conds as cnd, i (i)}
    {@const off = !applies(cnd)}
    {#if i > 0}
      <div class={["flex items-center gap-2", cnd.or ? "py-1" : "-my-1 pl-2.5"]}>
        <button
          type="button"
          class="bg-card text-muted-foreground hover:text-foreground hover:border-foreground/30 h-5 rounded border px-1.5 text-[0.8125rem] font-medium tracking-wide uppercase"
          title="Switch to {cnd.or ? 'and' : 'or'}"
          onclick={() => toggleJoin(i)}
        >
          {cnd.or ? "or" : "and"}
        </button>
        {#if cnd.or}<span class="bg-border h-px flex-1"></span>{/if}
      </div>
    {/if}
    <div class={["bg-background grid min-w-0 gap-2 rounded-md border py-2 pr-1.5 pl-2.5", off && "opacity-50"]}>
      <div class="flex min-w-0 items-center justify-between gap-2">
        <span class="text-muted-foreground truncate text-xs">
          {fieldLabel(cnd.field)} {cnd.values.length > 1 ? "is one of" : "is"}{off ? " · ignored for balance" : ""}
        </span>
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground hover:bg-muted grid size-6 shrink-0 place-items-center rounded"
          aria-label="Remove condition"
          onclick={() => remove(i)}
        >
          <XIcon class="size-3.5" />
        </button>
      </div>
      <div class="flex min-w-0 flex-wrap gap-1.5 pr-1">
        {#each cnd.values as v (v)}
          <span class="bg-muted inline-flex h-6 max-w-full items-center gap-1 rounded-[0.3125rem] pr-1 pl-2 text-xs">
            <span class="truncate">{valueLabel(cnd.field, v)}</span>
            <button type="button" class="text-muted-foreground hover:text-foreground rounded p-0.5" aria-label="Remove {valueLabel(cnd.field, v)}" onclick={() => toggleValue(i, v)}>
              <XIcon class="size-3" />
            </button>
          </span>
        {/each}
        <Popover.Root open={openPicker === i} onOpenChange={(o) => (openPicker = o ? i : null)}>
          <Popover.Trigger>
            {#snippet child({ props })}
              <button
                {...props}
                type="button"
                class="text-muted-foreground hover:text-foreground hover:border-foreground/30 inline-flex h-6 items-center gap-1 rounded-[0.3125rem] border border-dashed px-2 text-xs"
              >
                <PlusIcon class="size-3" />{cnd.values.length ? "Add" : `Choose ${fieldLabel(cnd.field).toLowerCase()}`}
              </button>
            {/snippet}
          </Popover.Trigger>
          <Popover.Content class="w-72 p-0" align="start">
            <Command.Root disableInitialScroll>
              <Command.Input placeholder="Find {fieldLabel(cnd.field).toLowerCase()}" />
              <Command.List class="max-h-80">
                <Command.Empty>Nothing found</Command.Empty>
                {#each grouped(options[cnd.field]) as [g, opts] (g)}
                  <Command.Group heading={g || undefined}>
                    {#each opts as o (o.value)}
                      <Command.Item value={`${o.label} ${o.hint ?? ""} ${o.value}`} onSelect={() => toggleValue(i, o.value)}>
                        <span class="flex-1 truncate">{o.label}</span>
                        {#if o.hint}<span class="text-muted-foreground text-xs">{o.hint}</span>{/if}
                        <CheckIcon class={["size-4", !cnd.values.includes(o.value) && "invisible"]} />
                      </Command.Item>
                    {/each}
                  </Command.Group>
                {/each}
              </Command.List>
            </Command.Root>
          </Popover.Content>
        </Popover.Root>
      </div>
    </div>
  {/each}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="outline" size="sm" class="text-muted-foreground h-8 w-full justify-start gap-1.5 px-2.5 font-normal">
          <PlusIcon class="size-3.5" /> Add condition
        </Button>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="start" class="w-(--bits-dropdown-menu-anchor-width) min-w-48">
      {#each fields as f (f.id)}
        <DropdownMenu.Item onSelect={() => add(f.id)}>{f.label}</DropdownMenu.Item>
      {/each}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
</div>
