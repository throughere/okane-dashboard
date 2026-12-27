<script lang="ts" generics="T extends string">
  import type { Component } from "svelte";
  import { radioKeys } from "#lib/client/radio-keys.ts";
  import { formatNumber } from "#lib/numbers.ts";

  let {
    label,
    items,
    value = $bindable(),
    onchange,
    size = "sm",
    full = false,
  }: {
    label: string;
    items: { value: T; label: string; count?: number; icon?: Component<{ class?: string }> }[];
    value: T;
    onchange?: (v: T) => void;
    size?: "sm" | "xs" | "fit";
    full?: boolean;
  } = $props();

  const pad = $derived(
    { xs: "h-6 px-2 text-xs pointer-coarse:h-9 pointer-coarse:min-w-9", sm: full ? "h-9 px-1 text-[0.9375rem] sm:not-pointer-coarse:h-7" : "h-7 px-2.5 text-[0.9375rem] pointer-coarse:h-8 in-data-[slot=dialog-content]:pointer-coarse:h-9", fit: "h-8 flex-auto px-1 text-xs sm:h-7 sm:flex-none sm:px-2.5 sm:text-[0.9375rem]" }[size],
  );
  const at = $derived(Math.max(0, items.findIndex((i) => i.value === value)));

  function pick(v: T) {
    value = v;
    onchange?.(v);
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="bg-muted items-center rounded-md p-0.5 {full ? 'grid w-full auto-cols-fr grid-flow-col' : size === 'fit' ? 'flex flex-wrap sm:justify-self-start' : 'inline-flex shrink-0'}" role="radiogroup" aria-label={label} onkeydown={radioKeys}>
  {#each items as item, i (item.value)}
    <button
      type="button"
      role="radio"
      aria-checked={value === item.value}
      aria-label={item.icon && item.label}
      title={item.icon && item.label}
      tabindex={i === at ? 0 : -1}
      class="rounded-sm font-medium whitespace-nowrap transition-colors {pad} {value === item.value
        ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-[oklch(0.3_0.01_265)]'
        : 'text-muted-foreground hover:text-foreground'}"
      onclick={() => pick(item.value)}
    >
      {#if item.icon}<item.icon class="size-4" />{:else}{item.label}{/if}{#if item.count != null}<span class="text-muted-foreground num ml-1.5 text-xs">{formatNumber(item.count)}</span>{/if}
    </button>
  {/each}
</div>
