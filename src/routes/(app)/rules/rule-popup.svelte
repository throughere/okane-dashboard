<script lang="ts">
  import { count } from "#lib/count.ts";
  import { tick, untrack } from "svelte";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import { Action, errorMessage } from "#lib/client/action.svelte.ts";
  import { createRule, deleteRule, newId, ruleTransactions, same, updateRule, withCategory } from "#lib/client/commands/index.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { takeFresh } from "#lib/client/form.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Money from "#lib/components/app/money.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { drillHref } from "#lib/drill.ts";
  import { PROVIDER_LABELS } from "#lib/engine/pages.ts";
  import { formatNumber, swapPoint } from "#lib/numbers.ts";
  import { type Rule, type RulesPage } from "./rule-text.ts";

  let { rule, data, onclose }: { rule: Rule | null; data: RulesPage; onclose: () => void } = $props();

  const MORE = 50;
  const blank = () => ({ field: "description", op: "contains", value: "" });
  const read = (r: Rule | null) => ({
    name: r?.typedName ?? "",
    enabled: r?.enabled ?? true,
    match: (r?.match === "any" ? "any" : "all") as "all" | "any",
    conditions: r?.conditions.length ? r.conditions.map(({ field, op, value }) => ({ field: field as string, op: op as string, value: field === "amount" ? swapPoint(value).replace(/^-/, "−") : value })) : [blank()],
    setCategory: r?.set_category ?? "",
    setDescription: r?.set_description ?? "",
    setExcluded: r?.set_excluded === true,
    priority: String(r?.priority ?? 100),
  });

  const id = newId();
  let open = $state(true);
  let asking = $state(false);
  let shown = $state(MORE);
  let made = $state("");
  let seen = $state.raw(untrack(() => read(rule)));
  const form = $state(untrack(() => read(rule)));
  const live = $derived(rule && (data.rules.find((r) => r.id === rule.id) ?? rule));
  $effect.pre(() => {
    const now = live && read(live);
    if (now) untrack(() => (seen = takeFresh(form, seen, now)));
  });
  const typed = $derived({ ...form, conditions: form.conditions.map((c) => (c.field === "amount" ? { ...c, value: swapPoint(c.value) } : c)) });
  const act = new Action();
  const removal = new Action();

  const fields = $derived<Option[]>(data.fields.map((f) => ({ value: f.id, label: f.label })));
  const opsFor = (field: string): Option[] => {
    const kinds =
      field === "amount" ? ["number", "any"]
        : field === "direction" || field === "provider" ? ["any"]
        : field === "mcc" ? ["any", "list", "number"]
        : ["text", "any", "list"];
    return data.ops.filter((o) => kinds.includes(o.kind)).map((o) => ({ value: o.id, label: o.label }));
  };
  const categories = $derived<Option[]>([
    { value: "", label: "Don’t change" },
    ...data.categories.map((c) => ({ value: c.name, label: c.icon ? `${c.icon} ${c.name}` : c.name, group: c.group ?? "No group" })),
    ...(form.setCategory && form.setCategory !== made && !data.categories.some((c) => c.name === form.setCategory) ? [{ value: form.setCategory, label: form.setCategory, group: "Not in your list" }] : []),
  ]);
  const EXAMPLE: Record<string, string> = { description: "Bolt", category: "Groceries", mcc: "5411", amount: "−500", account: "Cash" };
  const LIST: Record<string, string> = { description: "Bolt, Uber", mcc: "5411, 5499" };

  const found = $derived.by(() => {
    const { conditions } = form;
    if (!conditions.some((c) => c.value.trim())) return null;
    try {
      return { ...ruleTransactions(db.ledger, { ...typed, id: rule?.id }), problem: null };
    } catch (e) {
      return { rows: [], others: 0, problem: errorMessage(e) };
    }
  });
  const href = $derived(live?.matched && live.matched === found?.rows.length && same(form, seen) ? drillHref({ label: live.name, rule: live.id, counted: true }) : null);

  const listed = (field: string) => field === "direction" || field === "provider";

  let chose = untrack(() => (rule?.conditions.length ?? 0) > 1);
  function guessMatch() {
    const { conditions: [{ field }, ...rest] } = form;
    if (!chose) form.match = rest.length && field !== "amount" && form.conditions.every((c) => c.field === field && !c.op.startsWith("not_")) ? "any" : "all";
  }

  function pickField(c: (typeof form.conditions)[number], field: string) {
    if (listed(field) || listed(c.field)) c.value = "";
    c.field = field;
    if (!opsFor(field).some((o) => o.value === c.op)) c.op = opsFor(field)[0].value;
    guessMatch();
    act.reset();
  }

  async function addCondition() {
    form.conditions.push(blank());
    guessMatch();
    await tick();
    document.getElementById(`${matchMedia("(pointer: coarse)").matches ? "r-field" : "r-value"}-${form.conditions.length - 1}`)?.focus();
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (await act.run((l) => withCategory(l, made, rule ? updateRule(l, { ...typed, id: rule.id }) : createRule(l, { ...typed, id })))) open = false;
  }

  async function remove() {
    if (!rule || !(await removal.run((l) => deleteRule(l, { id: rule.id })))) return;
    asking = false;
    open = false;
  }
