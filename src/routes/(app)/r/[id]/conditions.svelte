<script lang="ts" module>
  export type ValueOption = { value: string; label: string; hint?: string; group?: string };
</script>

<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { FILTER_FIELDS, type FilterCond, type FilterField } from "#lib/filters.ts";
  import { bestFirst } from "#lib/options.ts";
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
  let query = $state("");
  let list = $state<HTMLElement>();

  const shown = $derived(conds.map((cnd, i) => ({ cnd, i })).filter((x) => fields.some((f) => f.id === x.cnd.field)));
  const fieldLabel = (f: FilterField) => FILTER_FIELDS.find((x) => x.id === f)!.label;
  const valueLabel = (f: FilterField, v: string) => {
    const o = options[f].find((x) => x.value === v);
    return o ? (o.hint ? `${o.label} ${o.hint}` : o.label) : v || "—";
  };
  function grouped(opts: ValueOption[]) {
    const m = new Map<string, ValueOption[]>();
    for (const o of bestFirst(opts, query)) m.set(o.group ?? "", [...(m.get(o.group ?? "") ?? []), o]);
    return [...m.entries()];
  }

  function add(field: FilterField) {
    const at = conds.length;
    const beside = conds.slice(conds.findLastIndex((c) => c.or) === -1 ? 0 : conds.findLastIndex((c) => c.or));
    onchange([...conds, { field, values: [], or: orByDefault || beside.some((c) => c.field === field) || undefined }]);
    setTimeout(() => {
      list?.lastElementChild?.scrollIntoView({ block: "nearest" });
      openPicker = at;
    }, 50);
  }
  const toggleJoin = (i: number) => onchange(conds.map((c, j) => (j === i ? { ...c, or: !c.or || undefined } : c)));
  function remove(i: number) {
    list?.querySelector("button")?.focus();
    onchange(conds.filter((_, j) => j !== i));
  }
  const toggleValue = (i: number, v: string) =>
    onchange(
      conds.map((c, j) =>
        j !== i ? c : { ...c, values: c.values.includes(v) ? c.values.filter((x) => x !== v) : [...c.values, v] },
      ),
    );
</script>

<div class="grid min-w-0 gap-2" bind:this={list}>
  <div class="flex h-7 items-center justify-between pointer-coarse:h-9">
    <span class="text-muted-foreground text-[0.9375rem]">{title}</span>
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="sm" class="text-muted-foreground -mr-2 gap-1 px-2 font-normal pointer-coarse:h-9" aria-label="Add to {title.toLowerCase()}">
            <PlusIcon class="size-3.5" />Add
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="w-48">
        {#each fields as f (f.id)}
          <DropdownMenu.Item onSelect={() => add(f.id)}>{f.label}</DropdownMenu.Item>
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </div>
  {#each shown as { cnd, i }, at (i)}
    {#if at > 0}
      <div class={["flex items-center gap-2", cnd.or ? "py-0.5" : "-my-1 pl-2.5"]}>
        <button
          type="button"
          class="bg-card text-muted-foreground hover:text-foreground hover:border-foreground/30 focus-visible:ring-ring h-6 rounded-sm border px-2 text-[0.8125rem] outline-none focus-visible:ring-2 pointer-coarse:h-9 pointer-coarse:px-3"
          title="Change to {cnd.or ? 'and' : 'or'}"
          onclick={() => toggleJoin(i)}
        >
          {cnd.or ? "or" : "and"}
        </button>
        {#if cnd.or}<span class="bg-border h-px flex-1"></span>{/if}
      </div>
    {/if}
    <div class="bg-background grid min-w-0 scroll-my-4 gap-1.5 rounded-md border py-1.5 pr-1.5 pl-2.5">
      <div class="flex min-w-0 items-center justify-between gap-2">
        <span class="text-muted-foreground truncate text-xs">{fieldLabel(cnd.field)}</span>
        <button
          type="button"
          class="text-muted-foreground hover:text-foreground hover:bg-muted grid size-6 shrink-0 place-items-center focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2 pointer-coarse:size-9"
          aria-label="Remove filter"
          onclick={() => remove(i)}
        >
          <XIcon class="size-3.5" />
        </button>
      </div>
      <div class="flex min-w-0 flex-wrap gap-1.5 pr-1 pb-1">
        {#each cnd.values as v (v)}
          <span class="bg-muted inline-flex h-6 max-w-full items-center rounded-sm pl-2 text-xs pointer-coarse:h-9">
            <span class="truncate" title={valueLabel(cnd.field, v)}>{valueLabel(cnd.field, v)}</span>
            <button type="button" class="text-muted-foreground hover:text-foreground grid h-full w-6 shrink-0 focus-visible:ring-ring place-items-center rounded-sm outline-none focus-visible:ring-2 pointer-coarse:w-9" aria-label="Remove {valueLabel(cnd.field, v)}" onclick={(e) => { e.currentTarget.closest("div")?.querySelector<HTMLElement>(":scope > button")?.focus(); toggleValue(i, v); }}>
              <XIcon class="size-3" />
            </button>
          </span>
        {/each}
        <Popover.Root open={openPicker === i} onOpenChange={(o) => (openPicker = o ? i : null)} onOpenChangeComplete={(o) => !o && (query = "")}>
          <Popover.Trigger>
            {#snippet child({ props })}
              <button
                {...props}
                type="button"
                aria-label="Choose {fieldLabel(cnd.field).toLowerCase()}"
                class="text-muted-foreground hover:text-foreground hover:border-foreground/30 inline-flex h-6 items-center gap-1 focus-visible:ring-ring rounded-sm border outline-none focus-visible:ring-2 border-dashed px-2 text-xs pointer-coarse:h-9 pointer-coarse:px-3"
              >
                {#if cnd.values.length}<PlusIcon class="size-3" />{:else}Choose{/if}
              </button>
            {/snippet}
          </Popover.Trigger>
          <Popover.Content class="w-72 p-0" align="start" collisionPadding={8}>
            <Command.Root disableInitialScroll shouldFilter={false}>
              <Command.Input placeholder="Search" bind:value={query} />
              <Command.List class="max-h-80">
                {#each grouped(options[cnd.field]) as [g, opts] (g)}
                  <Command.Group heading={g || undefined}>
                    {#each opts as o (o.value)}
                      <Command.Item value="={o.value}" onSelect={() => toggleValue(i, o.value)}>
                        <span class="flex-1 truncate">{o.label}</span>
                        {#if o.hint}<span class="text-muted-foreground text-xs">{o.hint}</span>{/if}
                        <CheckIcon class={["size-4", !cnd.values.includes(o.value) && "invisible"]} />
                      </Command.Item>
                    {/each}
                  </Command.Group>
                {:else}
                  <p class="text-muted-foreground py-6 text-center text-sm">Nothing found</p>
                {/each}
              </Command.List>
            </Command.Root>
          </Popover.Content>
        </Popover.Root>
      </div>
    </div>
  {/each}
</div>
