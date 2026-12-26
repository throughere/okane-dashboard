<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import { formatMoney } from "#lib/currency.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { approveMirrors, previewMirrors, type MirrorPlan, type MirrorPreview, type Plan } from "#lib/bank/index.ts";
  import PreviewDialog, { FOCUS, showPreview } from "./preview-dialog.svelte";
  import PreviewTable, { STATUS } from "./preview-table.svelte";

  let {
    busy,
    failed,
    onconfirm,
    oncancel,
  }: {
    busy: boolean;
    failed: string | null;
    onconfirm: (plan: Plan) => void;
    oncancel: () => void;
  } = $props();

  type View = MirrorPlan & { failure: string | null };

  const ABOUT: Record<string, string> = {
    jars: "Money you moved into your own jars and back. A jar with no withdrawals counts as a donation and is left out.",
    deposits: "Money you put into Monobank deposits and got back. Interest is not part of it.",
    bonds: "Money you put into Monobank bonds and got back. Interest is not part of it.",
    "bonds-usd": "Money you put into Monobank dollar bonds and got back. Interest is not part of it.",
    "revolut-invest": "Money you sent to Revolut investments and got back, in dollars at each day's exchange rate.",
  };
  const CHANGES = [["new", "new"], ["edited", "changed"], ["missing", "deleted"]] as const;

  function read(): View {
    try {
      return { ...previewMirrors(db.store, db.rates), failure: null };
    } catch (e) {
      return { plan: { puts: [], deletes: [] }, accounts: [], failure: e instanceof Error ? e.message : String(e) };
    }
  }

  let shown: View;
  const view = $derived.by(() => (busy ? shown : (shown = read())));

  let chosen = $state<string | null>(null);
  let declined = $state<Record<string, boolean>>({});

  const changesIn = ({ counts }: MirrorPreview) => counts.new + counts.edited + counts.missing;
  const plural = (n: number, noun: string) => `${n.toLocaleString("en-GB")} ${noun}${n === 1 ? "" : "s"}`;

  const tabs = $derived(view.accounts.map((a) => ({ ...a, id: a.mirror })));
  const tab = $derived(tabs.find((t) => t.id === chosen) ?? tabs.find(changesIn) ?? tabs[0]);
  const approved = $derived(view.accounts.filter((a) => changesIn(a) && !declined[a.mirror]));
  const changes = $derived(approved.reduce((n, a) => n + changesIn(a), 0));
  const added = $derived(approved.filter((a) => a.isNew).length);
  const changed = $derived(view.accounts.some(changesIn));

  const note = $derived.by(() => {
    if (!tabs.length) return null;
    if (!changed) return "Everything is up to date";
    if (!changes) return "Tick an account to approve its changes";
    return added ? `Adds ${plural(added, "account")}` : null;
  });
  const action = $derived(busy ? "Saving…" : changes ? `Approve ${plural(changes, "change")}` : changed ? "Approve" : "Nothing to change");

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
            {#if changed}<th class="w-10 min-w-10 py-1.5"><span class="sr-only">Approve</span></th>{/if}
            <th class="w-full max-w-0 py-1.5 pl-3 font-medium">Account</th>
            {#if changed}<th class="py-1.5 text-right font-medium max-sm:hidden lg:max-xl:hidden">Now</th>{/if}
            <th class="py-1.5 pr-3 text-right font-medium">{changed ? "After" : "Balance"}</th>
          </tr>
        </thead>
        <tbody>
          {#each view.accounts as a (a.mirror)}
            {@const off = !!declined[a.mirror]}
            {@const current = a.mirror === tab?.id}
            <tr class="border-b transition-colors last:border-0 {current ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]'}">
              {#if changed}
                <td class="p-0!">
                  {#if changesIn(a)}
                    <span class="grid place-items-center">
                      <Checkbox checked={!off} onCheckedChange={(v) => (declined[a.mirror] = v !== true)} aria-label="Approve {a.title}" />
                    </span>
                  {/if}
                </td>
              {/if}
              <td class="w-full max-w-0 p-0!">
                <button type="button" aria-pressed={current} title={a.title} onclick={() => select(a.mirror)}
                  class="{FOCUS} grid min-h-13 w-full content-center px-3 py-1.5 text-left leading-5">
                  <span class="truncate font-medium">{a.title}</span>
                  <span class="text-muted-foreground text-xs">
                    {#if off}
                      Left as it is
                    {:else if changesIn(a)}
                      {#each CHANGES.filter(([s]) => a.counts[s]) as [s, word], i (s)}{i ? " · " : ""}<span class="font-medium whitespace-nowrap {STATUS[s].text}">{a.counts[s].toLocaleString("en-GB")} {word}</span>{/each}
                    {:else}
                      Up to date
                    {/if}
                  </span>
                </button>
              </td>
              {#if changed}
                <td class="num text-muted-foreground pl-3 text-right whitespace-nowrap max-sm:hidden lg:max-xl:hidden">{a.isNew ? "—" : formatMoney(a.before, a.currency)}</td>
              {/if}
              <td class="num pr-3 pl-3 text-right font-medium whitespace-nowrap">{a.isNew && off ? "—" : formatMoney(off ? a.before : a.after, a.currency)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="text-muted-foreground text-sm">
      Worked out from the transfers on your cards.
      {#if changed}Untick an account to leave it as it is.{/if}
    </p>
  </section>
{/snippet}

<PreviewDialog
  description="Check what the update adds, changes and deletes before you approve it."
  {tabs} current={tab?.id} onselect={select} aside={tabs.length ? summary : undefined} {busy} error={failed} {note} {action}
  ready={!!changes} onconfirm={() => onconfirm(approveMirrors(view, approved))} {oncancel}
>
  {#snippet heading()}<LayersIcon class="size-4" />Update jars and bonds{/snippet}

  {#if tab}
    {#key tab.id}
      <PreviewTable title={tab.title} about={ABOUT[tab.mirror]} rows={tab.rows} counts={tab.counts} mirrored />
    {/key}
  {:else if view.failure}
    <EmptyState icon={LayersIcon} title="An exchange rate is missing" body="{view.failure}. Update the exchange rates, then try again.">
      {#snippet action()}<Button href="/rates" variant="outline">Exchange rates</Button>{/snippet}
    </EmptyState>
  {:else}
    <EmptyState icon={LayersIcon} title="No jars or bonds yet"
      body="Your statements have no transfers to jars, deposits, bonds or investments." />
  {/if}
</PreviewDialog>
