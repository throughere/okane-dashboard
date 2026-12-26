<script lang="ts">
  import BankIcon from "@lucide/svelte/icons/landmark";
  import { BANK_LOGOS } from "#lib/bank-logos.ts";
  import { cn } from "#lib/utils.ts";

  let { provider, class: klass = "" }: { provider: string; class?: string } = $props();

  const logo = $derived(BANK_LOGOS[provider]);
</script>

{#if logo}
  <span class={cn("bank-logo size-11", klass)} style={logo.style}><img src={logo.src} alt="" /></span>
{:else}
  <span class={cn("bank-logo text-muted-foreground size-11", klass)} style="--tile: var(--muted)"><BankIcon class="size-1/2" /></span>
{/if}
