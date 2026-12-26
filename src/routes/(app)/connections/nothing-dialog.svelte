<script lang="ts">
  import type { Snippet } from "svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";

  let { title, about, text, lead, action, onclose }: { title: string; about?: string; text: string; lead?: Snippet; action?: Snippet; onclose: () => void } = $props();

  let open = $state(true);
</script>

<Popup bind:open {title} {about} {lead} onclosed={onclose}>
  <p>{text}</p>
  {#snippet footer()}
    <Button variant={action ? "ghost" : "default"} onclick={() => (open = false)}>Close</Button>
    {@render action?.()}
  {/snippet}
</Popup>
