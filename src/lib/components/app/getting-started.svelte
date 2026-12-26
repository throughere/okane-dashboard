<script lang="ts">
    import { Button } from "#lib/components/ui/button/index.ts";
  import CheckIcon from "@lucide/svelte/icons/check";
  import XIcon from "@lucide/svelte/icons/x";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { keys } from "#lib/client/keys.svelte.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { dismissChecklist, keepStandard } from "#lib/client/commands/index.ts";
  import { checklist } from "#lib/engine/index.ts";

  let { board }: { board?: string } = $props();

  const act = new Action();
  const list = $derived(checklist(db.ledger, keys.encrypted, board));
  const next = $derived(list.steps.find((s) => !s.done));
</script>

{#if list.show}
  <section class="bg-card mb-4 rounded-xs border" aria-labelledby="gs-title" data-checklist>
    <header class="flex items-center gap-3 border-b px-4 py-2.5">
      <h2 id="gs-title" class="text-[0.9375rem] font-semibold">Getting started</h2>
      <span class="text-muted-foreground num text-xs">{list.done} of {list.total} done</span>
      <div class="bg-muted h-1 w-24 overflow-hidden rounded-full max-sm:hidden" role="progressbar" aria-valuenow={list.done} aria-valuemin={0} aria-valuemax={list.total} aria-label="Progress">
        <div class="bg-primary h-full rounded-full transition-[width]" style="width: {(list.done / list.total) * 100}%"></div>
      </div>
      {#if act.error}<span class="text-destructive truncate text-xs" role="alert">{act.error}</span>{/if}
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground ml-auto size-7"
        aria-label="Hide getting started"
        title="Hide"
        disabled={act.pending}
        onclick={() => act.run(dismissChecklist)}
      >
        <XIcon class="size-4" />
      </Button>
    </header>
    <ol class="grid sm:grid-cols-2 xl:grid-cols-5">
      {#each list.steps as s (s.id)}
        {@const current = s.id === next?.id}
        <li class="grid content-start gap-1.5 border-b px-4 py-3 last:border-b-0 xl:border-r xl:border-b-0 xl:last:border-r-0" data-step={s.id} data-done={s.done}>
          <div class="flex items-start gap-2">
            <span
              class="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border {s.done
                ? 'border-primary bg-primary text-primary-foreground'
                : current
                  ? 'border-foreground/40'
                  : 'border-border'}"
            >
              {#if s.done}<CheckIcon class="size-3" />{/if}
            </span>
            <span class="text-[0.9375rem] font-medium {s.done ? 'text-muted-foreground' : ''}">{s.title}</span>
          </div>
          {#if !s.done}
            <p class="text-muted-foreground pl-6 text-xs leading-relaxed">{s.body}</p>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6">
              <a href={s.href} class="text-foreground inline-flex items-center gap-1 text-xs font-medium hover:underline">
                {s.action}<ArrowRightIcon class="size-3" />
              </a>
              {#if s.id === "encryption"}
                <button type="button" class="text-muted-foreground hover:text-foreground text-xs" disabled={act.pending} onclick={() => act.run(keepStandard)}>
                  Keep Standard
                </button>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ol>
  </section>
{/if}
