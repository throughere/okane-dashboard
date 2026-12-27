<script lang="ts" module>
  export type Group = { id: string; name: string; kind: string; categories: unknown[] };

  export const KINDS = [
    { value: "expense", label: "Spending" },
    { value: "income", label: "Income" },
    { value: "transfer", label: "Transfers" },
  ];
  export const kindOf = (kind: string) => (KINDS.some((k) => k.value === kind) ? kind : "expense");
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { Action } from "#lib/client/action.svelte.ts";
  import { createGroup, deleteGroup, newId, updateGroup } from "#lib/client/commands/index.ts";
  import { takeFresh } from "#lib/client/form.ts";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  let { group, tree, onclose }: { group: Group | null; tree: { groups: Group[] }; onclose: () => void } = $props();

  const live = $derived(group && (tree.groups.find((g) => g.id === group.id) ?? group));
  const read = () => ({ name: live?.name ?? "", kind: kindOf(live?.kind ?? "expense") });

  const id = newId();
  let open = $state(true);
  let asking = $state(false);
  let seen = read();
  const form = $state(read());
  $effect.pre(() => {
    const now = live && read();
    if (now) untrack(() => (seen = takeFresh(form, seen, now)));
  });
  const act = new Action();
  const removal = new Action();

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (await act.run((l) => (group ? updateGroup(l, { ...form, id: group.id }) : createGroup(l, { ...form, id })))) open = false;
  }

  async function remove() {
    if (!group || !(await removal.run((l) => deleteGroup(l, { id: group.id })))) return;
    asking = false;
    open = false;
  }
</script>

<Popup bind:open title={live?.name ?? "New group"} error={act.error} busy={act.pending} onsubmit={save} onclosed={onclose} oninput={() => act.reset()}>
  <Field label="Name" for="g-name">
    <Input id="g-name" bind:value={form.name} placeholder="Food" autocomplete="off" />
  </Field>
  <Field label="Type">
    <Segmented label="Type" full items={KINDS} bind:value={form.kind} />
  </Field>

  {#snippet start()}
    {#if group}<Button variant="destructive-ghost" onclick={() => { removal.reset(); asking = true; }}>Delete</Button>{/if}
  {/snippet}
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>{group ? "Save" : "Add"}</Button>
  {/snippet}
</Popup>

{#if live}
  <Confirm bind:open={asking} title="Delete “{live.name}”?" body={live.categories.length ? "Its categories stay." : undefined}
    busy={removal.pending} error={removal.error} onconfirm={remove} />
{/if}
