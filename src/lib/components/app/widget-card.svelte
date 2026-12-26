<script lang="ts" module>
  export type CardAction = "duplicate" | "setWidth" | "moveTo" | "copyTo" | "remove";
</script>

<script lang="ts">
  import WidgetBody from "./widget-body.svelte";
  import Money from "./money.svelte";
  import ChangeChip from "./change-chip.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import XIcon from "@lucide/svelte/icons/x";
  import FilterIcon from "@lucide/svelte/icons/funnel";
  import WidthIcon from "@lucide/svelte/icons/move-horizontal";
  import GripIcon from "@lucide/svelte/icons/grip-vertical";
  import UpIcon from "@lucide/svelte/icons/arrow-up-left";
  import DownIcon from "@lucide/svelte/icons/arrow-down-right";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import MoveIcon from "@lucide/svelte/icons/folder-output";
  import ShareIcon from "@lucide/svelte/icons/layers";
  import { onMount } from "svelte";
  import { change, pickMetric } from "#lib/stat.ts";
  import { WIDTHS } from "#lib/catalog.ts";
  import type { WidgetData } from "#lib/engine/widgets.ts";

  let {
    name,
    data,
    chart,
    metric,
    group = "category",
    labels = false,
    single = false,
    cumulative = false,
    groupLabel,
    valueLabel,
    pinned = false,
    width = 6,
    shared = 1,
    filterNote = "",
    boards = [],
    editHref,
    drillHref,
    ondragstart,
    ondragend,
    onmove,
    onaction,
  }: {
    name: string;
    data: WidgetData;
    chart: string;
    metric: string;
    group?: string;
    labels?: boolean;
    single?: boolean;
    cumulative?: boolean;
    groupLabel?: string;
    valueLabel?: string;
    pinned?: boolean;
    width?: number;
    shared?: number;
    filterNote?: string;
    boards?: { id: string; name: string }[];
    editHref: string;
    drillHref: (key: string | null) => string | undefined;
    ondragstart?: (e: DragEvent) => void;
    ondragend?: () => void;
    onmove?: (delta: -1 | 1) => void;
    onaction?: (action: CardAction, fields?: { w?: number; dashboardId?: string }) => void;
  } = $props();

  const total = $derived(data.totals ? pickMetric(data.totals, metric) : null);
  const totalWord = $derived(metric === "balance" ? "now" : metric === "count" ? "transactions" : "total");

  const delta = $derived(chart === "stat" ? change(data, metric) : null);

  const btn = "size-6";

  let coarse = $state(false);
  onMount(() => {
    coarse = matchMedia("(pointer: coarse)").matches;
  });
  let panelOpen = $state(false);

  function act(a: CardAction, f: { w?: number; dashboardId?: string } = {}) {
    panelOpen = false;
    onaction?.(a, f);
  }
</script>

