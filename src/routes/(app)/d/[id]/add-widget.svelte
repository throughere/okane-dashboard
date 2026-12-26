<script lang="ts">
  import { Command as CommandPrimitive } from "bits-ui";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import Popup from "#lib/components/app/popup.svelte";
  import { chartIcon } from "#lib/components/app/chart-icons.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { bestFirst } from "#lib/options.ts";

  let {
    board,
    widgets,
    onadd,
    open = $bindable(false),
    class: klass = "",
  }: {
    board: string;
    widgets: { id: string; name: string; chart: string }[];
    onadd: (widgetId: string) => void;
    open?: boolean;
    class?: string;
  } = $props();

  const phone = new IsMobile(640);
  const href = $derived(hashHref("/r/new", { on: board }));
  let query = $state("");
  const shown = $derived(bestFirst(widgets.map((w) => ({ ...w, label: w.name })), query));

  function add(id: string) {
    open = false;
    onadd(id);
  }

  const ROW = "data-selected:bg-muted flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none max-sm:min-h-11 max-sm:px-3 [&_svg]:size-4 [&_svg]:shrink-0";
</script>

{#snippet button(props: Record<string, unknown>)}
  <Button {...props} class="gap-1.5 {klass}"><PlusIcon class="size-4" />Widget</Button>
{/snippet}

{#snippet list()}
  <Command.Root shouldFilter={false} tabindex={0} class="min-h-0 outline-none">
    {#if widgets.length > 8}<Command.Input placeholder="Search" bind:value={query} />{/if}
    <Command.List class="max-h-[min(28rem,65dvh)] min-h-0 p-1">
      {#if !query.trim()}
        <CommandPrimitive.LinkItem {href} value="new" class={ROW}><PlusIcon />New widget</CommandPrimitive.LinkItem>
        <div class="bg-border -mx-1 my-1 h-px"></div>
        <p class="text-muted-foreground px-2 pt-1.5 pb-1 text-xs max-sm:px-3">Your widgets</p>
      {:else if !shown.length}
        <p class="text-muted-foreground py-6 text-center text-sm">Nothing found</p>
      {/if}
      {#each shown as w (w.id)}
        {@const Icon = chartIcon(w.chart)}
        <CommandPrimitive.Item value={w.id} class={ROW} onSelect={() => add(w.id)}>
          <Icon class="text-muted-foreground" /><span class="min-w-0 truncate" title={w.name}>{w.name}</span>
        </CommandPrimitive.Item>
      {/each}
    </Command.List>
  </Command.Root>
{/snippet}

{#if !widgets.length}
  {@render button({ href })}
{:else if phone.current}
  {@render button({ onclick: () => (open = true) })}
  <Popup bind:open title="Add widget" flush onclosed={() => (query = "")}>{@render list()}</Popup>
{:else}
  <Popover.Root bind:open onOpenChangeComplete={(o) => !o && (query = "")}>
    <Popover.Trigger>
      {#snippet child({ props })}{@render button(props)}{/snippet}
    </Popover.Trigger>
    <Popover.Content align="end" collisionPadding={8} class="max-h-(--bits-popover-content-available-height) w-80 gap-0 overflow-hidden p-0">{@render list()}</Popover.Content>
  </Popover.Root>
{/if}
