<script lang="ts">
  import { categoryColor } from "#lib/category-look.ts";

  let { name, icon = null, color = null, bare = false, class: cls = "" }: {
    name: string | null;
    icon?: string | null;
    color?: string | null;
    bare?: boolean;
    class?: string;
  } = $props();
  const hue = $derived(categoryColor(color) ?? "var(--muted-foreground)");
</script>

<span class="inline-flex min-w-0 items-center gap-2 {cls}">
  <span
    class="grid size-6 shrink-0 place-items-center rounded-md text-[0.9375rem] leading-none"
    style="background: color-mix(in oklab, {hue} 22%, transparent); box-shadow: inset 0 0 0 1px color-mix(in oklab, {hue} 35%, transparent)"
    aria-hidden="true"
  >{#if icon}{icon}{:else}<span class="text-foreground/75 text-xs font-medium uppercase">{[...(name ?? "").trim()][0] ?? "?"}</span>{/if}</span>
  {#if !bare}<span class="min-w-0 truncate">{name ?? "Uncategorised"}</span>{/if}
</span>
