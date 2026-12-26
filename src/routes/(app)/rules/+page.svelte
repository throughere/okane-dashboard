<script lang="ts">
  import * as Sheet from "#lib/components/ui/sheet/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import AppSelect, { type Option } from "#lib/components/app/app-select.svelte";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import XIcon from "@lucide/svelte/icons/x";
  import SearchIcon from "@lucide/svelte/icons/search";
  import RefreshIcon from "@lucide/svelte/icons/refresh-cw";
  import WandIcon from "@lucide/svelte/icons/wand-sparkles";
  import FlaskIcon from "@lucide/svelte/icons/flask-conical";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { createRule, updateRule, toggleRule, deleteRule, applyRules, previewRule, type RuleInput } from "#lib/client/commands/index.ts";

  const data = $derived(pages.rules(db.ledger));
  const act = new Action();

  type Rule = ReturnType<typeof pages.rules>["rules"][number];
  type Cond = { field: string; op: string; value: string };

  let editing = $state<Rule | null>(null);
  let creating = $state(false);
  const open = $derived(!!editing || creating);
  const pending = $derived(act.pending);
  let draft = $state<Cond[]>([]);
  let setCategory = $state("");
  let match = $state<"all" | "any">("all");
  let search = $state("");
  let view = $state<"all" | "unused" | "off">("all");
  let preview = $state<{ count: number; rows: { description: string; amount: number }[] } | null>(null);

  const blank = (): Cond => ({ field: "description", op: "contains", value: "" });

  const visible = $derived.by(() => {
    let list = data.rules;
    if (view === "unused") list = list.filter((r) => r.enabled && r.matched === 0);
    if (view === "off") list = list.filter((r) => !r.enabled);
    const q = search.trim().toLowerCase();
    if (q)
      list = list.filter((r) =>
        `${r.name} ${r.conditions.map((c) => c.value).join(" ")} ${r.set_category ?? ""}`.toLowerCase().includes(q),
      );
    return list;
  });

  function openCreate() {
    draft = [blank()];
    setCategory = "";
    match = "all";
    preview = null;
    act.reset();
    creating = true;
  }
  function openEdit(r: Rule) {
    draft = r.conditions.length ? r.conditions.map((c) => ({ ...c })) : [blank()];
    setCategory = r.set_category ?? "";
    match = r.match === "any" ? "any" : "all";
    preview = null;
    act.reset();
    editing = r;
  }
  function close() {
    editing = null;
    creating = false;
  }

  function ruleInput(f: FormData): RuleInput {
    const fields = f.getAll("field").map(String);
    const ops = f.getAll("op").map(String);
    const values = f.getAll("value").map(String);
    return {
      name: f.get("name"),
      priority: f.get("priority"),
      conditions: fields.map((field, i) => ({ field, op: ops[i] ?? "", value: values[i] ?? "" })),
      match: f.get("match"),
      setCategory: f.get("set_category"),
      setDescription: f.get("set_description"),
      setExcluded: editing?.set_excluded ?? null,
    };
  }

  async function save(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const what = (e.submitter as HTMLElement | null)?.dataset.act;
    const r = editing;
    if (what === "preview") {
      const input = ruleInput(f);
      const p = await act.task(async () => previewRule(db.ledger, input));
      if (p) preview = { count: p.previewCount, rows: p.preview };
      return;
    }
    const ch =
      what === "remove" && r ? await act.run((l) => deleteRule(l, { id: r.id }))
        : r ? await act.run((l) => updateRule(l, { ...ruleInput(f), id: r.id }))
        : await act.run((l) => createRule(l, ruleInput(f)));
    if (ch) close();
  }

  async function toggle(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    await act.run((l) => toggleRule(l, f as never));
  }

  async function rerun(e: SubmitEvent) {
    e.preventDefault();
    await act.run((l) => applyRules(l));
  }

  const fieldOptions = $derived<Option[]>(data.fields.map((f) => ({ value: f.id, label: f.label })));
  const opsFor = (field: string): Option[] => {
    const kinds =
      field === "amount" ? ["number", "any"]
        : field === "direction" || field === "provider" ? ["any"]
        : field === "mcc" ? ["any", "list", "number"]
        : ["text", "any", "list"];
    return data.ops.filter((o) => kinds.includes(o.kind)).map((o) => ({ value: o.id, label: o.label }));
  };
  const categoryOptions = $derived<Option[]>([
    { value: "", label: "Don’t change" },
    ...data.categories.map((c) => ({ value: c.name, label: c.name, group: c.group ?? "Other" })),
  ]);

  const fieldLabel = (id: string) => data.fields.find((f) => f.id === id)?.label.replace(" (from bank)", "") ?? id;
  const opLabel = (id: string) => data.ops.find((o) => o.id === id)?.label ?? id;
