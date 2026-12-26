<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Component } from "svelte";

  let {
    icon,
    title,
    body,
    action,
  }: { icon?: Component; title: string; body?: string; action?: Snippet } = $props();
</script>

<div class="grid justify-items-center gap-3 py-12 text-center">
  {#if icon}
    {@const Icon = icon}
    <span class="bg-muted text-muted-foreground grid size-10 place-items-center rounded-lg">
      <Icon class="size-5" />
    </span>
  {/if}
  <div class="grid gap-1">
    <p class="text-[1.0625rem] font-medium">{title}</p>
    {#if body}<p class="text-muted-foreground mx-auto max-w-[42ch] text-sm">{body}</p>{/if}
  </div>
  {#if action}<div class="mt-1">{@render action()}</div>{/if}
</div>
