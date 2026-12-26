<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.ts";

  const MOST = 366;

  let { id, value, onchange }: { id: string; value: number; onchange: (days: string) => void } = $props();

  function read(el: HTMLInputElement) {
    if (!el.validity.badInput) return Math.max(-MOST, Math.min(MOST, Math.trunc(Number(el.value)) || 0));
    el.value = "";
    return value;
  }
</script>

<Input
  {id}
  type="number"
  step="1"
  value={String(value)}
  onchange={(e) => onchange((e.currentTarget.value = String(read(e.currentTarget))))}
  class="num text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
/>
