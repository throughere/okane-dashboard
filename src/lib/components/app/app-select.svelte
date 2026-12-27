<script lang="ts" module>
  export type Option = { value: string; label: string; group?: string; hint?: string; bank?: string };
</script>

<script lang="ts">
  import * as Select from "#lib/components/ui/select/index.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import { cn } from "#lib/utils.ts";

  let {
    options,
    value = $bindable(""),
    name,
    placeholder = "Choose",
    onchange,
    class: klass = "",
    id,
    label,
    disabled = false,
  }: {
    options: Option[];
    value?: string;
    name?: string;
    placeholder?: string;
    onchange?: (v: string) => void;
    class?: string;
    id?: string;
    label?: string;
    disabled?: boolean;
  } = $props();

  const selected = $derived(options.find((o) => o.value === value));

  const groups = $derived.by(() => {
    const out: { name: string | undefined; items: Option[] }[] = [];
    for (const o of options) {
      const last = out[out.length - 1];
      if (last && last.name === o.group) last.items.push(o);
      else out.push({ name: o.group, items: [o] });
    }
    return out;
  });
</script>

<Select.Root
  type="single"
  {name}
  {disabled}
  bind:value
  onValueChange={(v) => onchange?.(v)}
  items={options.map((o) => ({ value: o.value, label: o.label }))}
>
  <Select.Trigger {id} aria-label={label && `${label}: ${selected?.label ?? placeholder}`} class={cn("w-full min-w-0 justify-between", klass)}>
    <span class={cn("flex min-w-0 items-center gap-2", !selected && "text-muted-foreground")}>
      {#if selected?.bank}<BankLogo provider={selected.bank} class="size-6" />{/if}
      <span class="truncate">{selected?.label ?? placeholder}</span>
    </span>
  </Select.Trigger>
  <Select.Content class="max-h-[min(26rem,var(--bits-select-content-available-height))] max-w-[min(26rem,calc(100vw-1rem))] min-w-(--bits-select-anchor-width) p-1 *:data-select-viewport:min-w-0" align="start" collisionPadding={8}>
    {#each groups as g, gi (gi)}
      {#if g.name}
        <Select.Group class="p-0">
          <Select.GroupHeading class="text-muted-foreground px-1.5 pt-2 pb-1 text-[0.8125rem] font-medium">
            {g.name}
          </Select.GroupHeading>
          {#each g.items as o (o.value)}
            <Select.Item value={o.value} label={o.label} class="*:[span]:last:min-w-0 *:[span]:last:shrink">
              {#if o.bank}<BankLogo provider={o.bank} class="size-6" />{/if}<span class="min-w-0 truncate">{o.label}</span>
              {#if o.hint}<span class="text-muted-foreground ml-auto pl-3 text-xs">{o.hint}</span>{/if}
            </Select.Item>
          {/each}
        </Select.Group>
      {:else}
        {#each g.items as o (o.value)}
          <Select.Item value={o.value} label={o.label} class="*:[span]:last:min-w-0 *:[span]:last:shrink">
            {#if o.bank}<BankLogo provider={o.bank} class="size-6" />{/if}<span class="min-w-0 truncate">{o.label}</span>
            {#if o.hint}<span class="text-muted-foreground ml-auto pl-3 text-xs">{o.hint}</span>{/if}
          </Select.Item>
        {/each}
      {/if}
    {/each}
  </Select.Content>
</Select.Root>
