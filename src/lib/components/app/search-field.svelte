<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import SearchIcon from "@lucide/svelte/icons/search";
  import XIcon from "@lucide/svelte/icons/x";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { cn } from "#lib/utils.ts";

  let {
    value = $bindable(""),
    label,
    class: klass = "",
    ...rest
  }: { value?: string; label: string } & Pick<HTMLInputAttributes, "class" | "placeholder" | "onfocus" | "onblur"> = $props();

  let input = $state<HTMLInputElement | null>(null);

  function clear() {
    value = "";
    input?.focus();
  }
</script>

<div class={cn("relative min-w-24 flex-1 sm:w-56 sm:flex-none", klass)}>
  <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
  <Input bind:ref={input} bind:value placeholder="Search" aria-label={label} autocomplete="off" class="pl-8 {value ? 'pr-8' : 'pr-0'}" {...rest} />
  {#if value}
    <button type="button" class="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 grid w-8 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset pointer-coarse:w-9" aria-label="Clear search" onclick={clear}>
      <XIcon class="size-3.5" />
    </button>
  {/if}
</div>
