<script lang="ts">
  import { count } from "#lib/count.ts";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import TagsIcon from "@lucide/svelte/icons/tags";
  import { sameName } from "#lib/bank/accounts.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import { keepPlace } from "#lib/client/place.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import CategorisePopup from "#lib/components/categorise-popup.svelte";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import SearchField from "#lib/components/app/search-field.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { NO_CATEGORY, pages } from "#lib/engine/index.ts";
  import { hasWords } from "#lib/fold.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import CategoryPopup, { type Category, type Job } from "./category-popup.svelte";
  import GroupPopup, { KINDS, kindOf } from "./group-popup.svelte";
  import { columns } from "./columns.ts";

  const tree = $derived(pages.categories(db.ledger).tree);
  type Group = (typeof tree)["groups"][number];
  type Line = { name: string; transactions: number; id?: string };
  type Block = { group?: Group; into?: string; name: string; kind: string; categories: Line[] };

  let search = $state("");
  let category = $state<Job | null>(null);
  let group = $state<Group | "new" | null>(null);
  let categorising = $state(false);

  const phone = new IsMobile();

  function categorise(e: MouseEvent) {
    if (!phone.current) return;
    e.preventDefault();
    categorising = true;
  }

  const place = keepPlace("categories");
  let width = $state(0);
  const cols = $derived(phone.current || width < 672 ? 1 : width < 928 ? 2 : 3);

  const ORDER = ["income", "expense", "transfer"];
  const groups = $derived.by(() => {
    const all: Block[] = tree.groups
      .toSorted((a, b) => ORDER.indexOf(kindOf(a.kind)) - ORDER.indexOf(kindOf(b.kind)))
      .map((g) => {
        const kind = KINDS.find((k) => k.value === kindOf(g.kind))!;
        return { group: g, into: g.id, name: g.name, kind: kind.value === "expense" || sameName(kind.label, g.name) ? "" : kind.label, categories: g.categories };
      });
    if (tree.ungrouped.length) all.push({ into: "", name: "No group", kind: "", categories: tree.ungrouped });
    if (tree.stray.length) all.push({ name: "Not in your list", kind: "", categories: tree.stray });
    if (!search.trim()) return all;
    return all.map((g) => ({ ...g, categories: g.categories.filter((c) => hasWords(`${g.group?.name ?? ""} ${c.name}`, search)) })).filter((g) => g.categories.length || hasWords(g.group?.name ?? "", search));
  });
  const spread = $derived(columns(groups, cols, (g) => 44 + 40 * Math.max(1, g.categories.length)));
  const listed = $derived(groups.flatMap((g) => g.categories));
  const transactions = $derived(listed.reduce((sum, c) => sum + c.transactions, 0));
  const any = $derived(!!(tree.groups.length || tree.ungrouped.length || tree.stray.length));

  const total = $derived(count(listed.length, "category"));
  const EDIT = "text-muted-foreground relative size-8 shrink-0 pointer-coarse:size-9";
  const HOVER = "opacity-0 focus-visible:opacity-100 pointer-coarse:opacity-60";
  const COVER = "focus-visible:ring-ring absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset";
</script>

<svelte:head><title>Categories · Okane</title></svelte:head>

<PageChrome
  title="Categories"
  help={{ title: "Categories", body: ["A group’s type sorts this page."] }}
  controls={any ? controls : undefined}
  fillControls
