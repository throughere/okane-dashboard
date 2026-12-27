<script lang="ts">
  import { count } from "#lib/count.ts";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import WandIcon from "@lucide/svelte/icons/wand-sparkles";
  import { Action } from "#lib/client/action.svelte.ts";
  import { toggleRule } from "#lib/client/commands/index.ts";
  import { hash } from "#lib/client/hash-params.svelte.ts";
  import { keepPlace } from "#lib/client/place.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import ColumnSearch from "#lib/components/app/column-search.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import SearchField from "#lib/components/app/search-field.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { drillHref } from "#lib/drill.ts";
  import { NO_CATEGORY, pages } from "#lib/engine/index.ts";
  import { hasWords } from "#lib/fold.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import RulePopup from "./rule-popup.svelte";
  import { thenText, whenParts, whenText, type Rule } from "./rule-text.ts";

  type View = "all" | "unused" | "off";

  const data = $derived(pages.rules(db.ledger));
  const rules = $derived(data.rules);
  const ordered = $derived(rules.length > 1 && rules[0].priority !== rules[rules.length - 1].priority);
  const looks = $derived(new Map(data.categories.map((c) => [c.name, c])));
  const phone = new IsMobile(1024);
  const place = keepPlace("rules");
  let width = $state(0);
  const narrow = $derived(phone.current || (width > 0 && width < 900));

  let editing = $state<Rule | "new" | null>(null);
  let view = $state<View>("all");
  let search = $state(hash.get("then") ?? "");
  const find = $state({ on: "", priority: "", name: "", when: "", then: hash.get("then") ?? "" });
  const switching = new SvelteMap<string, { enabled: boolean }>();
  const kept = new SvelteSet<string>();

  const isOn = (r: Rule) => switching.get(r.id)?.enabled ?? r.enabled;
  const IN: Record<View, (r: Rule) => boolean> = {
    all: () => true,
    unused: (r) => r.enabled && !r.matched,
    off: (r) => !r.enabled,
  };
  const views = $derived((narrow ? (["all", "unused", "off"] as const) : (["all", "unused"] as const)).map((v) => ({ value: v, label: { all: "All", unused: "Unused", off: "Off" }[v], count: rules.filter(IN[v]).length })));

  const visible = $derived(
    rules.filter((r) => {
      const stays = kept.has(r.id);
      if (!stays && !(narrow || view !== "off" ? IN[view](r) : true)) return false;
      const name = r.name, when = whenText(data, r), then = thenText(r);
      const asked = hash.get("then"), theirs = r.set_category === asked;
      if (narrow) return search && search === asked ? theirs : hasWords(`${name} ${when} ${then}`, search);
      if (!stays && find.on && r.enabled !== (find.on === "on")) return false;
      if (ordered && !String(r.priority).startsWith(find.priority.trim())) return false;
      return hasWords(name, find.name) && hasWords(when, find.when) && (find.then && find.then === asked ? theirs : hasWords(then, find.then));
    }),
  );
  const matched = $derived.by(() => {
    const ids = new Set(visible.map((r) => r.id));
    return db.ledger.txs.filter((t) => t.rule?.ruleIds.some((id) => ids.has(id))).length;
  });

  async function toggle(r: Rule, enabled: boolean) {
    kept.add(r.id);
    const want = { enabled };
    switching.set(r.id, want);
    const act = new Action(true);
    if (!(await act.run((l) => toggleRule(l, { id: r.id, enabled }))) && rules.find((x) => x.id === r.id)?.enabled === enabled) act.reset();
    if (switching.get(r.id) === want) switching.delete(r.id);
  }

  function press(e: MouseEvent, r: Rule) {
    if (!(e.target as Element).closest("a, [data-switch]")) editing = r;
  }

  const ON = [{ value: "", label: "All" }, { value: "on", label: "On" }, { value: "off", label: "Off" }];
  const FIRST = 2;
  const COLUMNS = $derived(ordered ? "grid grid-cols-[3.75rem_4.75rem_minmax(0,0.9fr)_minmax(0,2fr)_minmax(0,1.35fr)_8rem]" : "grid grid-cols-[3.75rem_minmax(0,0.9fr)_minmax(0,2fr)_minmax(0,1.35fr)_8rem]");
  const CELL = "flex min-w-0 items-center gap-2 leading-6";
  const WRAP = "flex min-w-0 flex-wrap content-center items-center gap-x-2 gap-y-1 overflow-hidden py-1.5 leading-6";
