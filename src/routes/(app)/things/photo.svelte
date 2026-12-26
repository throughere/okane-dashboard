<script lang="ts">
  import PackageIcon from "@lucide/svelte/icons/package";
  import { cn } from "#lib/utils.ts";

  let { src, large = false, class: klass = "size-11" }: { src: string | null; large?: boolean; class?: string } = $props();

  let broken = $state<string | null>(null);
  const shown = $derived(src && src !== broken ? src : null);
</script>

<span class={cn("relative block shrink-0 overflow-hidden rounded-xs border", shown ? "bg-white" : "bg-muted", klass)}>
  {#if shown}
    <img src={shown} alt="" loading="lazy" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-contain {large ? 'p-4 transition-transform duration-300 group-hover:scale-[1.04]' : 'p-0.5'}" onerror={() => (broken = shown)} />
  {:else}
    <PackageIcon class="text-muted-foreground absolute inset-0 m-auto size-1/2 max-h-8 max-w-8" strokeWidth={1.5} />
  {/if}
</span>