>
  {#snippet actions()}
    {#if any}<Button size="sm" class="gap-1.5" onclick={() => (group = "new")}><PlusIcon class="size-4" /> Group</Button>{/if}
  {/snippet}
</PageChrome>

{#snippet controls()}
  <SearchField bind:value={search} label="Search categories" />
  {#if tree.uncategorised}
    <a href="/transactions#category={NO_CATEGORY}" onclick={categorise} class="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[0.9375rem] pointer-coarse:h-9">
      {formatNumber(tree.uncategorised)} uncategorised <ArrowRightIcon class="size-3.5" />
    </a>
  {/if}
{/snippet}

{#snippet row(c: Line, own: Category | undefined, groupId: string)}
  <li class="group/row hover:bg-muted/50 relative flex h-10 items-center gap-2 border-b px-4 text-[0.9375rem] transition-colors pointer-coarse:h-11">
    {#if c.transactions}
      <a href={hashHref("/transactions", { category: c.name })} title={c.name.length > 28 ? c.name : undefined} aria-label="{c.name}, {formatNumber(c.transactions)}" class={COVER}></a>
    {:else if own}
      <button type="button" title={c.name.length > 28 ? c.name : undefined} aria-label="{c.name}, 0" class="{COVER} cursor-pointer" onclick={() => (category = { category: own, groupId })}></button>
    {/if}
    <CategoryBadge name={c.name} icon={own?.icon} color={own?.color} class="pointer-events-none flex-1" />
    {#if own}
      <Button variant="ghost" size="icon" class="{EDIT} {HOVER} group-hover/row:opacity-100" aria-label="Edit {c.name}" onclick={() => (category = { category: own, groupId })}><PencilIcon class="size-4" /></Button>
    {:else}
      <Button variant="outline" size="sm" class="relative" onclick={() => (category = { stray: c.name, groupId: tree.groups[0]?.id ?? "" })}>Add</Button>
    {/if}
    <span class="num min-w-12 shrink-0 text-right {c.transactions ? '' : 'text-muted-foreground'}">{formatNumber(c.transactions)}</span>
  </li>
{/snippet}

{#snippet block({ group: g, into, name, kind, categories }: Block)}
  <section>
    <header class="group/head bg-muted/50 flex h-11 items-center gap-2 border-b px-4 text-sm font-semibold">
      <h2 class="min-w-0 truncate tracking-[-0.01em]" title={name}>{name}</h2>
      {#if kind}<span class="text-muted-foreground shrink-0 font-normal">{kind}</span>{/if}
      {#if g}
        <Button variant="ghost" size="icon" class="{EDIT} {HOVER} ml-auto group-hover/head:opacity-100" aria-label="Edit group {name}" onclick={() => (group = g)}><PencilIcon class="size-4" /></Button>
      {/if}
      {#if into != null}
        <span class="flex w-12 shrink-0 justify-end {g ? '' : 'ml-auto'}">
          <Button variant="ghost" size="icon" class="{EDIT} -mr-2 pointer-coarse:-mr-2.5" aria-label="Add a category to {name}" onclick={() => (category = { groupId: into })}><PlusIcon class="size-4" /></Button>
        </span>
      {/if}
    </header>
    <ul>
      {#each categories as c (c.id ?? c.name)}{@render row(c, c.id ? (c as Category) : undefined, g?.id ?? "")}{:else}
        <li class="flex h-10 items-center border-b px-4 pointer-coarse:h-11">
          <Button variant="ghost" size="sm" class="text-muted-foreground -ml-2 gap-1.5 px-2 font-normal" onclick={() => (category = { groupId: g!.id })}><PlusIcon class="size-4" /> Category</Button>
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

{#snippet list()}
  {#if groups.length}
    <div class="grid flex-1 {['', 'divide-x grid-cols-2', 'divide-x grid-cols-3'][cols - 1]}">
      {#each { length: cols } as _, i (i)}
        <div class="min-w-0">{#each spread[i] ?? [] as g (g.group?.id ?? g.name)}{@render block(g)}{/each}</div>
      {/each}
    </div>
  {:else}
    <EmptyState icon={SearchXIcon} title="Nothing found" />
  {/if}
  <div class="bg-card sticky bottom-0 z-10 pb-[env(safe-area-inset-bottom)] text-[0.9375rem] font-semibold">
    <div class="bg-muted/50 num grid h-11 items-center border-t *:px-4 {['grid-cols-[1fr_auto]', 'grid-cols-2', 'grid-cols-3'][cols - 1]} {cols > 1 ? 'divide-x *:h-full *:content-center' : ''}">
      <span>Total {#if cols < 3}<span class="text-muted-foreground ml-2 font-normal">{total}</span>{/if}</span>
      {#if cols === 3}<span class="text-muted-foreground font-normal">{total}</span>{/if}
      <span class="flex items-center justify-between">{#if cols > 1}<span class="text-muted-foreground font-normal">Transactions</span>{/if} {formatNumber(transactions)}</span>
    </div>
  </div>
{/snippet}

{#if !any}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={TagsIcon} title="No categories yet">
      {#snippet action()}<Button onclick={() => (group = "new")}><PlusIcon class="size-4" /> Group</Button>{/snippet}
    </EmptyState>
  </Panel>
{:else if phone.current}
  <div class="bg-card -m-4 flex flex-1 flex-col">{@render list()}</div>
{:else}
  <div class="flex flex-1 flex-col" bind:clientWidth={width}>
    <Panel flush class="min-h-96 flex-1 low:min-h-0" bodyClass="relative"><div {@attach place} class="absolute inset-0 flex flex-col overflow-auto low:static low:overflow-visible">{@render list()}</div></Panel>
  </div>
{/if}

{#if categorising}
  <CategorisePopup onclosed={() => (categorising = false)} />
{/if}
{#if group}
  {#key group}
    <GroupPopup group={group === "new" ? null : group} {tree} onclose={() => (group = null)} />
  {/key}
{/if}
{#if category}
  {#key category}
    <CategoryPopup job={category} {tree} onclose={() => (category = null)} />
  {/key}
{/if}
