<script lang="ts">
  import Popup from "./popup.svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";

  let {
    open = $bindable(false),
    title,
    body,
    action = "Delete",
    cancel = "Cancel",
    danger = true,
    busy = false,
    error,
    onconfirm,
    onclosed,
  }: {
    open?: boolean;
    title: string;
    body?: string;
    action?: string;
    cancel?: string;
    danger?: boolean;
    busy?: boolean;
    error?: string | null;
    onconfirm: () => void;
    onclosed?: () => void;
  } = $props();
</script>

{#snippet heading()}<Dialog.Title class="line-clamp-3 leading-snug wrap-anywhere">{title}</Dialog.Title>{/snippet}
{#snippet text()}<p>{body}</p>{/snippet}

<Popup bind:open {title} {heading} {error} {busy} {onclosed} children={body ? text : undefined}>
  {#snippet footer()}
    <Button variant="ghost" disabled={busy} onclick={() => (open = false)}>{cancel}</Button>
    <Button variant={danger ? "destructive" : "default"} disabled={busy} onclick={onconfirm}>{action}</Button>
  {/snippet}
</Popup>
