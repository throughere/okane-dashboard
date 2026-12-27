<script lang="ts">
  import { fade } from "svelte/transition";
  import { SvelteSet } from "svelte/reactivity";
  import CheckIcon from "@lucide/svelte/icons/check";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import { Action } from "#lib/client/action.svelte.ts";
  import { categoryNamed, restoreEdits, setCategories, withCategory } from "#lib/client/commands/index.ts";
  import { showTime } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { count } from "#lib/count.ts";
  import { guesser, listCategories, uncategorised, type Tx } from "#lib/engine/index.ts";
  import { formatNumber } from "#lib/numbers.ts";

  let { onclosed }: { onclosed: () => void } = $props();

  type Step = { key: string; payee: string | null; ids: string[]; before: { id: string; edit: Tx["doc"]["body"]["edit"] }[]; category: string | null; saved: Promise<boolean> };

  const LIKELY = 6;
  const DOUBLE_TAP = 300;

  let open = $state(true);
  let front = $state("");
  let undoing = $state(false);
  let steps = $state.raw<Step[]>([]);
  const alone = new SvelteSet<string>();
  const skipped = new SvelteSet<string>();
  const saving = new SvelteSet<string>();

  const left = $derived(db.ledger.txs.reduce((n, t) => n + (!t.categoryKey && !saving.has(t.id) ? 1 : 0), 0));
  const chosen = $derived(steps.reduce((n, s) => n + (s.category ? s.ids.length : 0), 0));
  const piles = $derived(uncategorised(db.ledger, (t) => !saving.has(t.id) && !skipped.has(t.id)));
  const pile = $derived(piles.find((p) => p.key === front) ?? piles[0]);
  const tx = $derived(pile?.txs[0]);
  const shown = $derived(tx?.id);
  const more = $derived(pile ? pile.txs.length - 1 : 0);
  const together = $derived(more > 0 && !alone.has(pile.key));

  const categories = $derived(listCategories(db.ledger));
  const guess = $derived(guesser(db.ledger));
  const likely = $derived(tx ? guess(tx).slice(0, LIKELY).map((name) => categories.find((c) => c.name === name)!) : []);
  const groups = $derived([...Map.groupBy(categories, (c) => c.group ?? "No group")]);
  const last = $derived(steps.at(-1));

  let naming = $state(false);
  let name = $state("");
  let top = $state<HTMLElement>();
  let shownAt = 0;
  $effect(() => {
    void shown;
    shownAt = performance.now();
    top?.parentElement?.scrollTo(0, 0);
  });

  function take(): Omit<Step, "category" | "saved"> {
    const txs = together ? pile.txs : [tx];
    front = pile.key;
    return { key: pile.key, payee: tx.description, ids: txs.map((t) => t.id), before: txs.map((t) => ({ id: t.id, edit: t.doc.body.edit })) };
  }

  function add(e: SubmitEvent) {
    e.preventDefault();
    const typed = name.trim().replace(/\s+/g, " ");
    if (!typed) return;
    choose(categoryNamed(db.ledger, typed)?.body.name ?? typed, typed);
    name = "";
    naming = false;
  }

  function choose(category: string, added = "") {
    if (!tx || undoing || performance.now() - shownAt < DOUBLE_TAP) return;
    const taken = take();
    for (const id of taken.ids) saving.add(id);
    const saved = new Action(true).run((l) => withCategory(l, added, setCategories(l, { ids: taken.ids, category }))).then((done) => {
      for (const id of taken.ids) saving.delete(id);
      if (!done) {
        steps = steps.filter((s) => s !== step);
        front = taken.key;
      }
      return !!done;
    });
    const step: Step = { ...taken, category, saved };
    steps = [...steps, step];
  }

  function skip() {
    if (!tx || undoing) return;
    const taken = take();
    for (const id of taken.ids) skipped.add(id);
    steps = [...steps, { ...taken, category: null, saved: Promise.resolve(true) }];
  }

  function again() {
    skipped.clear();
    steps = steps.filter((s) => s.category);
    front = "";
  }

  async function undo() {
    const step = last;
    if (!step || undoing) return;
    undoing = true;
    const { category } = step;
    if (category == null) for (const id of step.ids) skipped.delete(id);
    else if ((await step.saved) && !(await new Action(true).run((l) => restoreEdits(l, { before: step.before, category })))) {
      undoing = false;
      return;
    }
    steps = steps.filter((s) => s !== step);
    front = step.key;
    undoing = false;
  }
</script>

