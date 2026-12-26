<script lang="ts">
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import CircleHelpIcon from "@lucide/svelte/icons/circle-help";
  import type { Help } from "./page-chrome.svelte.ts";

  let { help }: { help: Help } = $props();
</script>

<Popover.Root>
  <Popover.Trigger
    class="text-muted-foreground hover:text-foreground hover:bg-muted grid size-7 shrink-0 place-items-center rounded-md transition-colors"
    aria-label="About {help.title}"
    data-help
  >
    <CircleHelpIcon class="size-4" />
  </Popover.Trigger>
  <Popover.Content align="start" class="w-80 gap-2 p-3.5">
    <p class="text-sm font-medium">{help.title}</p>
    {#each help.body as line, i (i)}
      <p class="text-muted-foreground text-[0.9375rem] leading-relaxed">{line}</p>
    {/each}
  </Popover.Content>
</Popover.Root>
