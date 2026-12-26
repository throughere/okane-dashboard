<script lang="ts" module>
  export function stamp(day: string, time: string) {
    const t = /^(\d{1,2})[:.]?(\d{2})$/.exec(time.trim());
    return `${day}T${t ? `${t[1].padStart(2, "0")}:${t[2]}` : "?"}`;
  }
</script>

<script lang="ts">
  import DatePicker from "#lib/components/app/date-picker.svelte";
  import Field from "#lib/components/app/field.svelte";
  import { Input } from "#lib/components/ui/input/index.ts";

  let { id, day = $bindable(), time = $bindable() }: { id: string; day: string; time: string } = $props();
</script>

<Field label="Date and time" for={id}>
  <div class="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
    <DatePicker {id} bind:value={day} />
    <Input id="{id}-time" bind:value={time} class="num" placeholder="09:30" aria-label="Time" autocomplete="off" />
  </div>
</Field>
