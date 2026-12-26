<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";

  let { value = $bindable(""), label, class: klass = "" }: { value?: string; label: string; class?: string } = $props();

  let input = $state<HTMLInputElement>();

  function clear() {
    value = "";
    input?.focus();
  }
</script>

<td class="hover:bg-muted/50 relative p-0! {value ? 'bg-accent' : ''}">
  <input
    bind:this={input}
    bind:value
    placeholder="Search"
    aria-label="Search {label}"
    autocomplete="off"
    class="placeholder:text-muted-foreground focus-visible:ring-ring absolute inset-0 h-full w-full bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-inset {klass} {value ? 'pr-8' : ''}"
  />
  {#if value}
    <button type="button" class="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 grid w-8 place-items-center outline-none focus-visible:ring-2 focus-visible:ring-inset" aria-label="Clear {label} search" onclick={clear}>
      <XIcon class="size-3.5" />
    </button>
  {/if}
</td>
