<script lang="ts">
  import type { Snippet } from "svelte";
  import AppCombobox from "./app-combobox.svelte";
  import type { Option } from "./app-select.svelte";
  import { currencyOptions } from "#lib/currency.ts";

  let {
    value = $bindable(""),
    pinned = [],
    exclude = [],
    extra = [],
    name,
    id,
    class: klass = "",
    lead,
    onchange,
  }: {
    value?: string;
    pinned?: readonly number[];
    exclude?: readonly number[];
    extra?: Option[];
    name?: string;
    id?: string;
    class?: string;
    lead?: Snippet;
    onchange?: (v: string) => void;
  } = $props();

  const options = $derived<Option[]>([...extra, ...currencyOptions(pinned, exclude)]);
</script>

<AppCombobox {options} bind:value {name} {id} label={id ? undefined : "Currency"} class={klass} contentClass="min-w-[min(22rem,calc(100vw-2rem))]" {lead} {onchange} placeholder="Currency" searchPlaceholder="Search" />
