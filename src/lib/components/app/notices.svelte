<script lang="ts">
  import { fly } from "svelte/transition";
  import AlertIcon from "@lucide/svelte/icons/circle-alert";
  import CheckIcon from "@lucide/svelte/icons/check";
  import XIcon from "@lucide/svelte/icons/x";
  import { notice } from "./notice.svelte.ts";

  const note = $derived(notice.current);
</script>

<div class="pointer-events-none fixed inset-x-4 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-[60] flex justify-center sm:bottom-20">
  {#key note?.id}
    {#if note}
      <div
        in:fly={{ y: 0, duration: 150 }}
        role={note.bad ? "alert" : "status"}
        data-notice
        class="bg-popover text-popover-foreground pointer-events-auto flex max-w-lg items-center gap-2.5 rounded-xs border py-1.5 pr-1.5 pl-3.5 text-sm shadow-lg"
      >
        {#if note.bad}<AlertIcon class="text-destructive size-4 shrink-0" />{:else}<CheckIcon class="size-4 shrink-0 text-[var(--viz-income)]" />{/if}
        <span class="min-w-0 py-1">{note.text}</span>
        <button type="button" class="text-muted-foreground hover:text-foreground hover:bg-muted grid size-8 shrink-0 place-items-center rounded-md" aria-label="Close" onclick={() => notice.close()}>
          <XIcon class="size-4" />
        </button>
      </div>
    {/if}
  {/key}
</div>
