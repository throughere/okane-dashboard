<script lang="ts">
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { Calendar } from "#lib/components/ui/calendar/index.ts";
  import CalendarIcon from "@lucide/svelte/icons/calendar";
  import { parseDate, type DateValue } from "@internationalized/date";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { cn } from "#lib/utils.ts";

  let {
    value = $bindable(""),
    name,
    placeholder = "Pick a date",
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
  const parsed = $derived.by(() => {
    try { return value ? parseDate(value) : undefined; } catch { return undefined; }
  });
  const label = $derived(parsed ? showDay(parsed.toString()) : "");

  function pick(d: DateValue | undefined) {
    if (!d) return;
    value = d.toString();
    open = false;
    onchange?.(value);
  }
</script>

{#if name}<input type="hidden" {name} {value} />{/if}
<Popover.Root bind:open>
  <Popover.Trigger
    {id}
    class={cn(
      "border-input dark:bg-input/30 dark:hover:bg-input/50 focus-visible:border-ring focus-visible:ring-ring/50 flex h-8 w-full min-w-0 items-center gap-2 rounded-lg border bg-transparent px-2.5 text-sm whitespace-nowrap outline-none focus-visible:ring-3",
      klass,
    )}
  >
    <CalendarIcon class="text-muted-foreground size-4 shrink-0" />
    <span class={cn("num truncate", !label && "text-muted-foreground")}>{label || placeholder}</span>
  </Popover.Trigger>
  <Popover.Content class="w-auto p-0" align="start">
    <Calendar type="single" value={parsed} onValueChange={pick} locale="en-GB" weekStartsOn={1} captionLayout="dropdown" initialFocus />
  </Popover.Content>
</Popover.Root>