</script>

<svelte:head><title>Rules · Okane</title></svelte:head>

<PageChrome
  title="Rules"
  help={{ title: "Rules", body: ["If two rules set the same thing, the lower priority number wins. Your own changes always stay."] }}
  controls={rules.length ? controls : undefined}
  fillControls
>
  {#snippet actions()}
    {#if rules.length}<Button size="sm" class="gap-1.5" onclick={() => (editing = "new")}><PlusIcon class="size-4" /> Rule</Button>{/if}
  {/snippet}
</PageChrome>

{#snippet controls()}
  {#if narrow}<SearchField bind:value={search} label="Search rules" />{/if}
  <Segmented label="Show" items={views} bind:value={view} onchange={() => kept.clear()} />
  {#if data.unmatched}
    <a href="/transactions#category={NO_CATEGORY}" class="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[0.9375rem] max-sm:hidden">
      {formatNumber(data.unmatched)} uncategorised <ArrowRightIcon class="size-3.5" />
    </a>
  {/if}
{/snippet}

{#snippet power(r: Rule)}
  <Checkbox bind:checked={() => isOn(r), (v) => toggle(r, v)} aria-label={r.name} class="relative size-[1.125rem] after:absolute after:-inset-3" />
{/snippet}

{#snippet amount(r: Rule, cls: string)}
  {#if r.matched}
    <a href={drillHref({ label: r.name, rule: r.id, counted: true })} title="Show these transactions" class="{cls} focus-visible:ring-ring -mr-1 rounded-sm px-1 outline-none underline-offset-4 hover:underline focus-visible:ring-2">{formatNumber(r.matched)}</a>
  {:else}
    <span class="{cls} text-muted-foreground">0</span>
  {/if}
{/snippet}

{#snippet when(r: Rule)}
  {#each whenParts(data, r).slice(0, FIRST) as p, i (i)}
    <span class="flex max-w-full items-center gap-2">
      {#if p.join || p.what}<span class="text-muted-foreground shrink-0">{p.join} {p.what}</span>{/if}
      <span class="bg-muted min-w-8 truncate rounded-sm px-1.5">{p.value}</span>
      {#if i === FIRST - 1 && r.conditions.length > FIRST}<span class="text-muted-foreground num shrink-0">+{r.conditions.length - FIRST}</span>{/if}
    </span>
  {/each}
{/snippet}

{#snippet then(r: Rule)}
  {#if r.set_category}
    <CategoryBadge class="max-w-full shrink-0" name={r.set_category} icon={looks.get(r.set_category)?.icon} color={looks.get(r.set_category)?.color} />
  {/if}
  {#if r.set_description}<span class="max-w-full truncate"><span class="text-muted-foreground">Payee:</span> {r.set_description}</span>{/if}
  {#if r.set_excluded}<span class="text-muted-foreground shrink-0 rounded-sm border px-1.5 text-xs">Left out</span>{/if}
{/snippet}

<div bind:clientWidth={width}></div>
{#if !rules.length}
  <Panel class="flex-1" bodyClass="flex">
    <EmptyState icon={WandIcon} title="No rules yet">
      {#snippet action()}<Button onclick={() => (editing = "new")}><PlusIcon class="size-4" /> Rule</Button>{/snippet}
    </EmptyState>
  </Panel>
{:else if narrow}
  <div class="bg-card -m-4 flex flex-1 flex-col md:-m-6">
    {#each visible as r (r.id)}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="active:bg-muted/50 grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 border-b px-4 py-2.5 text-[0.9375rem] md:px-6 {isOn(r) ? '' : 'text-muted-foreground'}" onclick={(e) => press(e, r)}>
        <span class="flex h-7 items-center" data-switch>{@render power(r)}</span>
        <button type="button" class="focus-visible:ring-ring truncate rounded-sm text-left leading-7 font-medium outline-none focus-visible:ring-2">{r.name}</button>
        {@render amount(r, "num -my-1 min-w-9 py-1 text-right leading-7")}
        <span class="text-muted-foreground col-start-2 line-clamp-2 text-xs break-words">{whenText(data, r)}</span>
        {#if ordered}<span class="text-muted-foreground num text-right text-xs">Priority {r.priority}</span>{/if}
        <span class="col-span-2 col-start-2 mt-1 flex min-w-0 items-center gap-2">{@render then(r)}</span>
      </div>
    {:else}
      <EmptyState icon={SearchXIcon} title="Nothing found" />
    {/each}
    <div class="bg-card sticky bottom-0 mt-auto pb-[env(safe-area-inset-bottom)] text-[0.9375rem] font-semibold">
      <div class="bg-muted/50 num flex h-11 items-center justify-between border-t px-4 md:px-6">
        <span>Total <span class="text-muted-foreground ml-2 font-normal">{count(visible.length, "rule")}</span></span>
        <span>{formatNumber(matched)}</span>
      </div>
    </div>
  </div>
{:else}
  <Panel flush class="min-h-96 flex-1 low:min-h-0" bodyClass="relative">
    <div {@attach place} class="absolute inset-0 overflow-auto low:static low:overflow-visible">
      <table class="table-lines flex min-h-full flex-col text-[0.9375rem]">
        <thead class="bg-card sticky top-0 z-10">
          <tr class="{COLUMNS} h-10 border-b">
            <td class="hover:bg-muted/50 relative p-0! {find.on ? 'bg-accent' : ''}">
              <AppSelect options={ON} bind:value={find.on} label="On or off" onchange={() => kept.clear()} class="absolute inset-0 h-full! rounded-none border-0 bg-transparent! justify-center px-0 pt-0.5 pb-0 [&>svg]:hidden text-[0.9375rem] focus-visible:ring-inset {find.on ? '' : 'text-muted-foreground'}" />
            </td>
            {#if ordered}<ColumnSearch bind:value={find.priority} label="priority" tight class="px-1 text-center" />{/if}
            <ColumnSearch bind:value={find.name} label="rule" class="px-3" />
            <ColumnSearch bind:value={find.when} label="when" class="px-3" />
            <ColumnSearch bind:value={find.then} label="then" class="px-3" />
            <td></td>
          </tr>
          <tr class="{COLUMNS} th h-10 border-b">
            <th class="{CELL} justify-center pl-3 font-medium">On</th>
            {#if ordered}<th class="{CELL} justify-center font-medium">Priority</th>{/if}
            <th class="{CELL} font-medium">Rule</th>
            <th class="{CELL} font-medium">When</th>
            <th class="{CELL} font-medium">Then</th>
            <th class="{CELL} justify-end pr-4 font-medium">Transactions</th>
          </tr>
        </thead>
        <tbody class="flex flex-1 flex-col">
          {#each visible as r (r.id)}
            <tr class="{COLUMNS} hover:bg-muted/50 min-h-10 shrink-0 cursor-pointer border-b transition-colors {isOn(r) ? '' : 'text-muted-foreground'}" onclick={(e) => press(e, r)}>
              <td class="{CELL} justify-center pl-3" data-switch>{@render power(r)}</td>
              {#if ordered}<td class="{CELL} num text-muted-foreground justify-center">{r.priority}</td>{/if}
              <td class={CELL}>
                <button type="button" title={r.name} class="focus-visible:ring-ring min-w-0 truncate rounded-sm text-left font-medium outline-none focus-visible:ring-2">{r.name}</button>
              </td>
              <td class={WRAP} title={whenText(data, r)}>{@render when(r)}</td>
              <td class={WRAP} title={thenText(r)}>{@render then(r)}</td>
              <td class="{CELL} pr-4">{@render amount(r, "num ml-auto")}</td>
            </tr>
          {/each}
          {#if visible.length}
            <tr class="{COLUMNS} flex-1" aria-hidden="true">{#each { length: ordered ? 6 : 5 } as _}<td></td>{/each}</tr>
          {:else}
            <tr class="flex flex-1"><td class="flex flex-1"><EmptyState icon={SearchXIcon} title="Nothing found" /></td></tr>
          {/if}
        </tbody>
        <tfoot class="bg-card sticky bottom-0 z-10">
          <tr class="{COLUMNS} bg-muted/50 num h-11 border-t font-semibold">
            <td class="{CELL} {ordered ? 'col-span-3' : 'col-span-2'}"><span class="w-[3.75rem] shrink-0 text-center">Total</span></td>
            <td class="{CELL} text-muted-foreground font-normal">{count(visible.length, "rule")}</td>
            <td></td>
            <td class="{CELL} justify-end pr-4">{formatNumber(matched)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </Panel>
{/if}

{#if editing}
  {#key editing}
    <RulePopup rule={editing === "new" ? null : editing} {data} onclose={() => (editing = null)} />
  {/key}
{/if}
