<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "#lib/utils.ts";

  let {
    title,
    meta,
    actions,
    children,
    class: klass = "",
    bodyClass = "",
    flush = false,
  }: {
    title?: string;
    meta?: Snippet;
    actions?: Snippet;
    children: Snippet;
    class?: string;
    bodyClass?: string;
    flush?: boolean;
  } = $props();
</script>

<section class={cn("bg-card group/panel flex min-w-0 flex-col rounded-xs border", klass)}>
  {#if title || actions || meta}
    <header class="relative flex h-11 shrink-0 items-center gap-2 border-b px-4">
      {#if title}<h2 class="truncate text-sm font-semibold tracking-[-0.01em]">{title}</h2>{/if}
      {#if meta}<div class="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">{@render meta()}</div>{/if}
      {#if actions}<div class="ml-auto flex shrink-0 items-center gap-1">{@render actions()}</div>{/if}
    </header>
  {/if}
  <div class={cn("min-h-0 min-w-0 flex-1", !flush && "p-4", bodyClass)}>
    {@render children()}
  </div>
</section>
