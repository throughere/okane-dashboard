<script lang="ts">
  import type { Snippet } from "svelte";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import XIcon from "@lucide/svelte/icons/x";

  let {
    props,
    label,
    name,
    active,
    hint,
    full = false,
    lead,
    onclear,
  }: {
    props: Record<string, unknown>;
    label: string;
    name: string;
    active: boolean;
    hint?: string;
    full?: boolean;
    lead?: Snippet;
    onclear: () => void;
  } = $props();

  const FOCUS = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
</script>

<div
  class="flex h-8 min-w-0 items-center rounded-lg border text-[0.9375rem] transition-colors {full ? 'w-full' : 'max-w-52 shrink-0'} {active
    ? 'border-ring bg-accent'
    : 'border-input dark:bg-input/30 hover:bg-muted dark:hover:bg-input/50'}"
>
  <button {...props} type="button" title={hint} class="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg text-left whitespace-nowrap {active ? 'pr-1' : 'pr-2'} pl-2.5 {FOCUS}">
    {@render lead?.()}
    <span class="num min-w-0 flex-1 truncate {active ? 'font-medium' : ''}">{label}</span>
    {#if !active}<ChevronDownIcon class="text-muted-foreground size-3.5 shrink-0" />{/if}
  </button>
  {#if active}
    <button type="button" class="text-muted-foreground hover:text-foreground grid h-full w-7 shrink-0 place-items-center rounded-lg {FOCUS}" aria-label="Clear {name}" title="Clear {name}" onclick={onclear}>
      <XIcon class="size-3.5" />
    </button>
  {/if}
</div>