{#snippet info(cls: string)}
  <div class="text-muted-foreground grid gap-1.5 text-xs {cls}">
    {#if filterNote}<span class="flex gap-2"><FilterIcon class="mt-0.5 size-3 shrink-0" />{filterNote}</span>{/if}
    {#if shared > 1}<span class="flex gap-2"><ShareIcon class="mt-0.5 size-3 shrink-0" />On {shared} dashboards — edits change all of them</span>{/if}
  </div>
{/snippet}

{#snippet menu()}
  {#if coarse}
    {@const row = "hover:bg-muted active:bg-muted flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm [&_svg]:size-4 [&_svg]:shrink-0"}
    <Button variant="ghost" size="icon" class="text-muted-foreground hover:text-foreground {btn} rounded-md" aria-label="Widget menu" onclick={() => (panelOpen = true)}>
      <MoreIcon class="size-4" />
    </Button>
    <Dialog.Root bind:open={panelOpen}>
      <Dialog.Content class="max-h-[85svh] gap-0 overflow-y-auto p-0 sm:max-w-sm">
        <Dialog.Header class="border-b px-4 py-3 text-left">
          <Dialog.Title class="truncate pr-8 text-sm">{name}</Dialog.Title>
        </Dialog.Header>
        {#if filterNote || shared > 1}{@render info("border-b px-4 py-3")}{/if}
        <div class="grid p-1.5">
          <a href={editHref} class={row}><PencilIcon class="text-muted-foreground" />Edit</a>
          <button type="button" class={row} onclick={() => act("duplicate")}><CopyIcon class="text-muted-foreground" />Duplicate</button>
          {#if onmove}
            <button type="button" class={row} onclick={() => { panelOpen = false; onmove(-1); }}><UpIcon class="text-muted-foreground" />Move earlier</button>
            <button type="button" class={row} onclick={() => { panelOpen = false; onmove(1); }}><DownIcon class="text-muted-foreground" />Move later</button>
          {/if}
        </div>
        <div class="grid gap-2 border-t px-4 py-3">
          <span class="text-muted-foreground text-xs">Width on a computer</span>
          <div class="bg-muted grid grid-cols-5 gap-0.5 rounded-md p-0.5" role="radiogroup" aria-label="Width">
            {#each WIDTHS as o (o.w)}
              <button
                type="button"
                role="radio"
                aria-checked={o.w === width}
                class="h-8 rounded-[0.3125rem] text-xs font-medium {o.w === width ? 'bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'text-muted-foreground'}"
                onclick={() => act("setWidth", { w: o.w })}
              >{o.short}</button>
            {/each}
          </div>
        </div>
        {#if boards.length}
          <div class="grid border-t p-1.5">
            <span class="text-muted-foreground px-2.5 pt-1.5 pb-1 text-xs">Move to</span>
            {#each boards as b (b.id)}
              <button type="button" class={row} onclick={() => act("moveTo", { dashboardId: b.id })}><MoveIcon class="text-muted-foreground" />{b.name}</button>
            {/each}
            <span class="text-muted-foreground px-2.5 pt-2.5 pb-1 text-xs">Also show on</span>
            {#each boards as b (b.id)}
              <button type="button" class={row} onclick={() => act("copyTo", { dashboardId: b.id })}><ShareIcon class="text-muted-foreground" />{b.name}</button>
            {/each}
          </div>
        {/if}
        <div class="grid border-t p-1.5">
          <button type="button" class="{row} text-destructive" onclick={() => act("remove")}><XIcon />Remove from dashboard</button>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  {:else}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="icon" class="text-muted-foreground hover:text-foreground {btn} rounded-md" aria-label="Widget menu">
            <MoreIcon class="size-4" />
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="w-60">
        {#if filterNote || shared > 1}
          {@render info("px-2 py-1.5")}
          <DropdownMenu.Separator />
        {/if}
        <DropdownMenu.Item>
          {#snippet child({ props })}
            <a href={editHref} {...props}><PencilIcon />Edit</a>
          {/snippet}
        </DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => act("duplicate")}><CopyIcon />Duplicate</DropdownMenu.Item>
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger><WidthIcon class="text-muted-foreground size-4" />Width</DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent class="w-40">
            {#each WIDTHS as o (o.w)}
              <DropdownMenu.Item onSelect={() => act("setWidth", { w: o.w })}>
                <span class="flex-1">{o.label}</span>{#if o.w === width}<CheckIcon class="size-4" />{/if}
              </DropdownMenu.Item>
            {/each}
          </DropdownMenu.SubContent>
        </DropdownMenu.Sub>
        {#if onmove}
          <DropdownMenu.Item onSelect={() => onmove(-1)}><UpIcon />Move earlier</DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => onmove(1)}><DownIcon />Move later</DropdownMenu.Item>
        {/if}
        {#if boards.length}
          <DropdownMenu.Separator />
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger><MoveIcon class="text-muted-foreground size-4" />Move to</DropdownMenu.SubTrigger>
            <DropdownMenu.SubContent class="w-48">
              {#each boards as b (b.id)}
                <DropdownMenu.Item onSelect={() => act("moveTo", { dashboardId: b.id })}>{b.name}</DropdownMenu.Item>
              {/each}
            </DropdownMenu.SubContent>
          </DropdownMenu.Sub>
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger><ShareIcon class="text-muted-foreground size-4" />Also show on</DropdownMenu.SubTrigger>
            <DropdownMenu.SubContent class="w-48">
              {#each boards as b (b.id)}
                <DropdownMenu.Item onSelect={() => act("copyTo", { dashboardId: b.id })}>{b.name}</DropdownMenu.Item>
              {/each}
            </DropdownMenu.SubContent>
          </DropdownMenu.Sub>
        {/if}
        <DropdownMenu.Separator />
        <DropdownMenu.Item variant="destructive" onSelect={() => act("remove")}>
          <XIcon />Remove from dashboard
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/if}
{/snippet}

{#snippet grip()}
  {#if ondragstart}
    <span
      draggable="true"
      role="button"
      tabindex="-1"
      aria-label="Drag to move"
      title="Drag to move"
      class="text-muted-foreground hover:text-foreground hover:bg-muted hidden {btn} cursor-grab place-items-center rounded-md active:cursor-grabbing lg:pointer-fine:grid"
      {ondragstart}
      {ondragend}
    >
      <GripIcon class="pointer-events-none size-4" />
    </span>
  {/if}
{/snippet}

<section class="bg-card group/panel @container relative flex h-full min-w-0 flex-col rounded-xs border shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-shadow hover:shadow-[0_2px_8px_rgb(0_0_0/0.06)]">
  <div
    class="absolute top-[14px] right-4 z-10 flex h-6 items-center gap-0.5 transition-opacity
      opacity-0 group-hover/panel:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100"
  >
    {@render grip()}
    <a href={editHref} class="text-muted-foreground hover:text-foreground hover:bg-muted grid {btn} place-items-center rounded-md pointer-coarse:hidden @max-xs:hidden" aria-label="Edit" title="Edit">
      <PencilIcon class="size-3.5" />
    </a>
    {@render menu()}
  </div>

  {#if chart === "stat"}
    <header class="flex min-w-0 items-center gap-1.5 px-5 pt-4 pr-[4.5rem] pointer-coarse:pr-11">
      <h2 class="text-muted-foreground min-w-0 truncate text-[0.9375rem] font-medium">
        {name}{#if pinned}<span class="font-normal">{` · ${data.rangeLabel}`}</span>{/if}
      </h2>
      {#if delta !== null}<span class="inline-flex @max-[14rem]:hidden"><ChangeChip {delta} {metric} /></span>{/if}
    </header>
    <div class="flex min-h-0 min-w-0 flex-1 flex-col px-5 pt-3 pb-4">
      <WidgetBody {data} {chart} {metric} {group} {drillHref} changeInline={false} />
    </div>
  {:else}
    <header class="grid min-w-0 gap-1 px-5 pt-4 pr-24 pb-4 pointer-coarse:pr-11">
      <h2 class="truncate text-sm leading-5 font-semibold tracking-[-0.01em]">{name}</h2>
      <p class="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
        {#if chart !== "table" && total !== null}
          {@const totalHref = drillHref(null)}
          <svelte:element this={totalHref ? "a" : "span"} href={totalHref} class="truncate {totalHref ? 'hover:underline' : ''}">
            {#if metric === "count"}<span class="num text-foreground font-medium">{total.toLocaleString("en-GB")}</span>
            {:else}<Money value={total} currency={data.currency} tone={metric === "balance" ? "plain" : "auto"} class="!text-xs font-medium" />{/if}
            {totalWord}
          </svelte:element>
        {/if}
        {#if pinned}
          {#if chart !== "table" && total !== null}<span aria-hidden="true">·</span>{/if}
          <span class="shrink-0">{data.rangeLabel}</span>
        {/if}
      </p>
    </header>
    <div class="flex min-h-0 min-w-0 flex-1 flex-col px-5 pb-5">
      <WidgetBody {data} {chart} {metric} {group} {drillHref} showValues={labels} {single} {cumulative} {groupLabel} {valueLabel} />
    </div>
  {/if}
</section>
