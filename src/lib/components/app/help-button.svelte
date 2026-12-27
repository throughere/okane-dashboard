<script lang="ts">
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import type { Help } from "./page-chrome.svelte.ts";

  let { help }: { help: Help } = $props();
</script>

<Popover.Root>
  <Popover.Trigger
    class="text-muted-foreground hover:text-foreground hover:bg-muted grid size-8 shrink-0 max-sm:size-9 max-[23.5rem]:hidden place-items-center rounded-md transition-colors"
    aria-label="About {help.title}"
    data-help
  >
    <CircleHelpIcon class="size-4" />
  </Popover.Trigger>
  <Popover.Content aria-label="About {help.title}" align="start" collisionPadding={16} class="w-80 max-w-[calc(100vw-2rem)] gap-2 p-3.5">
    {#each help.body as line, i (i)}
      <p class="text-[0.9375rem] leading-relaxed">{line}</p>
    {/each}
  </Popover.Content>
</Popover.Root>