</script>

<svelte:head><title>Rules · Okane</title></svelte:head>

<PageChrome
  title="Rules"
  help={{
    title: "Rules",
    body: [
      "A rule sets a category or payee, or hides a transaction, when its conditions match.",
      "The lowest number runs first and the first match wins. Changes you make by hand always win over rules.",
    ],
  }}
  figures={[
    { label: "Categorised", value: `${data.totalComputed.toLocaleString("en-GB")} of ${data.total.toLocaleString("en-GB")}` },
  ]}
>
  {#snippet controls()}
    <div class="relative w-36 shrink-0 md:w-56">
      <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      <Input bind:value={search} placeholder="Search rules" class="h-8 pl-8" />
    </div>
    <div class="bg-muted inline-flex shrink-0 rounded-md p-0.5">
      {#each [{ v: "all", l: "All", n: data.rules.length }, { v: "unused", l: "Unused", n: data.rules.filter((r) => r.enabled && !r.matched).length }, { v: "off", l: "Off", n: data.rules.filter((r) => !r.enabled).length }] as t (t.v)}
        <button
          type="button"
          class="flex h-7 items-center gap-1.5 rounded-[0.3125rem] px-2.5 text-[0.9375rem] font-medium transition-colors {view === t.v
            ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-[oklch(0.3_0.01_265)]'
            : 'text-muted-foreground hover:text-foreground'}"
          onclick={() => (view = t.v as typeof view)}
        >
          {t.l}<span class="text-muted-foreground num text-xs">{t.n}</span>
        </button>
      {/each}
    </div>
    {#if data.unmatched}
      <a
        href="/transactions#category=__none"
        class="text-muted-foreground hover:text-foreground inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[0.9375rem] hover:bg-muted max-sm:hidden"
      >
        {data.unmatched} uncategorised <ArrowRightIcon class="size-3.5" />
      </a>
    {/if}
  {/snippet}
  {#snippet actions()}
    <form onsubmit={rerun}>
      <Button type="submit" size="sm" variant="ghost" class="text-muted-foreground gap-1.5" disabled={pending}>
        <RefreshIcon class="size-4 {pending ? 'animate-spin' : ''}" /> Re-run
      </Button>
    </form>
    <Button size="sm" class="gap-1.5" onclick={openCreate}><PlusIcon class="size-4" /> Rule</Button>
  {/snippet}
</PageChrome>

{#if act.error && !open}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{:else if act.success && !open}
  <p class="text-muted-foreground mb-4 text-sm" role="status">{act.success}</p>
{/if}

<Panel flush>
  {#if visible.length}
    <div class="th hidden h-10 grid-cols-[3rem_minmax(0,1fr)_6rem_3.5rem] items-center gap-x-3 border-b md:grid">
      <span class="pl-4">#</span>
      <span>Rule</span>
      <span class="pr-4 text-right">Matches</span>
      <span></span>
    </div>
    {#each visible as r (r.id)}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        class="hover:bg-muted/50 grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b px-4 py-3 transition-colors last:border-0 md:grid-cols-[3rem_minmax(0,1fr)_6rem_3.5rem] md:gap-y-0 md:px-0 md:py-0 md:h-11 {r.enabled ? '' : 'opacity-55'}"
        onclick={() => openEdit(r)}
      >
        <span class="text-muted-foreground num hidden pl-4 text-[0.9375rem] md:block">{r.priority}</span>
        <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] md:flex-nowrap">
          <span class="shrink-0 font-medium max-md:w-full md:max-w-64 md:truncate">{r.name}</span>
          <span class="text-muted-foreground flex min-w-0 flex-wrap items-center gap-1.5 text-xs md:flex-nowrap md:truncate">
            {#each r.conditions as c, i (i)}
              {#if i}<span class={r.match === "any" ? "text-foreground font-medium" : ""}>{r.match === "any" ? "or" : "and"}</span>{/if}
              <span class="shrink-0">{c.field === "direction" ? "" : `${fieldLabel(c.field)} ${opLabel(c.op)}`}</span>
              <span class="text-foreground bg-muted rounded-[0.3125rem] px-1.5 py-0.5 text-xs leading-4 break-all md:max-w-48 md:shrink md:truncate md:break-normal">{c.field === "direction" ? (c.value === "in" ? "money in" : "money out") : c.value}</span>
            {/each}
          </span>
          {#if r.set_category}
            <ArrowRightIcon class="text-muted-foreground size-3.5 shrink-0" />
            <span class="bg-card text-foreground shrink-0 rounded-[0.3125rem] border px-1.5 py-px text-xs leading-4 font-medium">{r.set_category}</span>
          {:else if r.set_description}
            <ArrowRightIcon class="text-muted-foreground size-3.5 shrink-0" />
            <span class="text-muted-foreground shrink-0 text-xs">renames to “{r.set_description}”</span>
          {/if}
        </div>
        <div class="row-span-2 flex items-center justify-end gap-3 md:row-span-1 md:pr-4">
          <span class="num w-10 text-right text-[0.9375rem] {r.matched ? '' : 'text-muted-foreground'}">{r.matched.toLocaleString("en-GB")}</span>
        </div>
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
        <form onsubmit={toggle} class="flex justify-end max-md:hidden md:pr-4" onclick={(e) => e.stopPropagation()}>
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="enabled" value={String(!r.enabled)} />
          <Switch size="sm" checked={r.enabled} aria-label="Rule enabled"
            onclick={(e) => (e.currentTarget as HTMLElement).closest("form")?.requestSubmit()} />
        </form>
      </div>
    {/each}
  {:else}
    <EmptyState
      icon={WandIcon}
      title={search || view !== "all" ? "No rules here" : "No rules yet"}
      body={search || view !== "all" ? "Try another search or view." : "A rule puts matching transactions into a category for you, e.g. Payee contains “rozetka” → Shopping. It applies to old and new transactions."}
    >
      {#snippet action()}
        {#if !search && view === "all"}<Button onclick={openCreate}>Create a rule</Button>{/if}
      {/snippet}
    </EmptyState>
  {/if}
</Panel>

<Sheet.Root {open} onOpenChange={(o) => !o && close()}>
  <Sheet.Content side="right" class="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
    {#if open}
      {@const r = editing}
      <form onsubmit={save} class="flex min-h-0 flex-1 flex-col">
        {#if r}<input type="hidden" name="id" value={r.id} />{/if}
        <Sheet.Header class="border-b px-6 py-5">
          <Sheet.Description class="text-xs">
            {r ? `Rule · matches ${r.matched.toLocaleString("en-GB")} transactions` : "New rule"}
          </Sheet.Description>
          <Sheet.Title class="sr-only">{r?.name ?? "New rule"}</Sheet.Title>
          <input
            name="name"
            value={r?.name ?? ""}
            placeholder="Name this rule"
            required
            class="placeholder:text-muted-foreground/70 w-full bg-transparent pr-8 text-lg font-semibold tracking-[-0.01em] outline-none"
          />
        </Sheet.Header>

        <div class="grid flex-1 content-start gap-7 overflow-y-auto px-6 py-6">
          <section class="grid gap-3">
            <div class="flex items-center gap-2">
              <h3 class="eyebrow">When</h3>
              <Segmented size="xs" items={[{ value: "all", label: "all" }, { value: "any", label: "any" }]} bind:value={match} />
              <h3 class="eyebrow">of these match</h3>
              <input type="hidden" name="match" value={match} />
            </div>
            {#each draft as cond, i (i)}
              <div class="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-2 sm:grid-cols-[16.5rem_minmax(0,1fr)_2rem]">
                <div class="grid grid-cols-2 gap-2">
                  <AppSelect name="field" options={fieldOptions} bind:value={draft[i].field}
                    onchange={() => { if (!opsFor(draft[i].field).some((o) => o.value === draft[i].op)) draft[i].op = opsFor(draft[i].field)[0].value; }} />
                  <AppSelect name="op" options={opsFor(cond.field)} bind:value={draft[i].op} />
                </div>
                <div class="min-w-0 max-sm:col-start-1 max-sm:row-start-2">
                  {#if cond.field === "direction"}
                    <AppSelect name="value" options={[{ value: "in", label: "Money in" }, { value: "out", label: "Money out" }]} bind:value={draft[i].value} placeholder="Choose" />
                  {:else if cond.field === "provider"}
                    <AppSelect name="value" options={data.providers.map((p) => ({ value: p, label: p, bank: p }))} bind:value={draft[i].value} placeholder="Choose" />
                  {:else}
                    <Input name="value" bind:value={draft[i].value} placeholder={cond.op === "in" ? "5411, 5499, 5812" : "rozetka"} class="h-8" />
                  {/if}
                </div>
                <Button
                  type="button" variant="ghost" size="icon" class="text-muted-foreground size-8 max-sm:col-start-2 max-sm:row-start-1"
                  disabled={draft.length === 1}
                  onclick={() => (draft = draft.filter((_, j) => j !== i))}
                  aria-label="Remove condition"
                >
                  <XIcon class="size-4" />
                </Button>
              </div>
              {#if i < draft.length - 1}
                <span class="text-muted-foreground -my-1 text-xs">{match === "any" ? "or" : "and"}</span>
              {/if}
            {/each}
            <div class="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" class="h-8 gap-1.5" onclick={() => (draft = [...draft, blank()])}>
                <PlusIcon class="size-3.5" /> Condition
              </Button>
              <Button type="submit" size="sm" variant="ghost" class="h-8 gap-1.5" data-act="preview" formnovalidate disabled={pending}>
                <FlaskIcon class="size-3.5" /> Test
              </Button>
            </div>

            {#if preview}
              <div class="bg-muted/50 rounded-md border">
                <p class="border-b px-3 py-2 text-xs font-medium">
                  Matches {preview.count.toLocaleString("en-GB")} transactions{preview.count > preview.rows.length ? ` · first ${preview.rows.length}` : ""}
                </p>
                {#each preview.rows as p, i (i)}
                  <div class="flex items-center justify-between gap-4 px-3 py-1.5 text-xs">
                    <span class="truncate">{p.description}</span>
                    <span class="num shrink-0 {p.amount > 0 ? 'text-[var(--viz-income)]' : p.amount < 0 ? 'text-[var(--viz-expense)]' : ''}">{p.amount.toLocaleString("en-GB", { minimumFractionDigits: 2 }).replace("-", "−")}</span>
                  </div>
                {/each}
              </div>
            {/if}
          </section>

          <section class="grid gap-3">
            <h3 class="eyebrow">Then</h3>
            <div class="grid gap-1.5">
              <Label for="r-cat" class="text-muted-foreground text-xs font-normal">Set category</Label>
              <AppCombobox id="r-cat" name="set_category" options={categoryOptions} bind:value={setCategory} searchPlaceholder="Find a category" />
            </div>
            <div class="grid gap-1.5">
              <Label for="r-desc" class="text-muted-foreground text-xs font-normal">Rename to</Label>
              <Input id="r-desc" name="set_description" value={r?.set_description ?? ""} placeholder="Keep the bank’s payee" class="h-8" />
            </div>
            <div class="grid gap-1.5">
              <Label for="r-prio" class="text-muted-foreground text-xs font-normal">Order</Label>
              <div class="flex items-center gap-3">
                <Input id="r-prio" name="priority" type="number" value={String(r?.priority ?? 100)} class="num h-8 w-24" />
                <span class="text-muted-foreground text-xs">Lower runs first; the first match wins.</span>
              </div>
            </div>
          </section>

          {#if act.error}
            <p class="text-destructive text-sm" role="alert">{act.error}</p>
          {/if}
        </div>

        <footer class="flex items-center gap-2 border-t px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {#if r}
            <Button type="submit" variant="ghost" class="text-destructive hover:text-destructive" data-act="remove" formnovalidate disabled={pending}>
              Delete
            </Button>
          {/if}
          <Button type="button" variant="outline" class="ml-auto" onclick={close}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : r ? "Save" : "Create rule"}</Button>
        </footer>
      </form>
    {/if}
  </Sheet.Content>
</Sheet.Root>
