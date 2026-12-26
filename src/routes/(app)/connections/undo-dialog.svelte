<script lang="ts">
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { showDeviceTime } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { planUndo, type Plan, type UndoPlan } from "#lib/bank/index.ts";
  import { counted } from "./figures-table.svelte";
  import PreviewDialog, { FOCUS, showPreview } from "./preview-dialog.svelte";
  import PreviewTable, { STATUS } from "./preview-table.svelte";

  let {
    conn,
    busy,
    failed,
    onconfirm,
    oncancel,
  }: {
    conn: { id: string; label: string; provider: string };
    busy: boolean;
    failed: string | null;
    onconfirm: (plan: Plan) => void;
    oncancel: () => void;
  } = $props();

  let shown: UndoPlan | null = null;
  const view = $derived.by(() => (busy ? shown : (shown = planUndo(db.store, conn.id))));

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
            <th class="py-1.5 text-right font-medium max-sm:hidden lg:max-xl:hidden">Now</th>
            <th class="py-1.5 pr-3 text-right font-medium">After</th>
          </tr>
        </thead>
        <tbody>
          {#each view!.accounts as a (a.id)}
            {@const current = a.id === tab?.id}
            <tr class="border-b transition-colors last:border-0 {current ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]'}">
              <td class="w-full max-w-0 p-0!">
                <button type="button" aria-pressed={current} title={a.title} onclick={() => select(a.id)}
                  class="{FOCUS} grid min-h-13 w-full content-center px-3 py-1.5 text-left leading-5">
                  <span class="truncate font-medium">{a.title}</span>
                  <span class="truncate text-xs font-medium {STATUS.missing.text}">{a.rows.length.toLocaleString("en-GB")} deleted{a.after == null ? ", and the account" : ""}</span>
                </button>
              </td>
              <td class="num text-muted-foreground pl-3 text-right whitespace-nowrap max-sm:hidden lg:max-xl:hidden">{formatMoney(a.before, a.currency)}</td>
              <td class="num pr-3 pl-3 text-right font-medium whitespace-nowrap">{a.after == null ? "—" : formatMoney(a.after, a.currency)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="text-muted-foreground text-sm">Import the same files again to get these transactions back.</p>
    {#if view!.changed}
      <p class="text-sm font-medium {STATUS.edited.text}">{counted(view!.changed, "transaction")} {view!.changed === 1 ? "has" : "have"} changes you made by hand. Those won’t come back.</p>
    {/if}
  </section>
{/snippet}

<PreviewDialog
  description="Check which transactions the undo deletes before you confirm it."
  tabs={view?.accounts ?? []} current={tab?.id} onselect={select} aside={view ? summary : undefined} {busy} error={failed}
  note={view ? null : "Nothing to undo"} action={busy ? "Deleting…" : view ? `Delete ${counted(view.removed, "transaction")}` : "Delete"}
  destructive ready={!!view} onconfirm={() => view && onconfirm(view.plan)} {oncancel}
>
  {#snippet heading()}
    <BankLogo provider={conn.provider} class="size-6" />{conn.label} · Undo last import{view ? `, ${showDeviceTime(view.at)}` : ""}
  {/snippet}

  {#if tab}
    {#key tab.id}
      <PreviewTable title={tab.title} rows={tab.rows} counts={tab.counts} {lookOf} removing />
    {/key}
  {/if}
</PreviewDialog>
