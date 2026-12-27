<script lang="ts">
  import { count } from "#lib/count.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import XIcon from "@lucide/svelte/icons/x";
  import { currencyAlpha } from "#lib/currency.ts";
  import { showRange } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { localDay } from "#lib/time.ts";
  import { accountOf, belongsTo, planImport, previewStatements, sameName, type AccountDraft, type ImportPlan, type PreviewCounts, type PreviewStatus, type Statement } from "#lib/bank/index.ts";
  import type { Tx } from "#lib/engine/ledger.ts";
  import PreviewDialog, { FOCUS, showPreview } from "./preview-dialog.svelte";
  import PreviewTable from "./preview-table.svelte";

  export type Picked = { name: string; statement: Statement };

  let {
    conn,
    files,
    busy,
    failed,
    onconfirm,
    onclose,
  }: {
    conn: { id: string; label: string; provider: string; accounts: { id: string }[] };
    files: Picked[];
    busy: boolean;
    failed: string | null;
    onconfirm: (p: ImportPlan) => void;
    onclose: () => void;
  } = $props();

  type Entry = AccountDraft & { was: string | null; before: string; given: string; part: string };
  type Tab = {
    id: string;
    title: string;
    file?: number | null;
    rows: { tx: Tx; status: PreviewStatus | null }[];
    counts?: PreviewCounts;
  };

  const UNASSIGNED = "unassigned";
  const HOVER = "hover:bg-foreground/[0.04]";
  const CELL = `${FOCUS} ${HOVER} w-full rounded-none border-0 bg-transparent pl-3 text-[0.9375rem] dark:bg-transparent dark:hover:bg-foreground/[0.04] disabled:text-muted-foreground disabled:opacity-100 disabled:[&_svg]:opacity-40`;

  const currencies = $derived([...new Set(files.map((f) => f.statement.currency))]);
  const filesIn = (currency: number) => files.flatMap((f, n) => (f.statement.currency === currency ? [n] : []));
  const blank = (currency: number, title = "", part = ""): Entry => ({ id: crypto.randomUUID(), title, currency, was: null, before: title, given: title, part });
  const partsIn = (currency: number) => [...new Set(filesIn(currency).map((n) => files[n].statement.part ?? ""))];

  function startingAccounts(): Entry[] {
    const all = db.ledger.accounts.filter((a) => a.parentId === conn.id);
    const place = new Map(conn.accounts.map((a, i) => [a.id, i]));
    const stored = all
      .filter((a) => currencies.includes(a.body.currency))
      .sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0))
      .map((a) => ({ id: a.id, title: a.label, currency: a.body.currency, was: a.label, before: a.label, given: a.label, part: "" }));
    const names = all.map((a) => a.label);
    const suggest = (part: string, currency: number) => {
      const free = [part, `${part} ${currencyAlpha(currency)}`].find((name) => !names.some((n) => sameName(n, name))) ?? "";
      names.push(free);
      return blank(currency, free, part);
    };
    const missing = currencies.filter((c) => !stored.some((a) => a.currency === c));
    return [...stored, ...missing.flatMap((c) => (partsIn(c).length > 1 ? partsIn(c).map((part) => (part ? suggest(part, c) : blank(c))) : [blank(c)]))];
  }

  let accounts = $state(startingAccounts());

  // svelte-ignore state_referenced_locally
  const short = files.reduce((n, f) => n + f.statement.rows.length, 0) <= 12;
  let chosen = $state<Record<number, string>>({});
  const picks = $derived(files.map((f, n) => accounts.find((a) => a.id === chosen[n] && a.currency === f.statement.currency && (a.title.trim() || a.before.trim()))?.id ?? ""));
  let removing = $state<Record<string, boolean>>({});
  let opened = $state<number | null>(null);
  const openFile = $derived(opened != null && !picks[opened] ? opened : null);

  const number = (n: number) => n.toLocaleString("en-GB");
  const lookOf = (category: string | null) => db.ledger.categoryByName.get(category ?? "")?.body;

  const filesOf = (id: string) => picks.filter((p) => p === id).length;
  const inUse = (a: Entry) => a.was != null || picks.includes(a.id);
  const nameOf = (a: Entry) => a.title.trim() || (inUse(a) ? a.before.trim() : "");
  const changed = (a: Entry) => nameOf(a) !== (a.was?.trim() ?? "");
  const onlyOne = (a: Entry) => !accounts.some((o) => o.id !== a.id && o.currency === a.currency);
  const optionsFor = (currency: number) =>
    accounts.filter((a) => a.currency === currency && nameOf(a)).map((a) => ({ value: a.id, label: nameOf(a) }));

  const elsewhere = $derived(db.ledger.accounts.filter((a) => a.connection.id === conn.id && !accounts.some((o) => o.id === a.id)).map((a) => a.label));
  const entryOf = (id: string) => accounts.find((a) => a.id === id);
  const used = $derived(accounts.filter(inUse));
  const isTaken = (a: Entry, among = accounts) =>
    !!nameOf(a) && changed(a) && (elsewhere.some((label) => sameName(label, nameOf(a))) ||
      among.some((o) => sameName(nameOf(o), nameOf(a)) && (!changed(o) || accounts.indexOf(o) < accounts.indexOf(a))));

  function pickObvious(currency: number) {
    const named = accounts.filter((a) => a.currency === currency && nameOf(a));
    const added = named.filter((a) => a.was == null && !inUse(a));
    const left = filesIn(currency).filter((n) => !picks[n]);
    if (left.length === 1 && added.length === 1) return assign(left, added[0].id);
    const own = left.filter((n) => files[n].statement.part !== "Savings");
    if (named.length !== 1 || new Set(own.map((n) => files[n].statement.part)).size !== 1) return;
    if (named[0].was == null ? !named[0].given : own.every((n) => belongsTo(db.store, named[0].id, files[n].statement))) assign(own, named[0].id);
  }

  function period(s: Statement) {
    const days = s.rows.map((r) => localDay(r.date)).sort();
    return showRange(days[0], days[days.length - 1]).replaceAll(" ", "\u00a0").replace("–\u00a0", "– ");
  }

  const waiting = $derived(files.flatMap((f, n) => (picks[n] ? [] : [f.statement])));
  const loose = $derived({
    id: UNASSIGNED,
    title: "No account yet",
    file: openFile,
    rows: previewStatements(db.store, conn.id, openFile == null ? waiting : [files[openFile].statement]).map((tx) => ({ tx, status: null })),
  });

  let nextTab = UNASSIGNED;
  let planning = $state(false);
  let view = $state.raw<{ tab: string; tabs: Tab[]; plan: ImportPlan | null; failure: string | null }>({ tab: UNASSIGNED, tabs: [], plan: null, failure: null });
  const plan = $derived(view.plan);
  const tabs = $derived(view.tabs.map((t) => ({ ...t, title: entryOf(t.id)?.title.trim() || t.title })));
  const tab = $derived(tabs.find((t) => t.id === view.tab) ?? tabs[0]);

  $effect(() => {
    if (busy) return;
    const drafts = accounts.map((a) => ({ id: a.id, title: isTaken(a, used) ? `${nameOf(a)} ${a.id}` : nameOf(a), currency: a.currency }));
    const assigned = files.flatMap(({ statement }, n) => (picks[n] ? [{ statement, target: { accountId: picks[n] } }] : []));
    const removeMissing = Object.keys(removing).filter((id) => removing[id]);
    const rest = loose.rows.length ? [loose] : [];
    let current = true;
    const show = (p: ImportPlan | null, failure: string | null) => {
      if (!current) return;
      view = { tab: nextTab, tabs: p ? [...rest, ...p.accounts] : view.tabs, plan: p ?? view.plan, failure };
      planning = false;
    };
    planning = true;
    planImport(db.store, conn.id, assigned, { accounts: drafts, removeMissing }).then(
      (p) => show(p, null),
      (e) => show(null, e instanceof Error ? e.message : String(e)),
    );
    return () => (current = false);
  });

  function assign(targets: number[], id: string) {
    for (const n of targets) {
      removing[picks[n]] = false;
      chosen[n] = id;
    }
    removing[id] = false;
    opened = null;
    nextTab = id;
  }

  function showTab(id: string) {
    opened = null;
    nextTab = id;
    view = { ...view, tab: id };
    showPreview();
  }

  function showFile(n: number) {
    if (picks[n] || openFile === n) return showTab(picks[n] || UNASSIGNED);
    opened = n;
    nextTab = UNASSIGNED;
    showPreview();
  }

  const focusOn = (id: string) => document.getElementById(id)?.focus();
  const onTouch = () => matchMedia("(pointer: coarse)").matches;

  function focusNextStep() {
    const unnamed = accounts.find((a) => !nameOf(a));
    if (unnamed) return focusOn(`i-name-${unnamed.id}`);
    const n = picks.indexOf("");
    if (n < 0) return focusOn("i-confirm");
    const { currency } = files[n].statement;
    const group = filesIn(currency);
    focusOn(group.length > 1 && !group.some((g) => picks[g]) ? `i-all-${currency}` : `i-account-${n}`);
  }

  function onOpen(e: Event) {
    e.preventDefault();
    focusNextStep();
  }

  async function addAccount() {
    const a = blank(currencies.find((c) => !accounts.some((o) => o.currency === c)) ?? waiting[0]?.currency ?? currencies[0]);
    accounts.push(a);
    await tick();
    focusOn(`i-name-${a.id}`);
  }

  async function restoreName(a: Entry) {
    a.title = a.was ?? "";
    await tick();
    if (!onTouch()) focusOn(`i-name-${a.id}`);
  }

  async function removeAccount(a: Entry) {
    const next = onlyOne(a) ? [blank(a.currency)] : [];
    accounts.splice(accounts.indexOf(a), 1, ...next);
    await tick();
    focusOn(next.length && !onTouch() ? `i-name-${next[0].id}` : "i-add");
  }

  function setCurrency(a: Entry, currency: number) {
    a.currency = currency;
    pickObvious(currency);
  }

  function enterName(a: Entry) {
    if (a.title.trim()) a.before = a.title;
  }

  function leaveName(e: FocusEvent, a: Entry) {
    if (document.activeElement !== e.currentTarget && !a.title.trim()) a.title = nameOf(a);
  }

  function confirmName(e: KeyboardEvent, a: Entry) {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (nameOf(a) && !isTaken(a)) focusNextStep();
  }

  function startingPicks() {
    files.forEach(({ statement }, n) => {
      const { part, currency } = statement;
      const id = accountOf(db.store, conn.id, statement) ?? (part && accounts.find((a) => a.was == null && a.part === part && a.currency === currency)?.id);
      if (id) assign([n], id);
    });
    currencies.forEach(pickObvious);
    nextTab = UNASSIGNED;
    return [...picks];
  }

  const preset = startingPicks();
  const dirty = $derived(picks.some((id, n) => id !== preset[n]) || accounts.some((a) => nameOf(a) !== a.given));

  function onEscape(e: KeyboardEvent) {
    const focused = document.activeElement?.id;
    const a = accounts.find((o) => focused === `i-name-${o.id}`);
    if (a && a.title !== a.before) a.title = a.before;
    else if (a && !a.title.trim() && !onlyOne(a)) removeAccount(a);
    else if (dirty && focused !== "i-cancel" && !onTouch()) focusOn("i-cancel");
    else return;
    e.preventDefault();
  }

  const problem = $derived.by(() => {
    const taken = used.find((a) => isTaken(a, used));
    return taken ? `“${nameOf(taken)}” already exists` : view.failure;
  });
  const changes = $derived(plan ? plan.added + plan.removed + plan.renamed : 0);
  const idle = $derived(!!plan && !changes && !waiting.length && !problem);
  const error = $derived(problem ?? (waiting.length || idle ? null : failed));
  const note = $derived.by(() => {
    if (!accounts.some(nameOf)) return "Name an account to start";
    const unnamed = waiting.find((s) => !optionsFor(s.currency).length);
    if (unnamed) return `Name the ${currencyAlpha(unnamed.currency)} account`;
    if (waiting.length) return waiting.length === 1 ? "Choose an account" : "Choose accounts";
    if (idle) return "Nothing new to import";
    const added = plan?.accounts.filter((a) => a.isNew).length;
    const renamed = plan?.renamed;
    if (added) return `Adds ${count(added, "account")}${renamed ? ` and renames ${renamed}` : ""}`;
    return renamed ? `Renames ${count(renamed, "account")}` : null;
  });
  const action = $derived.by(() => {
    if (busy) return "Importing…";
    if (!plan || !changes || waiting.length) return "Import";
    const add = plan.added ? `Import ${count(plan.added, "transaction")}` : "";
    if (plan.removed) return add ? `${add}, delete ${number(plan.removed)}` : `Delete ${count(plan.removed, "transaction")}`;
    return add || "Save account names";
  });
