<script lang="ts" generics="T extends string">
  let {
    items,
    value = $bindable(),
    onchange,
    size = "sm",
    full = false,
  }: {
    items: { value: T; label: string }[];
    value: T;
    onchange?: (v: T) => void;
    size?: "sm" | "xs" | "fit";
    full?: boolean;
  } = $props();

  const pad = $derived(
    { xs: "h-6 px-2 text-xs", sm: "h-7 px-2.5 text-[0.9375rem]", fit: "h-8 flex-auto px-1 text-xs sm:h-7 sm:flex-none sm:px-2.5 sm:text-[0.9375rem]" }[size],
  );
</script>

<div class="bg-muted items-center rounded-md p-0.5 {full ? 'grid w-full auto-cols-fr grid-flow-col' : size === 'fit' ? 'flex sm:justify-self-start' : 'inline-flex shrink-0'}" role="radiogroup">
  {#each items as item (item.value)}
    <button
      type="button"
      role="radio"
      aria-checked={value === item.value}
      class="rounded-[0.3125rem] font-medium whitespace-nowrap transition-colors {pad} {value === item.value
        ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-[oklch(0.3_0.01_265)]'
        : 'text-muted-foreground hover:text-foreground'}"
      onclick={() => {
        value = item.value;
        onchange?.(item.value);
      }}
    >
      {item.label}
    </button>
  {/each}
</div>
