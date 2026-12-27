<script lang="ts">
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { Calendar } from "#lib/components/ui/calendar/index.ts";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import { parseDate, type DateValue } from "@internationalized/date";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { cn } from "#lib/utils.ts";

  let {
    value = $bindable(""),
    name,
    placeholder = "Choose",
    class: klass = "",
    id,
    onchange,
  }: {
    value?: string;
    name?: string;
    placeholder?: string;
    class?: string;
    id?: string;
    onchange?: (v: string) => void;
  } = $props();

  let open = $state(false);
  let box = $state<HTMLElement | null>(null);
  const parsed = $derived.by(() => {
    try { return value ? parseDate(value) : undefined; } catch { return undefined; }
  });
  const label = $derived(parsed ? showDay(parsed.toString()) : "");

  function focusDay(e: Event) {
    e.preventDefault();
    if (matchMedia("(pointer: coarse)").matches) return;
    requestAnimationFrame(() => box?.querySelector<HTMLElement>('[data-bits-day][tabindex="0"]')?.focus({ preventScroll: true }));
  }

  function pick(d: DateValue | undefined) {
    open = false;
    if (!d) return;
    value = d.toString();
    onchange?.(value);
  }
</script>

{#if name}<input type="hidden" {name} {value} />{/if}
<Popover.Root bind:open>
  <Popover.Trigger
    {id}
    role="combobox"
    class={cn(
      "border-input dark:bg-input/30 dark:hover:bg-input/50 focus-visible:border-ring focus-visible:ring-ring flex h-8 w-full min-w-0 items-center gap-2 rounded-md border bg-transparent px-2.5 text-sm whitespace-nowrap outline-none focus-visible:ring-1",
      klass,
    )}
  >
    <CalendarIcon class="text-muted-foreground size-4 shrink-0 max-[24rem]:hidden" />
    <span class={cn("num truncate", !label && "text-muted-foreground")}>{label || placeholder}</span>
  </Popover.Trigger>
  <Popover.Content bind:ref={box} class="max-h-(--bits-popover-content-available-height) w-auto overflow-y-auto overscroll-contain p-0" align="start" onOpenAutoFocus={focusDay}>
    <Calendar type="single" value={parsed} onValueChange={pick} locale="en-GB" weekStartsOn={db.weekStart} captionLayout="dropdown" class="max-sm:[--cell-size:min(2.5rem,calc((100vw-3rem)/7))] pointer-coarse:sm:[--cell-size:--spacing(9)] low:[--cell-size:--spacing(7)]" />
  </Popover.Content>
</Popover.Root>
