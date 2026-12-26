<script lang="ts">
  import { count } from "#lib/count.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import { formatMoney } from "#lib/currency.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { approveMirrors, previewMirrors, type MirrorPlan, type MirrorPreview, type Plan } from "#lib/bank/index.ts";
  import NothingDialog from "./nothing-dialog.svelte";
  import PreviewDialog, { FOCUS, showPreview } from "./preview-dialog.svelte";
  import PreviewTable, { STATUS } from "./preview-table.svelte";

  let {
    busy,
    failed,
    onconfirm,
    onclose,
  }: {
    busy: boolean;
    failed: string | null;
    onconfirm: (plan: Plan) => void;
    onclose: () => void;
  } = $props();

  type View = MirrorPlan & { failure: string | null };

  const TITLE = "Update jars and bonds";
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

  const tabs = $derived(view.accounts.map((a) => ({ ...a, id: a.mirror })));
  const tab = $derived(tabs.find((t) => t.id === chosen) ?? tabs.find(changesIn) ?? tabs[0]);
  const approved = $derived(view.accounts.filter((a) => changesIn(a) && !declined[a.mirror]));
  const changes = $derived(approved.reduce((n, a) => n + changesIn(a), 0));
  const added = $derived(view.accounts.filter((a) => changesIn(a) && a.isNew).length);
  const changed = $derived(view.accounts.some(changesIn));

  const about = $derived([count(view.accounts.reduce((n, a) => n + changesIn(a), 0), "change"), added && count(added, "new account")].filter(Boolean).join(" · "));
  const action = $derived(changes ? `Approve ${count(changes, "change")}` : "Approve");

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
            <th class="w-10 min-w-10 py-1.5"><span class="sr-only">Approve</span></th>
            <th class="w-full max-w-0 py-1.5 pl-3 font-medium">Account</th>
            <th class="py-1.5 text-right font-medium max-sm:hidden xl:max-2xl:hidden">Now</th>
            <th class="py-1.5 pr-3 text-right font-medium">After</th>
          </tr>
        </thead>
        <tbody>
          {#each view.accounts as a (a.mirror)}
            {@const off = !!declined[a.mirror]}
            {@const current = a.mirror === tab?.id}
            <tr class="border-b transition-colors last:border-0 {current ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.04]'}">
              <td class="p-0!">
                {#if changesIn(a)}
                  <span class="grid place-items-center">
                    <Checkbox checked={!off} onCheckedChange={(v) => (declined[a.mirror] = v !== true)} aria-label="Approve {a.title}" />
                  </span>
                {/if}
              </td>
              <td class="w-full max-w-0 p-0!">
                <button type="button" aria-pressed={current} title={a.title} onclick={() => select(a.mirror)}
                  class="{FOCUS} grid min-h-13 w-full content-center px-3 py-1.5 text-left leading-5">
                  <span class="truncate font-medium">{a.title}</span>
                  <span class="text-muted-foreground text-xs">
                    {#if off}
                      Skipped
                    {:else if changesIn(a)}
                      {#each CHANGES.filter(([s]) => a.counts[s]) as [s, word], i (s)}{i ? " · " : ""}<span class="font-medium whitespace-nowrap {STATUS[s].text}">{a.counts[s].toLocaleString("en-GB")} {word}</span>{/each}
                    {:else}
                      Up to date
                    {/if}
                  </span>
                </button>
              </td>
              <td class="num text-muted-foreground pl-3 text-right whitespace-nowrap max-sm:hidden xl:max-2xl:hidden">{a.isNew ? "—" : formatMoney(a.before, a.currency)}</td>
              <td class="num pr-3 pl-3 text-right font-medium whitespace-nowrap">{a.isNew && off ? "—" : formatMoney(off ? a.before : a.after, a.currency)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="text-muted-foreground text-sm">Untick to skip</p>
  </section>
{/snippet}

{#snippet lead()}<span class="bank-logo text-muted-foreground size-10 max-[22rem]:hidden!" style="--tile: var(--muted)"><LayersIcon class="size-5" /></span>{/snippet}
{#snippet rates()}<Button href="/rates">Exchange rates</Button>{/snippet}

{#if changed && tab}
  <PreviewDialog
    title={TITLE} {about} {lead} short={view.accounts.every((a) => a.rows.length <= 12)} {tabs} current={tab.id} onselect={select} aside={summary} {busy} error={failed} {action}
    ready={!!changes} onconfirm={() => onconfirm(approveMirrors(view, approved))} {onclose}
  >
    {#key tab.id}
      <PreviewTable title={tab.title} about={tab.mirror === "jars" ? "Only jars you took money from are shown." : undefined} rows={tab.rows} counts={tab.counts} mirrored />
    {/key}
  </PreviewDialog>
{:else}
  <NothingDialog title={TITLE} {lead} text={view.failure ?? (tabs.length ? "Everything is up to date" : "No jars or bonds yet")} action={view.failure ? rates : undefined} {onclose} />
{/if}
