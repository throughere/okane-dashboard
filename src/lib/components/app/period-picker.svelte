<script lang="ts" module>
  export type Pick = { range: string } | { from: string; to: string };
</script>

<script lang="ts">
  import { showDay } from "#lib/client/dates.svelte.ts";
  import FilterButton from "#lib/components/app/filter-button.svelte";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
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
  let shown = $state<DateValue>(today(getLocalTimeZone()).subtract({ months: 1 }));
  $effect(() => {
    if (open && value === "custom" && fromIso && toIso) {
      try {
        picked = { start: parseDate(fromIso), end: parseDate(toIso) };
      } catch {
        picked = { start: undefined, end: undefined };
      }
    }
  });
  const fmt = (d: DateValue | undefined) => (d ? showDay(d.toString()) : "");

  function preset(v: string) {
    open = false;
    if (v !== value) onpick({ range: v });
  }
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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
  <div class="flex w-44 shrink-0 flex-col border-r max-sm:w-full max-sm:border-r-0 max-sm:border-b">
    <ul class="grid content-start gap-0.5 p-1.5 max-sm:grid-cols-2">
      {#each RANGE_PRESETS as p (p.value)}
        <li>
          <button
            type="button"
            class="hover:bg-accent flex h-8 w-full items-center justify-between rounded-md px-2.5 text-left text-sm {p.value === value ? 'bg-accent font-medium' : ''}"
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
        <button type="button" class="text-muted-foreground hover:text-foreground hover:bg-accent grid size-7 place-items-center rounded-md" aria-label="Previous year" onclick={() => monthYear--}>
          <PrevIcon class="size-4" />
        </button>
        <span class="num text-sm font-medium">{monthYear}</span>
        <button type="button" class="text-muted-foreground hover:text-foreground hover:bg-accent grid size-7 place-items-center rounded-md disabled:opacity-30" aria-label="Next year" disabled={monthYear >= thisYear} onclick={() => monthYear++}>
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
            class="h-8 rounded-md text-sm disabled:opacity-30 {on ? 'bg-primary text-primary-foreground font-medium' : 'hover:bg-accent'}"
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
      weekStartsOn={1}
      maxValue={today(getLocalTimeZone())}
    />
    <div class="flex items-center justify-between gap-3 border-t px-3 py-2.5">
      <span class="text-muted-foreground num text-xs">
        {#if picked.start}{fmt(picked.start)} – {fmt(picked.end) || "…"}{:else}Pick a start and an end day{/if}
      </span>
      <Button size="sm" disabled={!picked.start || !picked.end} onclick={apply}>Apply</Button>
    </div>
  </div>
{/snippet}

{#snippet trigger(props: Record<string, unknown>)}
  {#if onclear}
    <FilterButton {props} {label} {full} active={value !== "all"} name="period" {onclear}>
      {#snippet lead()}<CalendarIcon class="text-muted-foreground size-4 shrink-0" />{/snippet}
    </FilterButton>
  {:else}
  <Button {...props} variant="outline" size="sm" class="h-8 min-w-0 shrink gap-2 px-2.5 font-normal">
    <CalendarIcon class="text-muted-foreground size-4" />
    <span class="truncate">{label}</span>
    <ChevronIcon class="text-muted-foreground size-3.5" />
  </Button>
  {/if}
{/snippet}

{#if phone.current}
  <Dialog.Root bind:open>
    {#if phoneButton}
      <Dialog.Trigger>
        {#snippet child({ props })}{@render trigger(props)}{/snippet}
      </Dialog.Trigger>
    {/if}
    <Dialog.Content class="max-h-[90svh] gap-0 overflow-y-auto p-0 sm:max-w-md">
      <Dialog.Header class="border-b px-4 py-3 text-left">
        <Dialog.Title class="text-sm">Period</Dialog.Title>
      </Dialog.Header>
      <div class="flex flex-col">{@render body()}</div>
    </Dialog.Content>
  </Dialog.Root>
{:else}
  <Popover.Root bind:open>
    <Popover.Trigger>
      {#snippet child({ props })}{@render trigger(props)}{/snippet}
    </Popover.Trigger>
    <Popover.Content
      class="flex w-auto max-w-[calc(100vw-1rem)] flex-row overflow-hidden p-0 max-sm:max-h-[80svh] max-sm:flex-col max-sm:overflow-y-auto"
      align={onclear ? "start" : "end"}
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