{#snippet option(c: (typeof categories)[number], cls: string)}
  <button type="button" class="hover:bg-muted active:bg-muted focus-visible:ring-ring flex min-w-0 items-center rounded-md text-left text-[0.9375rem] outline-none max-[24rem]:text-[0.875rem] focus-visible:ring-2 {cls}" title={c.name} onclick={() => choose(c.name)}>
    <CategoryBadge name={c.name} icon={c.icon} color={c.color} class="flex-1" />
  </button>
{/snippet}

<Popup
  bind:open
  title="Uncategorised"
  flush
  {onclosed}
  class="max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none sm:h-[min(48rem,calc(100dvh-2rem))] low:h-dvh low:max-h-none low:max-w-none low:rounded-none"
  bodyClass="flex flex-col"
>
  {#snippet heading()}
    <Dialog.Title class="leading-snug">Uncategorised {#if left}<span class="text-muted-foreground num ml-1 font-normal">{formatNumber(left)}</span>{/if}</Dialog.Title>
  {/snippet}

  <div bind:this={top} class="bg-muted sticky top-0 z-10 h-0.5 shrink-0" aria-hidden="true">
    <div class="h-full bg-[var(--viz-income)] transition-[width] duration-200" style:width="{chosen || left ? (chosen / (chosen + left)) * 100 : 100}%"></div>
  </div>

  {#if tx}
    <div class="bg-popover sticky top-0.5 z-10 grid h-32 shrink-0 grid-cols-[minmax(0,1fr)] content-center gap-2.5 border-b px-5 low:static low:h-24" aria-live="polite">
      {#key tx.id}
        <div in:fade={{ duration: 120 }} class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3">
          <BankLogo provider={tx.provider} class="size-10" />
          <span class="grid min-w-0">
            <span class="line-clamp-2 leading-5 font-medium break-words {tx.description ? '' : 'text-muted-foreground'}" title={tx.description}>{tx.description ?? "No payee"}</span>
            <span class="num text-muted-foreground truncate text-xs">{showTime(tx.at)} · {tx.account.label}</span>
          </span>
          <Money value={tx.amount} currency={tx.currency} class="font-medium" />
        </div>
      {/key}
      {#if more}
        <label class="flex h-8 items-center gap-2.5 text-[0.9375rem]">
          <Checkbox checked={together} onCheckedChange={(v) => (v ? alone.delete(pile.key) : alone.add(pile.key))} />
          <span class="min-w-0 truncate">And {formatNumber(more)} more from {tx.description}</span>
        </label>
      {/if}
    </div>

    <div class="grid gap-5 px-5 py-4">
      {#if likely.length > 1}
        <div class="grid grid-cols-2 gap-2 low:grid-cols-3" role="group" aria-label="Likely">
          {#each likely as c, i (i)}{@render option(c, "border-input dark:bg-input/30 h-12 border px-3 max-[24rem]:px-2")}{/each}
        </div>
      {/if}
      {#each groups as [name, list] (name)}
        <div role="group" aria-label={name}>
          <p class="text-muted-foreground mb-1 text-xs">{name}</p>
          <div class="-mr-4 -ml-2 grid grid-cols-2 low:grid-cols-3">
            {#each list as c (c.name)}{@render option(c, "h-10 pl-2")}{/each}
          </div>
        </div>
      {/each}
      {#if naming}
        <form class="flex gap-2" onsubmit={add}>
          <Input bind:value={name} placeholder="Name" aria-label="New category" autocomplete="off" class="touch:h-10" {@attach (el: HTMLElement) => el.focus()} />
          <Button type="submit" class="touch:h-10" disabled={!name.trim()}>Add</Button>
        </form>
      {:else}
        <Button variant="outline" class="touch:h-10 justify-self-start" onclick={() => (naming = true)}><PlusIcon class="size-4" /> Category</Button>
      {/if}
    </div>
  {:else if skipped.size}
    <EmptyState title="{count(left, 'transaction')} skipped">
      {#snippet action()}<Button variant="outline" onclick={again}>Go through {left === 1 ? "it" : "them"} again</Button>{/snippet}
    </EmptyState>
  {:else}
    <EmptyState icon={CheckIcon} title="Everything has a category" />
  {/if}

  {#snippet start()}
    <Button variant="ghost" class="touch:h-10 ml-0 max-w-[calc(100vw-8.5rem)] sm:max-w-80" disabled={!last || undoing} onclick={undo}>
      <UndoIcon class="size-4" /> Undo
      {#if last}<span class="text-muted-foreground min-w-0 truncate font-normal">{last.category ? `${last.category} · ${last.payee ?? "No payee"}` : "Skip"}</span>{/if}
    </Button>
  {/snippet}
  {#snippet footer()}
    {#if tx}
      <Button variant="outline" class="touch:h-10" onclick={skip}>Skip</Button>
    {:else}
      <Button class="touch:h-10" onclick={() => (open = false)}>Close</Button>
    {/if}
  {/snippet}
</Popup>
