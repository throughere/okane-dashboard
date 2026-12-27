<script lang="ts" module>
  export type Pick = { range: string } | { from: string; to: string };
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { showDay, showRange } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import FilterButton from "#lib/components/app/filter-button.svelte";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import Popup from "#lib/components/app/popup.svelte";
  import { RangeCalendar } from "#lib/components/ui/range-calendar/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import ChevronIcon from "@lucide/svelte/icons/chevron-down";
  import CheckIcon from "@lucide/svelte/icons/check";
  import PrevIcon from "@lucide/svelte/icons/chevron-left";
  import NextIcon from "@lucide/svelte/icons/chevron-right";
  import { parseDate, today, getLocalTimeZone, type DateValue } from "@internationalized/date";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { RANGE_PRESETS } from "#lib/catalog.ts";

  let {
    value,
    from: fromIso = "",
    to: toIso = "",
    label,
    onpick,
    phoneButton = false,
    full = false,
    onclear,
    open = $bindable(false),
  }: {
    value: string;
    from?: string;
    to?: string;
    label: string;
    onpick: (p: Pick) => void;
    phoneButton?: boolean;
    full?: boolean;
    onclear?: () => void;
    open?: boolean;
  } = $props();

  const mobile = new IsMobile();
  const phone = new IsMobile(640);
  let picked = $state<{ start: DateValue | undefined; end: DateValue | undefined }>({ start: undefined, end: undefined });
  let shown = $state<DateValue>(today(getLocalTimeZone()).subtract({ months: untrack(() => mobile.current) ? 0 : 1 }));
  $effect(() => {
    if (!open) return;
    const own = value === "custom" && fromIso && toIso;
    picked = own ? { start: parseDate(fromIso), end: parseDate(toIso) } : { start: undefined, end: undefined };
    if (own) shown = parseDate(fromIso);
  });
  const text = $derived(value === "custom" && fromIso && toIso ? showRange(fromIso, toIso) : label);

  function preset(v: string) {
    open = false;
    if (v !== value) onpick({ range: v });
  }
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let button = $state<HTMLElement | null>(null);
  const now = new Date();
  const thisYear = now.getFullYear();
  let monthYear = $state(thisYear);
  $effect(() => {
    if (open) monthYear = /^m:(\d{4})/.exec(value) ? Number(value.slice(2, 6)) : thisYear;
  });
  const monthKey = (m: number) => `m:${monthYear}-${String(m + 1).padStart(2, "0")}`;
  const future = (m: number) => monthYear > thisYear || (monthYear === thisYear && m > now.getMonth());

  function apply() {
    if (!picked.start || !picked.end) return;
    open = false;
    onpick({ from: picked.start.toString(), to: picked.end.toString() });
  }
</script>

{#snippet body()}
  <div class="flex w-48 shrink-0 flex-col border-r max-sm:w-full max-sm:border-r-0 max-sm:border-b">
    <ul class="grid content-start gap-0.5 p-1.5 max-sm:grid-cols-2">
      {#each RANGE_PRESETS as p (p.value)}
        <li>
          <button
            type="button"
            class="hover:bg-accent flex h-8 w-full items-center justify-between rounded-md touch:h-10 px-2.5 text-left text-sm {p.value === value ? 'bg-accent font-medium' : ''}"
            onclick={() => preset(p.value)}
          >
            {p.label}
            {#if p.value === value}<CheckIcon class="size-4 max-sm:hidden" />{/if}
          </button>
        </li>
      {/each}
    </ul>
    <div class="grid gap-1 border-t p-1.5">
      <div class="flex items-center justify-between px-1">
        <button type="button" class="text-muted-foreground hover:text-foreground hover:bg-accent grid size-8 place-items-center rounded-md touch:size-10" aria-label="Previous year" onclick={() => monthYear--}>
          <PrevIcon class="size-4" />
        </button>
        <span class="num text-sm font-medium">{monthYear}</span>
        <button type="button" class="text-muted-foreground hover:text-foreground hover:bg-accent grid size-8 place-items-center rounded-md touch:size-10 disabled:opacity-30" aria-label="Next year" disabled={monthYear >= thisYear} onclick={() => monthYear++}>
          <NextIcon class="size-4" />
        </button>
      </div>
      <div class="grid grid-cols-4 gap-0.5 max-sm:grid-cols-6">
        {#each MON as m, i (m)}
          {@const on = value === monthKey(i)}
          <button
            type="button"
            disabled={future(i)}
            aria-pressed={on}
            aria-label="{m} {monthYear}"
            class="h-8 rounded-md text-sm touch:h-10 disabled:opacity-30 {on ? 'bg-primary text-primary-foreground font-medium' : 'hover:bg-accent'}"
            onclick={() => preset(monthKey(i))}
          >{m}</button>
        {/each}
      </div>
    </div>
  </div>
  <div class="flex flex-col">
    <RangeCalendar
      bind:value={picked}
      bind:placeholder={shown}
      numberOfMonths={mobile.current ? 1 : 2}
      locale="en-GB"
      weekStartsOn={db.weekStart}
      maxValue={today(getLocalTimeZone())}
      class="mx-auto bg-transparent max-sm:[--cell-size:min(2.75rem,calc((100vw-3.5rem)/7))] pointer-coarse:sm:[--cell-size:--spacing(9)]"
    />
    <div class="bg-popover sticky bottom-0 z-30 mt-auto flex items-center justify-between gap-3 border-t px-3 py-2.5">
      <span class="text-muted-foreground num text-xs">
        {#if picked.start && picked.end}{showRange(picked.start.toString(), picked.end.toString())}{:else if picked.start}{showDay(picked.start.toString())} – …{:else}Choose two days{/if}
      </span>
      <Button class="pointer-coarse:h-9" disabled={!picked.start || !picked.end} onclick={apply}>Apply</Button>
    </div>
  </div>
{/snippet}

{#snippet trigger(props: Record<string, unknown>)}
  {#if onclear}
    <FilterButton bind:ref={button} {props} label={text} {full} active={value !== "all"} name="period" {onclear}>
      {#snippet lead()}<CalendarIcon class="text-muted-foreground size-4 shrink-0" />{/snippet}
    </FilterButton>
  {:else}
    <Button {...props} variant="outline" class="border-input min-w-0 shrink gap-2 bg-transparent font-normal max-sm:gap-1.5 max-sm:px-2">
      <CalendarIcon class="text-muted-foreground size-4 max-lg:hidden" />
      <span class="truncate">{text}</span>
      <ChevronIcon class="text-muted-foreground size-4" />
    </Button>
  {/if}
{/snippet}

{#if phone.current}
  {#if phoneButton}{@render trigger({ onclick: () => (open = true), "aria-haspopup": "dialog", "aria-expanded": open, "data-slot": "popover-trigger" })}{/if}
  <Popup bind:open title="Period" flush>{@render body()}</Popup>
{:else}
  <Popover.Root bind:open>
    <Popover.Trigger>
      {#snippet child({ props })}{@render trigger(props)}{/snippet}
    </Popover.Trigger>
    <Popover.Content
      aria-label="Period"
      customAnchor={button}
      class="flex w-auto max-w-[calc(100vw-1rem)] max-h-(--bits-popover-content-available-height) flex-row gap-0 overflow-x-hidden overflow-y-auto p-0"
      align="start"
      collisionPadding={8}
      onInteractOutside={(e) => {
        const t = e.target as Element | null;
        if (!t?.isConnected || t.closest("[data-slot=popover-content]")) e.preventDefault();
      }}
    >
      {@render body()}
    </Popover.Content>
  </Popover.Root>
{/if}
