<script lang="ts">
  import { untrack } from "svelte";
  import DatePicker from "#lib/components/app/date-picker.svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { deviceNow, localDay, localTime } from "#lib/time.ts";

  let { id, at }: { id: string; at?: string } = $props();

  const start = untrack(() => at);
  let day = $state(start ? localDay(start) : deviceNow().slice(0, 10));
  let time = $state(start ? localTime(start) : deviceNow().slice(11, 16));

  const stamp = $derived.by(() => {
    const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && t ? `${day}T${t[1].padStart(2, "0")}:${t[2]}` : "";
  });
</script>

<div class="grid content-start gap-1.5">
  <Label for={id}>Date and time</Label>
  <input type="hidden" name="date" value={stamp} />
  <div class="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
    <DatePicker {id} bind:value={day} />
    <Input bind:value={time} class="num h-8" placeholder="HH:MM" pattern="[0-2]?[0-9]:[0-5][0-9]" aria-label="Time" />
  </div>
</div>