</script>

<Popup bind:open title={live?.name ?? "New rule"} size="lg" error={act.error} busy={act.pending} class="mt-4 max-h-[calc(100dvh-2rem)] sm:mt-[8dvh] sm:max-h-[calc(92dvh-1rem)]" onsubmit={save} onclosed={onclose} focus={rule ? undefined : "r-value-0"} oninput={() => act.reset()} bodyClass="gap-5">
  <div class="flex items-start gap-2">
    <Field label="Name" for="r-name" class="flex-1">
      <Input id="r-name" bind:value={form.name} placeholder={form.setCategory || form.setDescription} autocomplete="off" />
    </Field>
    {#if rule}
      <Field label="On" for="r-on">
        <span class="flex h-8 items-center touch:h-10"><Switch id="r-on" bind:checked={form.enabled} /></span>
      </Field>
    {/if}
  </div>

  <section class="grid gap-2">
    <div class="flex h-7 items-center gap-2 text-sm font-medium">
      When
      {#if form.conditions.length > 1}
        <Segmented label="When" size="xs" items={[{ value: "all", label: "all" }, { value: "any", label: "any" }]} bind:value={form.match} onchange={() => (chose = true)} />
        of these match
      {/if}
    </div>
    {#each form.conditions as c, i (i)}
      <div class="grid grid-cols-2 items-center gap-2 sm:grid-cols-[11rem_10.5rem_minmax(0,1fr)]">
        <AppSelect id="r-field-{i}" label="Field" options={fields} value={c.field} onchange={(v) => pickField(c, v)} />
        <AppSelect label="Match" options={opsFor(c.field)} bind:value={c.op} onchange={() => { guessMatch(); act.reset(); }} />
        <div class="flex min-w-0 items-center gap-2 max-sm:col-span-2">
          {#if c.field === "direction"}
            <AppSelect id="r-value-{i}" options={[{ value: "in", label: "Money in" }, { value: "out", label: "Money out" }]} bind:value={c.value} placeholder="Choose" onchange={() => act.reset()} />
          {:else if c.field === "provider"}
            <AppSelect id="r-value-{i}" options={data.providers.map((p) => ({ value: p, label: PROVIDER_LABELS[p] ?? p, bank: p }))} bind:value={c.value} placeholder="Choose" onchange={() => act.reset()} />
          {:else}
            <Input id="r-value-{i}" bind:value={c.value} placeholder={(c.op === "in" && LIST[c.field]) || EXAMPLE[c.field]} aria-label="Value" autocomplete="off" />
          {/if}
          {#if form.conditions.length > 1}
            <Button type="button" variant="ghost" size="icon" class="text-muted-foreground touch:size-10 size-8 shrink-0" aria-label="Remove condition" onclick={(e) => { e.currentTarget.closest<HTMLElement>("[role=dialog]")?.focus(); form.conditions.splice(i, 1); guessMatch(); act.reset(); }}>
              <XIcon class="size-4" />
            </Button>
          {/if}
        </div>
      </div>
    {/each}
    <Button type="button" variant="outline" class="gap-1.5 justify-self-start" onclick={addCondition}>
      <PlusIcon class="size-4" /> Condition
    </Button>
  </section>

  <section class="grid gap-x-4 gap-y-3 sm:grid-cols-2">
    <p class="-mb-1.5 text-sm font-medium sm:col-span-2">Then</p>
    <div class="grid min-w-0 gap-1">
      <label for="r-category" class="text-muted-foreground text-xs">Category</label>
      <AppCombobox id="r-category" options={categories} bind:value={form.setCategory} add="Category" bind:made onchange={() => act.reset()} />
    </div>
    <div class="grid min-w-0 gap-1">
      <label for="r-desc" class="text-muted-foreground text-xs">Payee</label>
      <Input id="r-desc" bind:value={form.setDescription} placeholder="Don’t change" autocomplete="off" />
    </div>
    <label class="border-input dark:bg-input/30 flex h-8 cursor-pointer items-center justify-between gap-4 rounded-md border px-2.5 touch:h-10">
      Leave out of totals
      <Switch bind:checked={form.setExcluded} onCheckedChange={() => act.reset()} aria-label="Leave out of totals" />
    </label>
    {#if data.rules.some((r) => r.id !== rule?.id)}
      <label class="flex h-8 items-center gap-3 text-sm font-medium touch:h-10">
        Priority
        <Input id="r-priority" bind:value={form.priority} inputmode="numeric" class="num w-20" />
        <span class="text-muted-foreground text-xs font-normal">Lower goes first</span>
      </label>
    {/if}
  </section>

  {#if found && !(found.problem && act.error)}
    <div class="bg-muted/40 rounded-xs border text-[0.9375rem]">
      <p class="num flex flex-wrap gap-x-2 px-3 py-1.5" role="status">
        {#if found.problem}
          {found.problem}
        {:else}
          {@const total = count(found.rows.length, "transaction")}
          {#if href}<a {href} class="font-medium underline decoration-muted-foreground underline-offset-4 hover:decoration-current">{total}</a>{:else}<span class="font-medium">{total}</span>{/if}
          {#if !form.enabled && found.rows.length}<span class="text-muted-foreground">when on</span>{/if}
          {#if found.others}<span class="text-muted-foreground">{formatNumber(found.others)} already set by earlier rules</span>{/if}
        {/if}
      </p>
      {#if found.rows.length}
        <ul class="overflow-y-auto border-t" style:max-height="max(9rem, calc(100dvh - {38 + 2.5 * form.conditions.length}rem))" onscroll={({ currentTarget: u }) => { if (u.scrollTop + u.clientHeight * 2 > u.scrollHeight) shown += MORE; }}>
          {#each found.rows.slice(0, shown) as { tx: t, payee } (t.id)}
            <li class="grid h-8 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 px-3 max-sm:h-12 max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:content-center">
              <span class="num text-muted-foreground max-sm:order-last max-sm:text-xs">{showDay(t.day)}</span>
              <span class="truncate">{payee || "No payee"}</span>
              <Money value={t.amount} currency={t.currency} />
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#snippet start()}
    {#if rule}<Button variant="destructive-ghost" onclick={() => { removal.reset(); asking = true; }}>Delete</Button>{/if}
  {/snippet}
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>{rule ? "Save" : "Add"}</Button>
  {/snippet}
</Popup>

{#if live}
  <Confirm bind:open={asking} title="Delete “{live.name}”?" busy={removal.pending} error={removal.error} onconfirm={remove} />
{/if}
