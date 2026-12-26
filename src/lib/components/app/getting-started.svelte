<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import XIcon from "@lucide/svelte/icons/x";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { dismissChecklist, keepStandard } from "#lib/client/commands/index.ts";
  import { checklist } from "#lib/engine/index.ts";

  let { board }: { board?: string } = $props();

  const act = new Action(true);
  const list = $derived(checklist(db.ledger, keys.encrypted, board));
</script>

{#if list.show}
  <section class="bg-card mb-4 rounded-xs border" aria-labelledby="gs-title" data-checklist>
    <header class="flex h-11 items-center gap-2.5 border-b pr-1.5 pl-4">
      <h2 id="gs-title" class="text-[0.9375rem] font-semibold">Getting started</h2>
      <span class="text-muted-foreground num text-xs">{list.done} of {list.total}</span>
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground ml-auto pointer-coarse:size-9"
        aria-label="Hide getting started"
        title="Hide"
        disabled={act.pending}
        onclick={() => act.run(dismissChecklist)}
      >
        <XIcon class="size-4" />
      </Button>
    </header>
    <ol class="grid max-xl:divide-y xl:grid-cols-5 xl:divide-x">
      {#each list.steps as s (s.id)}
        <li class="grid min-w-0 content-start" data-step={s.id} data-done={s.done}>
          <svelte:element this={s.done ? "div" : "a"} href={s.done ? undefined : s.href} class="flex gap-2.5 px-4 py-3 {s.done ? '' : 'hover:bg-muted/50 focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-inset'}">
            <span class="mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-full border {s.done ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/40'}">
              {#if s.done}<CheckIcon class="size-3" strokeWidth={3} />{/if}
            </span>
            <span class="grid gap-0.5">
              <span class="text-[0.9375rem] font-medium {s.done ? 'text-muted-foreground' : ''}">{s.title}</span>
              {#if s.body && !s.done}<span class="text-muted-foreground text-xs">{s.body}</span>{/if}
            </span>
          </svelte:element>
          {#if s.id === "encryption" && !s.done}
            <button
              type="button"
              class="text-muted-foreground hover:text-foreground -mt-2 mb-1.5 ml-9 focus-visible:ring-ring h-8 justify-self-start rounded-md px-2 outline-none focus-visible:ring-2 text-xs underline underline-offset-2"
              disabled={act.pending}
              onclick={() => act.run(keepStandard)}
            >
              Keep it off
            </button>
          {/if}
        </li>
      {/each}
    </ol>
  </section>
{/if}
