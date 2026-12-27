<script lang="ts">
  import { untrack } from "svelte";
  import { count, importAgain } from "#lib/count.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { planUndo, type Plan } from "#lib/bank/index.ts";
  import { formatNumber } from "#lib/numbers.ts";
  import NothingDialog from "./nothing-dialog.svelte";
  import PreviewDialog, { FOCUS, showPreview } from "./preview-dialog.svelte";
  import PreviewTable, { STATUS } from "./preview-table.svelte";

  let {
    conn,
    busy,
    failed,
    onconfirm,
    onclose,
  }: {
    conn: { id: string; label: string; provider: string };
    busy: boolean;
    failed: string | null;
    onconfirm: (plan: Plan) => void;
    onclose: () => void;
  } = $props();

  let shown = untrack(() => planUndo(db.store, conn.id));
  const at = shown?.at;
  const now = $derived(busy ? shown : planUndo(db.store, conn.id));
  const undone = $derived(now?.at !== at);
  const view = $derived.by(() => (undone ? shown : (shown = now)));

  $effect(() => {
    if (undone) onclose();
  });

  let chosen = $state<string | null>(null);
  const tab = $derived(view?.accounts.find((a) => a.id === chosen) ?? view?.accounts[0]);
  const lookOf = (category: string | null) => db.ledger.categoryByName.get(category ?? "")?.body;

  function select(id: string) {
    chosen = id;
    showPreview();
  }
</script>

{#snippet summary()}
  <section class="grid gap-2" aria-labelledby="i-accounts">
    <h3 id="i-accounts" class="text-sm font-semibold">Accounts</h3>
    <div class="overflow-hidden rounded-xs border">
      <table class="table-lines w-full text-[0.9375rem]">
        <thead>
          <tr class="th border-b">
            <th class="w-full max-w-0 py-1.5 pl-3 font-medium">Account</th>
            <th class="py-1.5 text-right font-medium max-sm:hidden xl:max-2xl:hidden">Now</th>
            <th class="py-1.5 pr-3 text-right font-medium">After</th>
          </tr>
        </thead>
        <tbody>
          {#each view!.accounts as a (a.id)}
            {@const current = view!.accounts.length > 1 && a.id === tab?.id}
            <tr class="border-b transition-colors last:border-0 {current ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]'}">
              <td class="w-full max-w-0 p-0!">
                <button type="button" aria-pressed={current} title={a.title} onclick={() => select(a.id)}
                  class="{FOCUS} grid min-h-13 w-full content-center px-3 py-1.5 text-left leading-5">
                  <span class="truncate font-medium">{a.title}</span>
                  <span class="text-xs font-medium {STATUS.missing.text}">{a.after == null ? `Deleted with its ${count(a.rows.length, "transaction")}` : `${formatNumber(a.rows.length)} deleted`}</span>
                </button>
              </td>
              <td class="num text-muted-foreground pl-3 text-right whitespace-nowrap max-sm:hidden xl:max-2xl:hidden">{formatMoney(a.before, a.currency)}</td>
              <td class="num pr-3 pl-3 text-right font-medium whitespace-nowrap">{a.after == null ? "—" : formatMoney(a.after, a.currency)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="text-muted-foreground text-sm">{importAgain(view!.removed)}</p>
    {#if view!.changed}
      <p class="text-sm font-medium {STATUS.edited.text}">Your changes to {count(view!.changed, "transaction")} will be lost.</p>
    {/if}
  </section>
{/snippet}

{#snippet lead()}<BankLogo provider={conn.provider} class="size-10" />{/snippet}

{#if view && tab}
  <PreviewDialog
    title="Undo last import" about="{showDeviceTime(view.at)} · {conn.label}" {lead} short={view.removed <= 12} tabs={view.accounts} current={tab.id} onselect={select} aside={summary} {busy} error={failed}
    action="Delete {count(view.removed, 'transaction')}" destructive ready onconfirm={() => view && onconfirm(view.plan)} {onclose}
  >
    {#key tab.id}
      <PreviewTable title={tab.title} rows={tab.rows} counts={tab.counts} {lookOf} removing />
    {/key}
  </PreviewDialog>
{:else}
  <NothingDialog title="Undo last import" about={conn.label} {lead} text="Nothing to undo" {onclose} />
{/if}
