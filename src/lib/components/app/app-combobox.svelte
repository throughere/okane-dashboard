<script lang="ts">
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { untrack, type Snippet } from "svelte";
  import { sameName } from "#lib/bank/accounts.ts";
  import { bestFirst } from "#lib/options.ts";
  import { cn } from "#lib/utils.ts";
  import type { Option } from "./app-select.svelte";

  let {
    options: known,
    value = $bindable(""),
    add,
    made = $bindable(""),
    name,
    placeholder = "Choose",
    searchPlaceholder = "Search",
    onchange,
    class: klass = "",
    id,
    label,
    lead,
    contentClass = "",
    anchor,
    onclose,
  }: {
    options: Option[];
    value?: string;
    add?: string;
    made?: string;
    name?: string;
    placeholder?: string;
    searchPlaceholder?: string;
    onchange?: (v: string) => void;
    class?: string;
    id?: string;
    label?: string;
    lead?: Snippet;
    contentClass?: string;
    anchor?: HTMLElement;
    onclose?: () => void;
  } = $props();

  let open = $state(!!untrack(() => anchor));
  let list = $state<HTMLElement | null>(null);
  let trigger = $state<HTMLElement | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let query = $state("");
  let naming = $state(false);
  const STEP = 200;
  let drawn = $state(STEP);
  $effect(() => {
    if (open) return;
    query = "";
    naming = false;
    drawn = STEP;
  });
  $effect(() => {
    const el = list;
    if (!el) return;
    const frame = requestAnimationFrame(() => {
      if (el.closest("[data-side=top]")) el.style.minHeight = `min(${el.clientHeight}px, calc(var(--bits-popover-content-available-height) - 6.5rem))`;
      const item = el.querySelector("[data-checked=true]");
      if (item) el.scrollTop += item.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 2;
    });
    return () => cancelAnimationFrame(frame);
  });
  const options = $derived(made && !known.some((o) => o.value === made) ? [...known, { value: made, label: made }] : known);
  const selected = $derived(options.find((o) => o.value === value));
  const typed = $derived(query.trim().replace(/\s+/g, " "));
  const taken = $derived(options.find((o) => sameName(o.value, typed) || sameName(o.label, typed)));
  const groups = $derived.by(() => {
    const by = new Map<string | undefined, Option[]>();
    for (const o of bestFirst(options, query).slice(0, drawn)) by.set(o.group, [...(by.get(o.group) ?? []), o]);
    return [...by].map(([name, items]) => ({ name, items }));
  });

  function more(el: HTMLElement) {
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 600 && drawn < options.length) drawn += STEP;
  }

  function pick(v: string) {
    if (v !== made) made = "";
    value = v;
    open = false;
    onchange?.(v);
  }

  function create() {
    if (!typed) {
      naming = true;
      input?.focus();
      return;
    }
    if (!taken) made = typed;
    pick(taken?.value ?? typed);
  }
</script>

<svelte:window onresize={() => open && trigger?.scrollIntoView({ block: "nearest" })} />

{#if name}<input type="hidden" {name} {value} />{/if}
<Popover.Root bind:open onOpenChangeComplete={(o) => !o && onclose?.()}>
  {#if !anchor}<Popover.Trigger
    bind:ref={trigger}
    {id}
    role="combobox"
    aria-label={label}
    class={cn(
      "border-input dark:bg-input/30 dark:hover:bg-input/50 focus-visible:border-ring focus-visible:ring-ring aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:ring-3 flex h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-md border bg-transparent pr-2 pl-2.5 text-sm whitespace-nowrap outline-none focus-visible:ring-1",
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
    <Command.Root value={selected ? `=${selected.value}` : ""} disableInitialScroll shouldFilter={false} class={naming ? "[&_[data-slot=input-group-addon]]:hidden" : ""}>
      <Command.Input placeholder={naming ? "Name" : searchPlaceholder} bind:value={query} bind:ref={input} />
      {#if !naming}
        <Command.List class="max-h-104" bind:ref={list} onscroll={(e: Event & { currentTarget: HTMLElement }) => more(e.currentTarget)}>
          {#each groups as g (g.name)}
            <Command.Group heading={g.name}>
              {#each g.items as o (o.value)}
                <Command.Item value="={o.value}" data-checked={o.value === value} onSelect={() => pick(o.value)}>
                  {#if o.hint}
                    <span class="w-10 shrink-0">{o.label}</span>
                    <span class="text-muted-foreground min-w-0 flex-1 truncate">{o.hint}</span>
                  {:else}
                    <span class="min-w-0 flex-1 truncate">{o.label}</span>
                  {/if}
                </Command.Item>
              {/each}
            </Command.Group>
          {:else}
            {#if !add}<p class="text-muted-foreground py-6 text-center text-sm">Nothing found</p>{/if}
          {/each}
        </Command.List>
      {/if}
      {#if add && (naming || !typed || !taken)}
        <div class="-mx-1 p-1 {!naming && groups.length ? 'border-t [@media(max-height:26rem)]:hidden' : ''}">
          <Command.Item value="+{add}" onSelect={create}>
            <PlusIcon /><span class="min-w-0 truncate">{add}{typed ? ` “${typed}”` : ""}</span>
          </Command.Item>
        </div>
      {/if}
    </Command.Root>
  </Popover.Content>
</Popover.Root>
