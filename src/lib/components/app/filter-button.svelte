<script lang="ts">
  import type { Snippet } from "svelte";
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import XIcon from "@lucide/svelte/icons/x";
  import { cn } from "#lib/utils.ts";

  let {
    ref = $bindable(null),
    props,
    label,
    name,
    active,
    hint,
    full = false,
    lead,
    class: klass = "",
    onclear,
  }: {
    ref?: HTMLElement | null;
    props?: Record<string, unknown>;
    label: string;
    name: string;
    active: boolean;
    hint?: string;
    full?: boolean;
    lead?: Snippet;
    class?: string;
    onclear: () => void;
  } = $props();

  const inner = $derived(`flex h-full min-w-0 flex-1 items-center gap-2 rounded-md text-left whitespace-nowrap outline-none pl-2.5 ${active ? "pr-1" : "pr-2"}`);
</script>

{#snippet content()}
  {@render lead?.()}
  <span class="num min-w-0 flex-1 truncate {active ? 'font-medium' : ''}">{label}</span>
  {#if !active}<ChevronDownIcon class="text-muted-foreground size-3.5 shrink-0" />{/if}
{/snippet}

<div
  bind:this={ref}
  data-slot="filter-button"
  class={cn(
    "flex min-w-0 items-center rounded-md border text-[0.9375rem] transition-colors has-[button:first-child:focus-visible]:border-ring has-[button:first-child:focus-visible]:ring-1 has-[button:first-child:focus-visible]:ring-ring",
    full ? "h-10 w-full" : "h-8 max-w-72 shrink-0 pointer-coarse:h-9",
    active ? "border-ring bg-accent" : "border-input dark:bg-input/30 hover:bg-muted dark:hover:bg-input/50",
    klass,
  )}
>
  {#if props}
    <button {...props} type="button" title={hint} class={inner}>{@render content()}</button>
  {:else}
    <span title={hint} class={inner}>{@render content()}</span>
  {/if}
  {#if active}
    <button type="button" class="text-muted-foreground hover:text-foreground grid h-full shrink-0 place-items-center rounded-md {full ? 'w-10' : 'w-7 pointer-coarse:w-9'}" aria-label="Clear {name}" title="Clear {name}" onclick={onclear}>
      <XIcon class="size-3.5" />
    </button>
  {/if}
</div>
