<script lang="ts">
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import { untrack, type Snippet } from "svelte";
  import { cn } from "#lib/utils.ts";
  import type { Option } from "./app-select.svelte";

  let {
    options,
    value = $bindable(""),
    name,
    placeholder = "Select…",
    searchPlaceholder = "Search",
    onchange,
    class: klass = "",
    id,
    lead,
    contentClass = "",
    anchor,
    onclose,
  }: {
    options: Option[];
    value?: string;
    name?: string;
    placeholder?: string;
    searchPlaceholder?: string;
    onchange?: (v: string) => void;
    class?: string;
    id?: string;
    lead?: Snippet;
    contentClass?: string;
    anchor?: HTMLElement;
    onclose?: () => void;
  } = $props();

  let open = $state(!!untrack(() => anchor));
  const selected = $derived(options.find((o) => o.value === value));
  const groups = $derived.by(() => {
    const by = new Map<string | undefined, Option[]>();
    for (const o of options) by.set(o.group, [...(by.get(o.group) ?? []), o]);
    return [...by].map(([name, items]) => ({ name, items }));
  });

  function match(text: string, query: string) {
    const t = text.toLowerCase();
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.every((w) => t.includes(w))) return 0;
    const at = t.search(/[\p{L}\p{N}]/u);
    return t.startsWith(words[0], at) ? 1 : t.includes(` ${words[0]}`) ? 0.6 : 0.3;
  }

  function pick(v: string) {
    value = v;
    open = false;
    onchange?.(v);
  }
</script>

{#if name}<input type="hidden" {name} {value} />{/if}
<Popover.Root bind:open onOpenChangeComplete={(o) => !o && onclose?.()}>
  {#if !anchor}<Popover.Trigger
    {id}
    class={cn(
      "border-input dark:bg-input/30 dark:hover:bg-input/50 focus-visible:border-ring focus-visible:ring-ring/50 flex h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap outline-none focus-visible:ring-3",
      klass,
    )}
  >
    {@render lead?.()}
    <span class={cn("flex-1 truncate text-left", (!selected || value === "") && "text-muted-foreground")}>{selected?.label ?? placeholder}</span>
    <ChevronDownIcon class="text-muted-foreground size-4 shrink-0" />
  </Popover.Trigger>{/if}
  <Popover.Content
    class={cn("max-h-(--bits-popover-content-available-height) w-(--bits-popover-anchor-width) min-w-64 p-0", contentClass)}
    align="start"
    customAnchor={anchor}
    onCloseAutoFocus={(e) => anchor && e.preventDefault()}
    collisionPadding={8}
  >
    <Command.Root disableInitialScroll filter={match}>
      <Command.Input placeholder={searchPlaceholder} />
      <Command.List class="max-h-104">
        <Command.Empty>Nothing found</Command.Empty>
        {#each groups as g, gi (gi)}
          <Command.Group heading={g.name}>
            {#each g.items as o (o.value)}
              <Command.Item value={`${o.label} ${o.group ?? ""} ${o.value} ${o.hint ?? ""}`} data-checked={o.value === value} onSelect={() => pick(o.value)}>
                {#if o.hint}
                  <span class="w-10 shrink-0">{o.label}</span>
                  <span class="text-muted-foreground min-w-0 flex-1 truncate">{o.hint}</span>
                {:else}
                  <span class="min-w-0 flex-1 truncate">{o.label}</span>
                {/if}
              </Command.Item>
            {/each}
          </Command.Group>
        {/each}
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>
