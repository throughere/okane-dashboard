<script lang="ts">
  import type { Component, Snippet } from "svelte";

  let {
    icon,
    title,
    body,
    action,
    page = false,
    class: klass = "",
  }: { icon?: Component; title: string; page?: boolean; body?: string; action?: Snippet; class?: string } = $props();
</script>

<div class="grid min-h-64 flex-1 content-center justify-items-center gap-4 px-4 py-10 text-center {klass}">
  {#if icon}
    {@const Icon = icon}
    <Icon class="text-muted-foreground/70 size-8" strokeWidth={1.5} />
  {/if}
  <div class="grid gap-1">
    <svelte:element this={page ? "h1" : "p"} class="text-base font-medium">{title}</svelte:element>
    {#if body}<p class="text-muted-foreground mx-auto max-w-[42ch] text-sm">{body}</p>{/if}
  </div>
  {#if action}<div class="touch:[&_[data-slot=button]]:h-10 flex flex-wrap justify-center gap-2">{@render action()}</div>{/if}
</div>
