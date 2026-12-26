<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "#lib/components/ui/button/index.ts";
  import AlertIcon from "@lucide/svelte/icons/circle-alert";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import WifiOffIcon from "@lucide/svelte/icons/wifi-off";
  import EmptyState from "./empty-state.svelte";
  import Panel from "./panel.svelte";

  const lost = $derived(page.status === 404);
  const offline = $derived(page.error?.message === "No internet");
  const title = $derived(lost ? "Page not found" : offline ? "No internet" : "Something went wrong");
</script>

<svelte:head><title>{title} · Okane</title></svelte:head>

<Panel class="flex-1" bodyClass="flex">
  <EmptyState icon={lost ? SearchXIcon : offline ? WifiOffIcon : AlertIcon} {title} page>
    {#snippet action()}
      {#if lost}
        <Button href="/">Go to dashboard</Button>
      {:else}
        <Button onclick={() => location.reload()}>Try again</Button>
      {/if}
    {/snippet}
  </EmptyState>
</Panel>