</script>

{#snippet lead()}<BankLogo provider={conn.provider} class="size-10" />{/snippet}

<PreviewDialog
  title="Import {count(new Set(files.map((f) => f.name)).size, 'file')}" about={conn.label} {lead} {short}
  {tabs} current={tab?.id} onselect={showTab} {busy} guarded={dirty} {error} {note} {action}
  {idle} destructive={!!plan?.removed && !plan.added} ready={!planning && !problem && !waiting.length && !!changes}
  onconfirm={() => plan && onconfirm(plan)} {onclose} onopen={onOpen} onescape={onEscape}
>
  {#if tab}
    {#key tab.file ?? tab.id}
      <PreviewTable title={tab.title} rows={tab.rows} counts={tab.counts} {lookOf}
        removing={removing[tab.id] ?? false} onremoving={(v) => (removing[tab.id] = v)} />
    {/key}
  {/if}

  {#snippet aside()}
    <section class="grid gap-2" aria-labelledby="i-accounts">
      <h3 id="i-accounts" class="text-sm font-semibold">Accounts</h3>
      <div class="overflow-hidden rounded-xs border">
        <table class="table-lines w-full table-fixed text-[0.9375rem]">
          <colgroup><col /><col class="w-20 2xl:w-26" /><col class="w-22 lg:w-20" /></colgroup>
          <thead>
            <tr class="th border-b">
              <th class="py-1.5 pl-3 font-medium">Name</th>
              <th class="py-1.5 font-medium">Currency</th>
              <th class="py-1.5 pr-10 text-right font-medium lg:pr-8">Files</th>
            </tr>
          </thead>
          <tbody>
            {#each accounts as a (a.id)}
              {@const title = a.title.trim()}
              {@const taken = isTaken(a)}
              {@const renamed = a.was != null && changed(a)}
              {@const tag = taken ? (inUse(a) ? null : "Already exists") : renamed ? `Was ${a.was}` : title && !waiting.length && !inUse(a) ? "Not added" : null}
              <tr class="border-b">
                <td class="p-0!">
                  <div class="flex flex-wrap items-center ring-inset {taken ? 'ring-destructive ring-2' : 'has-[input:focus-visible]:ring-ring has-[input:focus-visible]:ring-2'}">
                    <Input id="i-name-{a.id}" bind:value={a.title} placeholder={nameOf(a) || "Account name"} aria-label="Account name" autocomplete="off"
                      aria-invalid={taken || undefined} aria-describedby={tag ? `i-tag-${a.id}` : undefined} title={title || undefined}
                      onfocus={() => enterName(a)} oninput={() => pickObvious(a.currency)} onblur={(e) => leaveName(e, a)} onkeydown={(e) => confirmName(e, a)}
                      class="{CELL} h-10 flex-1 basis-24 text-sm text-ellipsis focus-visible:ring-0 aria-invalid:ring-0 lg:h-8 md:text-[0.9375rem]" />
                    {#if tag}
                      <span id="i-tag-{a.id}" title={tag}
                        class="max-w-full truncate px-3 text-xs leading-6 font-medium {taken ? 'text-destructive' : renamed ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}">{tag}</span>
                    {/if}
                  </div>
                </td>
                <td class="p-0!">
                  <label for="i-currency-{a.id}" class="sr-only">Currency of {title || "new account"}</label>
                  <AppSelect id="i-currency-{a.id}" class="{CELL} data-[size=default]:h-10 lg:data-[size=default]:h-8" disabled={a.was != null} value={String(a.currency)}
                    options={currencies.map((c) => ({ value: String(c), label: currencyAlpha(c) }))} onchange={(v) => setCurrency(a, Number(v))} />
                </td>
                <td class="p-0!">
                  <div class="flex items-center justify-end gap-1 pr-1">
                    <span class="num {filesOf(a.id) ? '' : 'text-muted-foreground'}">{filesOf(a.id) || "—"}</span>
                    {#if renamed}
                      <Button type="button" size="icon" variant="ghost" class="size-8 text-amber-700 lg:size-6 dark:text-amber-400" title="Change back to {a.was}" aria-label="Change back to {a.was}"
                        onclick={() => restoreName(a)}><UndoIcon class="size-3.5" /></Button>
                    {:else if a.was == null && (title || !onlyOne(a))}
                      <Button type="button" size="icon" variant="ghost" class="text-muted-foreground size-8 lg:size-6" title="Remove" aria-label="Remove {title || 'new account'}"
                        onclick={() => removeAccount(a)}><XIcon class="size-3.5" /></Button>
                    {:else}
                      <span class="size-8 lg:size-6"></span>
                    {/if}
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        <button type="button" id="i-add" onclick={addAccount}
          class="{FOCUS} {HOVER} text-muted-foreground hover:text-foreground flex h-10 w-full items-center gap-1.5 px-3 text-[0.9375rem] transition-colors lg:h-8">
          <PlusIcon class="size-3.5" /> Account
        </button>
      </div>
    </section>

    <section class="grid gap-2" aria-labelledby="i-files">
      <h3 id="i-files" class="text-sm font-semibold">Files</h3>
      <div class="overflow-hidden rounded-xs border">
        <table class="table-lines w-full table-fixed text-[0.9375rem]">
          <colgroup><col /><col class="w-[44%]" /></colgroup>
          <thead>
            <tr class="th border-b">
              <th class="py-1.5 pl-3 font-medium">Period</th>
              <th class="py-1.5 font-medium">Account</th>
            </tr>
          </thead>
          <tbody>
            {#each currencies as currency (currency)}
              {@const own = filesIn(currency)}
              {@const alpha = currencyAlpha(currency)}
              {@const options = optionsFor(currency)}
              {#if own.length > 1}
                {@const mixed = own.some((n) => picks[n] !== picks[own[0]])}
                <tr class="bg-foreground/[0.035] border-b">
                  <td class="truncate pl-3 font-medium">All {alpha} files</td>
                  <td class="p-0!">
                    <label for="i-all-{currency}" class="sr-only">Account for all {alpha} files</label>
                    <AppSelect id="i-all-{currency}" class="{CELL} data-[size=default]:h-11 lg:data-[size=default]:h-8" {options} disabled={!options.length}
                      placeholder={!options.length ? `No ${alpha} account` : own.every((n) => picks[n]) ? "Mixed" : "Choose"} bind:value={() => (mixed ? "" : picks[own[0]]), (v) => assign(own, v)} />
                  </td>
                </tr>
              {/if}
              {#each own as n (n)}
                {@const { name, statement } = files[n]}
                <tr class="border-b last:border-0">
                  <td class="p-0!">
                    <button type="button" aria-pressed={openFile === n} title="{name} · {count(statement.rows.length, 'transaction')}" onclick={() => showFile(n)}
                      class="{FOCUS} {HOVER} aria-pressed:bg-foreground/[0.07] flex min-h-12 w-full flex-col justify-center py-1.5 pr-1 pl-3 text-left leading-[1.125rem] lg:min-h-11">
                      <span class="num font-medium whitespace-normal">{period(statement)}</span>
                      <span class="text-muted-foreground w-full truncate text-xs">{[own.length > 1 ? null : alpha, statement.part, name.replace(/\.(csv|xlsx|pdf)$/i, "")].filter(Boolean).join(" · ")}</span>
                    </button>
                  </td>
                  <td class="p-0!">
                    <label for="i-account-{n}" class="sr-only">Account for {period(statement)}, {[statement.part, name].filter(Boolean).join(", ")}</label>
                    <AppSelect id="i-account-{n}" class="{CELL} data-[size=default]:h-12 lg:data-[size=default]:h-11" {options} disabled={!options.length}
                      placeholder={options.length ? "Choose" : own.length > 1 ? "—" : `No ${alpha} account`} bind:value={() => picks[n], (v) => assign([n], v)} />
                  </td>
                </tr>
              {/each}
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/snippet}
</PreviewDialog>
