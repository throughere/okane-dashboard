<script lang="ts">
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import SearchIcon from "@lucide/svelte/icons/search";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import FolderIcon from "@lucide/svelte/icons/folder-input";
  import ListIcon from "@lucide/svelte/icons/list";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import TagsIcon from "@lucide/svelte/icons/tags";
  import PaletteIcon from "@lucide/svelte/icons/palette";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import { CATEGORY_COLORS } from "#lib/category-look.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages, type Ledger } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import {
    createGroup, updateGroup, deleteGroup, createCategory, moveCategory, renameCategory, setCategoryLook, deleteCategory,
    type Change,
  } from "#lib/client/commands/index.ts";

  const data = $derived(pages.categories(db.ledger));
  const tree = $derived(data.tree);
  const act = new Action();

  let search = $state("");
  const match = (name: string) => !search.trim() || name.toLowerCase().includes(search.trim().toLowerCase());

  type Cat = (typeof data.tree.groups)[number]["categories"][number];

  type Job =
    | { kind: "newGroup" }
    | { kind: "renameGroup"; id: string; name: string }
    | { kind: "newCategory"; groupId: string | null; groupName: string }
    | { kind: "renameCategory"; from: string }
    | { kind: "fileStray"; name: string }
    | { kind: "look"; id: string; name: string };
  let job = $state<Job | null>(null);
  let groupKind = $state("expense");
  let strayGroup = $state("");
  const pending = $derived(act.pending);
  let lookColor = $state("");
  let lookIcon = $state("");
  const openLook = (c: Cat) => {
    lookColor = c.color ?? "";
    lookIcon = c.icon ?? "";
    job = { kind: "look", id: c.id, name: c.name };
  };
  const EMOJI = "🛒🍽️☕🚌🚕🚆✈️🏠💡🔥🚰🌐📱🩺💊🎮🎬🎵📚🎓🛍️👕🎁🧾💳💵🏦📈💼🛠️🤝🔄📥📤🐾🧰📦❤️".match(/\p{Extended_Pictographic}\uFE0F?/gu) ?? [];

  const KINDS = [
    { value: "income", label: "Income" },
    { value: "expense", label: "Spending" },
    { value: "transfer", label: "Transfers" },
  ];
  const sections = $derived([
    { kind: "income", title: "Income", note: "Money you earned" },
    { kind: "expense", title: "Spending", note: "Money you spent" },
    { kind: "transfer", title: "Transfers and investments", note: "Moved between accounts and people; not earned or spent" },
  ].map((s) => ({ ...s, groups: tree.groups.filter((g) => (g.kind === s.kind) || (s.kind === "expense" && !["income", "transfer"].includes(g.kind))) })));

  const submit = (cmd: (l: Ledger, input: never) => Change) => async (e: SubmitEvent & { currentTarget: HTMLFormElement }) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    if (await act.run((l) => cmd(l, f as never))) job = null;
  };

  const groupOptions = $derived([
    ...tree.groups.map((g) => ({ value: g.id, label: g.name })),
    { value: "", label: "No group" },
  ]);
  const allNames = $derived([...tree.groups.flatMap((g) => g.categories), ...tree.ungrouped].map((c) => c.name));
  let renameTo = $state("");
  const mergeTarget = $derived(job?.kind === "renameCategory" && allNames.includes(renameTo.trim()) && renameTo.trim() !== job.from);

  const total = $derived(tree.groups.reduce((a, g) => a + g.categories.length, 0) + tree.ungrouped.length);
  const txLabel = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "transaction" : "transactions"}`;
</script>

<svelte:head><title>Categories · Okane</title></svelte:head>

<PageChrome
  title="Categories"
  help={{
    title: "Categories",
    body: [
      "What money was for, like Groceries or Rent. Its group says if it counts as spending, income or a transfer.",
      "Rules set categories for you. You can also set one by hand on any transaction.",
    ],
  }}
  figures={[
    { label: "Categories", value: String(total) },
    { label: "Groups", value: String(tree.groups.length) },
  ]}
>
  {#snippet controls()}
    <div class="relative w-40 shrink-0 md:w-56">
      <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      <Input bind:value={search} placeholder="Find a category" class="h-8 pl-8" />
    </div>
    {#if tree.uncategorised}
      <a href="/transactions#category=__none" class="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[0.9375rem]">
        {tree.uncategorised} uncategorised <ArrowRightIcon class="size-3.5" />
      </a>
    {/if}
  {/snippet}
  {#snippet actions()}
    <Button size="sm" class="gap-1.5" onclick={() => { groupKind = "expense"; job = { kind: "newGroup" }; }}>
      <PlusIcon class="size-4" /> Group
    </Button>
  {/snippet}
</PageChrome>

{#if act.error}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{:else if act.success}
  <p class="text-muted-foreground mb-4 text-sm" role="status">{act.success}</p>
{/if}

{#snippet categoryRow(c: Cat)}
  <li class="group/row hover:bg-muted/50 grid h-11 grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_1.75rem] items-center gap-x-2 border-b pr-2.5 pl-4 last:border-0">
    <a href={hashHref("/transactions", { category: c.name })} class="min-w-0 text-[0.9375rem] hover:underline">
      <CategoryBadge name={c.name} icon={c.icon} color={c.color} class="max-w-full" />
    </a>
    <span class="num text-right text-xs {c.transactions ? '' : 'text-muted-foreground'}">{c.transactions ? c.transactions.toLocaleString("en-GB") : "—"}</span>
    <span class="text-muted-foreground num text-right text-xs">{c.rules ? `${c.rules} ${c.rules === 1 ? "rule" : "rules"}` : ""}</span>
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="ghost" size="icon" class="text-muted-foreground size-7 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100" aria-label="Category menu for {c.name}">
            <MoreIcon class="size-4" />
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="w-52">
        <DropdownMenu.Item onSelect={() => { renameTo = c.name; job = { kind: "renameCategory", from: c.name }; }}>
          <PencilIcon />Rename or merge…
        </DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => openLook(c)}><PaletteIcon />Colour and emoji…</DropdownMenu.Item>
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger><FolderIcon class="text-muted-foreground size-4" />Move to</DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent class="max-h-80 w-52 overflow-y-auto">
            {#each groupOptions as g (g.value)}
              <form onsubmit={submit(moveCategory)} class="contents">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="groupId" value={g.value} />
                <DropdownMenu.Item>
                  {#snippet child({ props })}
                    <button type="submit" {...props} class="{props.class} w-full">{g.label}</button>
                  {/snippet}
                </DropdownMenu.Item>
              </form>
            {/each}
          </DropdownMenu.SubContent>
        </DropdownMenu.Sub>
        <DropdownMenu.Item>
          {#snippet child({ props })}
            <a href={hashHref("/transactions", { category: c.name })} {...props}><ListIcon />View transactions</a>
          {/snippet}
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <form onsubmit={submit(deleteCategory)} class="contents">
          <input type="hidden" name="id" value={c.id} />
          <DropdownMenu.Item variant="destructive" disabled={!!(c.transactions || c.rules)}>
            {#snippet child({ props })}
              <button type="submit" {...props} class="{props.class} w-full"><TrashIcon />{c.transactions || c.rules ? "In use — merge instead" : "Delete"}</button>
            {/snippet}
          </DropdownMenu.Item>
        </form>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </li>
{/snippet}

{#each sections as sec (sec.kind)}
  {#if sec.groups.length}
  <section class="mb-6">
    <header class="mb-3 flex items-baseline gap-2">
      <h2 class="text-sm font-semibold">{sec.title}</h2>
      <span class="text-muted-foreground text-xs">{sec.note}</span>
    </header>
<div class="columns-1 gap-4 lg:columns-2 2xl:columns-3">
  {#each sec.groups as g (g.id)}
    {@const cats = g.categories.filter((c) => match(c.name))}
    {#if cats.length || match(g.name) || !search.trim()}
      <div class="mb-4 break-inside-avoid">
        <Panel title={g.name} flush>
          {#snippet meta()}
            <span>{g.categories.length}</span>
          {/snippet}
          {#snippet actions()}
            <Button variant="ghost" size="icon" class="text-muted-foreground size-7" aria-label="Add a category to {g.name}"
              onclick={() => (job = { kind: "newCategory", groupId: g.id, groupName: g.name })}>
              <PlusIcon class="size-4" />
            </Button>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                {#snippet child({ props })}
                  <Button {...props} variant="ghost" size="icon" class="text-muted-foreground -mr-1.5 size-7" aria-label="Group menu for {g.name}">
                    <MoreIcon class="size-4" />
                  </Button>
                {/snippet}
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="end" class="w-48">
                <DropdownMenu.Item onSelect={() => (job = { kind: "renameGroup", id: g.id, name: g.name })}><PencilIcon />Rename</DropdownMenu.Item>
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger>Holds</DropdownMenu.SubTrigger>
                  <DropdownMenu.SubContent class="w-40">
                    {#each KINDS as k (k.value)}
                      <form onsubmit={submit(updateGroup)} class="contents">
                        <input type="hidden" name="id" value={g.id} />
                        <input type="hidden" name="kind" value={k.value} />
                        <DropdownMenu.Item disabled={g.kind === k.value}>
                          {#snippet child({ props })}
                            <button type="submit" {...props} class="{props.class} w-full">{k.label}{g.kind === k.value ? " ✓" : ""}</button>
                          {/snippet}
                        </DropdownMenu.Item>
                      </form>
                    {/each}
                  </DropdownMenu.SubContent>
                </DropdownMenu.Sub>
                <DropdownMenu.Separator />
                <form onsubmit={submit(deleteGroup)} class="contents">
                  <input type="hidden" name="id" value={g.id} />
                  <DropdownMenu.Item variant="destructive">
                    {#snippet child({ props })}
                      <button type="submit" {...props} class="{props.class} w-full"><TrashIcon />Delete group</button>
                    {/snippet}
                  </DropdownMenu.Item>
                </form>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          {/snippet}
          {#if cats.length}
            <ul>{#each cats as c (c.id)}{@render categoryRow(c)}{/each}</ul>
          {:else}
            <p class="text-muted-foreground px-4 py-3 text-xs">{search ? "No match here" : "Empty — add a category with +"}</p>
          {/if}
        </Panel>
      </div>
    {/if}
  {/each}
</div>
  </section>
  {/if}
{/each}

<div class="columns-1 gap-4 lg:columns-2 2xl:columns-3">
  {#if tree.ungrouped.some((c) => match(c.name))}
    <div class="mb-4 break-inside-avoid">
      <Panel title="No group" flush>
        {#snippet meta()}<span>Move these into a group to keep reports tidy</span>{/snippet}
        <ul>{#each tree.ungrouped.filter((c) => match(c.name)) as c (c.id)}{@render categoryRow(c)}{/each}</ul>
      </Panel>
    </div>
  {/if}

  {#if tree.stray.some((s) => match(s.name))}
    <div class="mb-4 break-inside-avoid">
      <Panel title="Used, but not a category yet" flush>
        {#snippet meta()}<span>Names on transactions that no category describes</span>{/snippet}
        <ul>
          {#each tree.stray.filter((s) => match(s.name)) as s (s.name)}
            <li class="grid h-11 grid-cols-[minmax(0,1fr)_3.5rem_auto] items-center gap-x-2 border-b pr-2.5 pl-4 last:border-0">
              <a href={hashHref("/transactions", { category: s.name })} class="min-w-0 truncate text-[0.9375rem] hover:underline">{s.name}</a>
              <span class="num text-right text-xs">{s.transactions.toLocaleString("en-GB")}</span>
              <Button size="sm" variant="outline" class="h-7" onclick={() => { strayGroup = tree.groups[0]?.id ?? ""; job = { kind: "fileStray", name: s.name }; }}>
                Add to a group
              </Button>
            </li>
          {/each}
        </ul>
      </Panel>
    </div>
  {/if}
</div>

{#if !total && !tree.stray.length}
  <Panel>
    <EmptyState icon={TagsIcon} title="No categories yet" body="Start with a group like Food, then add categories like Groceries to it.">
      {#snippet action()}
        <Button onclick={() => { groupKind = "expense"; job = { kind: "newGroup" }; }}>Create a group</Button>
      {/snippet}
    </EmptyState>
  </Panel>
{/if}

<Dialog.Root open={!!job} onOpenChange={(o) => !o && (job = null)}>
  <Dialog.Content class="sm:max-w-md">
    {#if job?.kind === "newGroup"}
      <Dialog.Header><Dialog.Title>New group</Dialog.Title></Dialog.Header>
      <form onsubmit={submit(createGroup)} class="grid gap-4">
        <div class="grid gap-2"><Label for="g-name">Name</Label><Input id="g-name" name="name" placeholder="Food" required autofocus /></div>
        <div class="grid gap-2">
          <Label for="g-kind">Holds</Label>
          <AppSelect id="g-kind" name="kind" bind:value={groupKind} options={KINDS} />
        </div>
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>Create</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "renameGroup"}
      <Dialog.Header><Dialog.Title>Rename group</Dialog.Title></Dialog.Header>
      <form onsubmit={submit(updateGroup)} class="grid gap-4">
        <input type="hidden" name="id" value={job.id} />
        <Input name="name" value={job.name} required autofocus />
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>Save</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "newCategory"}
      <Dialog.Header>
        <Dialog.Title>New category</Dialog.Title>
        <Dialog.Description>In {job.groupName}</Dialog.Description>
      </Dialog.Header>
      <form onsubmit={submit(createCategory)} class="grid gap-4">
        <input type="hidden" name="groupId" value={job.groupId ?? ""} />
        <Input name="name" placeholder="Groceries" required autofocus />
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>Add</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "renameCategory"}
      <Dialog.Header>
        <Dialog.Title>Rename “{job.from}”</Dialog.Title>
        <Dialog.Description>Changes it on every transaction, rule and widget.</Dialog.Description>
      </Dialog.Header>
      <form onsubmit={submit(renameCategory)} class="grid gap-3">
        <input type="hidden" name="from" value={job.from} />
        <Input name="to" bind:value={renameTo} required autofocus list="category-names" />
        <datalist id="category-names">{#each allNames as n (n)}<option value={n}></option>{/each}</datalist>
        {#if mergeTarget}
          <p class="text-xs text-[var(--pending)]">“{renameTo.trim()}” already exists — “{job.from}” will be merged into it.</p>
        {/if}
        <Dialog.Footer class="mt-1"><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>{mergeTarget ? "Merge" : "Rename"}</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "look"}
      <Dialog.Header>
        <Dialog.Title>Colour and emoji</Dialog.Title>
        <Dialog.Description><CategoryBadge name={job.name} icon={lookIcon || null} color={lookColor || null} /></Dialog.Description>
      </Dialog.Header>
      <form onsubmit={submit(setCategoryLook)} class="grid gap-4">
        <input type="hidden" name="id" value={job.id} />
        <input type="hidden" name="color" value={lookColor} />
        <div class="grid gap-2">
          <Label>Colour</Label>
          <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
            {#each Object.entries(CATEGORY_COLORS) as [key, css] (key)}
              <button type="button" role="radio" aria-checked={lookColor === key} aria-label={key} title={key}
                class="size-7 rounded-full ring-offset-2 ring-offset-[var(--background)] {lookColor === key ? 'ring-foreground ring-2' : ''}"
                style="background: {css}" onclick={() => (lookColor = key)}></button>
            {/each}
            <button type="button" role="radio" aria-checked={!lookColor} class="text-muted-foreground h-7 rounded-full border px-2.5 text-xs {lookColor ? '' : 'ring-foreground ring-2'}" onclick={() => (lookColor = "")}>None</button>
          </div>
        </div>
        <div class="grid gap-2">
          <Label for="look-icon">Emoji</Label>
          <Input id="look-icon" name="icon" bind:value={lookIcon} placeholder="Type or pick one" class="w-40" autocomplete="off" />
          <div class="flex flex-wrap gap-0.5">
            {#each EMOJI as e (e)}
              <button type="button" class="hover:bg-muted grid size-8 place-items-center rounded-md text-base {lookIcon === e ? 'bg-muted ring-foreground/40 ring-1' : ''}" onclick={() => (lookIcon = e)}>{e}</button>
            {/each}
          </div>
        </div>
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>Save</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "fileStray"}
      <Dialog.Header>
        <Dialog.Title>Add “{job.name}”</Dialog.Title>
        <Dialog.Description>Makes it a category so it shows up in pickers and groups.</Dialog.Description>
      </Dialog.Header>
      <form onsubmit={submit(createCategory)} class="grid gap-4">
        <input type="hidden" name="name" value={job.name} />
        <AppSelect name="groupId" bind:value={strayGroup} options={groupOptions} />
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>Add</Button></Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
