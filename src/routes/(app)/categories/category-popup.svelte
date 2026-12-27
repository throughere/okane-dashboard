<script lang="ts" module>
  export type Category = { id: string; name: string; color: string | null; icon: string | null; transactions: number; rules: number };
  export type Job = { category?: Category; stray?: string; groupId: string };
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { count } from "#lib/count.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { categoryNamed, createCategory, deleteCategory, fail, merge, mergeTarget, newId, renameCategory, updateCategory } from "#lib/client/commands/index.ts";
  import { takeFresh } from "#lib/client/form.ts";
  import { hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import ColourPicker from "./colour-picker.svelte";
  import EmojiPicker from "./emoji-picker.svelte";
  import { listCategories, type categoryTree } from "#lib/engine/categories.ts";

  let { job, tree, onclose }: { job: Job; tree: ReturnType<typeof categoryTree>; onclose: () => void } = $props();

  const saved = $derived([...tree.groups.flatMap((g) => g.categories.map((c) => ({ ...c, groupId: g.id }))), ...tree.ungrouped.map((c) => ({ ...c, groupId: "" }))]);
  const category = $derived(job.category && (saved.find((c) => c.id === job.category!.id) ?? { ...job.category, groupId: job.groupId }));
  const read = () => ({ name: category?.name ?? job.stray ?? "", groupId: category?.groupId ?? job.groupId, color: category?.color ?? "", icon: category?.icon ?? "" });

  const id = newId();
  let open = $state(true);
  let asking = $state(false);
  let target = $state("");
  let seen = read();
  const form = $state(read());
  $effect.pre(() => {
    const now = category && read();
    if (now) untrack(() => (seen = takeFresh(form, seen, now)));
  });
  const act = new Action();
  const removal = new Action();

  const from = $derived(category?.name ?? job.stray);
  const into = $derived(from ? (mergeTarget(db.ledger, from, form.name) ?? (job.stray === form.name.trim() ? (categoryNamed(db.ledger, form.name)?.body.name ?? null) : null)) : null);
  const groupOptions = $derived<Option[]>([...tree.groups.map((g) => ({ value: g.id, label: g.name })), { value: "", label: "No group" }]);
  const others = $derived<Option[]>(listCategories(db.ledger).filter((c) => c.name !== category?.name).map((c) => ({ value: c.name, label: c.icon ? `${c.icon} ${c.name}` : c.name, group: c.group ?? "No group" })));
  const uses = $derived(
    [
      { text: category?.transactions ? count(category.transactions, "transaction") : "", href: hashHref("/transactions", { category: category?.name }) },
      { text: category?.rules ? count(category.rules, "rule") : "", href: hashHref("/rules", { then: category?.name }) },
    ].filter((u) => u.text),
  );
  const moves = $derived(uses.length > 0 && !saved.some((c) => c.id !== category?.id && c.name === category?.name));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    const done = await act.run((l) =>
      category ? updateCategory(l, { ...form, id: category.id })
        : into ? renameCategory(l, { from, to: into })
        : job.stray ? merge(renameCategory(l, { from, to: form.name }), createCategory(l, { ...form, id }))
        : createCategory(l, { ...form, id }),
    );
    if (done) open = false;
  }

  async function remove() {
    if (!category) return;
    const { id, name } = category;
    if (!(await removal.run((l) => (!moves ? deleteCategory(l, { id }) : target ? renameCategory(l, { from: name, to: target }) : fail("Choose a category", "target"))))) return;
    asking = false;
    open = false;
  }
</script>

<Popup bind:open title={category?.name ?? (job.stray ? `Add “${job.stray}”` : "New category")} error={act.error} busy={act.pending} onsubmit={save} onclosed={onclose} oninput={() => act.reset()}>
  {#snippet lead()}
    <CategoryBadge name={form.name.trim() || "?"} icon={form.icon || null} color={form.color} bare />
  {/snippet}

  <Field label="Name" for="c-name">
    <Input id="c-name" bind:value={form.name} placeholder="Groceries" autocomplete="off" />
  </Field>
  {#if into}<p class="text-sm" role="status">“{from}” will become part of “{into}”</p>{/if}
  <div class="grid gap-4 {into ? 'opacity-40' : ''}" inert={!!into}>
    <Field label="Group" for="c-group">
      <AppSelect id="c-group" options={groupOptions} bind:value={form.groupId} />
    </Field>
    <Field label="Colour"><ColourPicker bind:value={form.color} /></Field>
    <Field label="Emoji"><EmojiPicker bind:value={form.icon} /></Field>
  </div>

  {#if uses.length}
    <p class="text-muted-foreground num">
      Used by {#each uses as u, i (u.href)}{i ? " and " : ""}<a href={u.href} class="text-foreground decoration-muted-foreground underline underline-offset-4 hover:decoration-current">{u.text}</a>{/each}
    </p>
  {/if}

  {#snippet start()}
    {#if category}<Button variant="destructive-ghost" onclick={() => { removal.reset(); target = ""; asking = true; }}>Delete</Button>{/if}
  {/snippet}
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>{into ? "Merge" : category ? "Save" : "Add"}</Button>
  {/snippet}
</Popup>

{#if category && moves}
  <Popup bind:open={asking} title="Delete “{category.name}”?" error={removal.error} busy={removal.pending}>
    <div class="grid min-w-0 gap-1.5">
      <label for="c-target" class="leading-snug font-medium">Move its {uses.map((u) => u.text).join(" and ")} to</label>
      <AppCombobox id="c-target" options={others} bind:value={target} onchange={() => removal.reset()} />
    </div>
    {#snippet footer()}
      <Button variant="ghost" disabled={removal.pending} onclick={() => (asking = false)}>Cancel</Button>
      <Button variant="destructive" disabled={removal.pending} onclick={remove}>Delete</Button>
    {/snippet}
  </Popup>
{:else if category}
  <Confirm bind:open={asking} title="Delete “{category.name}”?" busy={removal.pending} error={removal.error} onconfirm={remove} />
{/if}
