<script lang="ts">
  import AppCombobox from "./app-combobox.svelte";
  import { countryOptions } from "#lib/countries.ts";

  let { value, id, onchange }: { value: string; id: string; onchange: (v: string) => void } = $props();

  const options = countryOptions();
</script>

<AppCombobox {options} {value} {id} {onchange} />
