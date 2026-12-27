<script lang="ts" module>
  export const STATUS: Record<PreviewStatus, { label: string; row: string; text: string }> = {
    new: { label: "New", row: "bg-[var(--viz-income)]/10", text: "text-[var(--viz-income)]" },
    existing: { label: "Existing", row: "", text: "text-muted-foreground" },
    edited: { label: "Edited", row: "bg-amber-500/10", text: "text-amber-700 dark:text-amber-400" },
    missing: { label: "Not in the file", row: "bg-[var(--viz-expense)]/10", text: "text-[var(--viz-expense)]" },
  };
</script>

<script lang="ts">
  import { count } from "#lib/count.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import Segmented from "#lib/components/app/segmented.svelte";
  import Money from "#lib/components/app/money.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { categoryColor } from "#lib/category-look.ts";
  import { showDay, showTime } from "#lib/client/dates.svelte.ts";
  import BankLogo from "#lib/components/app/bank-logo.svelte";
  import { roomFor } from "#lib/fit-columns.ts";
  import type { PreviewCounts, PreviewSource, PreviewStatus } from "#lib/bank/index.ts";
  import type { Tx } from "#lib/engine/ledger.ts";

  type Row = { tx: Tx; status: PreviewStatus | null; was?: Tx; from?: PreviewSource | null };

  let {
    title,
    about,
    rows: all,
    counts,
    lookOf,
    mirrored = false,
    removing = mirrored,
    onremoving,
  }: {
    title: string;
    about?: string;
    rows: Row[];
    counts?: PreviewCounts;
    lookOf?: (category: string | null) => { icon: string | null; color: string | null } | undefined;
    mirrored?: boolean;
    removing?: boolean;
    onremoving?: (v: boolean) => void;
  } = $props();

  const phone = new IsMobile(640);
  const ORDER: PreviewStatus[] = ["new", "existing", "edited", "missing"];
  const labelOf = (s: PreviewStatus) => (s === "missing" && removing ? "Delete" : s === "edited" && mirrored ? "Changed" : STATUS[s].label);

  const unlessSame = <T,>(old: T, now: T) => (old === now ? null : old);

  function before({ tx, was }: Row) {
    if (was) {
      return {
        at: unlessSame(was.at, tx.at),
        description: unlessSame(was.description, tx.description),
        amount: unlessSame(was.amount, tx.amount),
        category: unlessSame(was.category, tx.category),
        note: was.doc.body.edit?.note,
      };
    }
    const { edit, date, description, amount } = tx.doc.body;
    return {
      at: edit?.date ? Date.parse(date) : null,
      description: edit?.description == null ? null : unlessSame(description, edit.description),
      amount: edit?.amount == null ? null : unlessSame(amount, edit.amount),
    };
  }

  let show = $state<PreviewStatus | "all">("all");
  const filters = $derived([
    { value: "all" as const, label: "All", count: all.length },
    ...ORDER.filter((s) => counts?.[s]).map((s) => ({ value: s, label: labelOf(s), count: counts![s] })),
  ]);
  const active = $derived(filters.some((f) => f.value === show) ? show : "all");
  const rows = $derived(active === "all" ? all : all.filter((r) => r.status === active));
  const checked = $derived(filters.length > 2);
  const PAGE = 200;
  let limit = $state(PAGE);
  function more(end: HTMLElement) {
    void limit;
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && (limit *= 2), { rootMargin: "1200px", scrollMargin: "1200px" } as IntersectionObserverInit);
    seen.observe(end);
    return () => seen.disconnect();
  }

  let width = $state(0);
  const wide = $derived(width >= 960);
  const amounts = $derived(all.flatMap((r) => [r.tx.amount, before(r).amount ?? 0]));
  const room = $derived(roomFor([Math.min(...amounts), Math.max(...amounts)].map((v) => formatMoney(v, all[0]?.tx.currency ?? 0)), phone.current ? (checked ? 116 : 100) : 128));
  const twice = $derived(wide && all.some((r) => before(r).amount != null));
</script>

{#snippet gone(text: string)}<span class="text-muted-foreground text-xs line-through" title={mirrored ? "Now in Okane" : "From the bank"}>{text}</span>{/snippet}

<section bind:clientWidth={width} class="@container flex min-h-0 min-w-0 flex-1 flex-col gap-2 px-5 py-3" aria-label={title}>
  {#if about || (onremoving && counts?.missing) || filters.length > 2}
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {#if about}<p class="text-muted-foreground max-w-[90ch] flex-1 basis-80 text-sm">{about}</p>{/if}
      {#if onremoving && counts?.missing}
        <label class="flex items-center gap-2 text-sm">
          <Checkbox checked={removing} onCheckedChange={(v) => onremoving(v === true)} />
          Delete {count(counts.missing, "transaction")} not in the file
        </label>
      {/if}
      {#if filters.length > 2}<div class="scrollbar-none ml-auto max-w-full overflow-x-auto max-sm:[&_button]:px-1"><Segmented label="Transactions" items={filters} bind:value={() => active, (v) => (show = v)} size="xs" /></div>{/if}
    </div>
  {/if}

  <div class="min-h-0 rounded-xs border xl:overflow-auto">
    <table class="table-lines w-full table-fixed text-[0.9375rem]">
      <colgroup>
        {#if phone.current}
          <col /><col style="width: {room}px" />
        {:else}
          <col class="w-40 @min-[60rem]:w-44" /><col /><col class="{mirrored ? 'w-28' : 'w-34 @min-[44rem]:w-44'} @min-[52rem]:w-56" /><col style="width: {twice ? room * 2 : wide ? Math.max(room, 200) : room}px" />
          {#if checked}<col class="w-30" />{/if}
        {/if}
      </colgroup>
      <thead class="bg-popover sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)]">
        <tr class="th">
          {#if !phone.current}<th class="py-1.5 pl-3 font-medium">Date</th>{/if}
          <th class="py-1.5 font-medium max-sm:pl-3">Payee</th>
          {#if !phone.current}<th class="py-1.5 font-medium">{mirrored ? "Bank account" : "Category"}</th>{/if}
          <th class="py-1.5 text-right font-medium last:pr-3">Amount</th>
          {#if !phone.current && checked}<th class="py-1.5 pr-3 text-right font-medium">Status</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each rows.slice(0, limit) as row, i (i)}
          {@const { tx, status, from } = row}
          {@const s = status && STATUS[status]}
          {@const { note } = tx.doc.body.edit ?? {}}
          {@const old = before(row)}
          {@const look = lookOf?.(tx.category)}
          {@const hue = categoryColor(look?.color)}
          {@const deleting = status === "missing" && removing}
          <tr class="h-7 border-b last:border-0 {s?.row}">
            {#if !phone.current}
              <td class="num truncate pl-3" title={old.at != null && !mirrored ? `Bank: ${showTime(old.at)}` : undefined}>{showTime(tx.at)}</td>
            {/if}
            <td class="truncate pr-3 max-sm:py-1.5 max-sm:pl-3 {deleting ? 'line-through' : ''}" title={[tx.description, note].filter(Boolean).join(" · ")}>
              {#if tx.description}{tx.description}{:else}<span class="text-muted-foreground">No payee</span>{/if}
              {#if old.description}{@render gone(old.description)}{/if}
              {#if tx.excluded}<span class="text-muted-foreground text-xs">· Left out</span>{/if}
              {#if note}<span class="text-muted-foreground text-xs">· {note}</span>{/if}
              {#if mirrored}
                {#each [old.at == null ? null : showTime(old.at), old.category, old.note] as text}{#if text}{@render gone(text)}{" "}{/if}{/each}
              {/if}
              {#if phone.current}
                <span class="text-muted-foreground block truncate text-xs">{[showDay(tx.at), mirrored ? from?.label : tx.category].filter(Boolean).join(" · ")}</span>
              {/if}
            </td>
            {#if !phone.current}
              <td class="truncate pr-3">
                {#if mirrored}
                  {#if from}
                    <span class="flex items-center gap-1.5" title={from.label}><BankLogo provider={from.provider} class="size-5" /><span class="truncate">{from.label}</span></span>
                  {:else}
                    <span class="text-muted-foreground">{status === "missing" ? "Not found" : "By hand"}</span>
                  {/if}
                {:else if tx.category}
                  <span class="okane-pill preview-pill" style={hue ? `--c: ${hue}` : undefined} title={tx.category}>
                    {#if look?.icon}<span class="okane-pill-icon">{look.icon}</span>{/if}{tx.category}
                  </span>
                {:else}
                  <span class="text-muted-foreground">Uncategorised</span>
                {/if}
              </td>
            {/if}
            <td class="num text-right last:pr-3">
              {#if old.amount != null}<span class={wide ? "" : "block"}>{@render gone(formatMoney(old.amount, tx.currency))}</span>{/if}
              <Money value={tx.amount} currency={tx.currency} />
              {#if phone.current && checked && status}<span class="block text-xs font-medium {STATUS[status].text}">{labelOf(status)}</span>{/if}
            </td>
            {#if !phone.current && checked}
              <td class="pr-3 text-right text-xs font-medium whitespace-nowrap {s?.text}">{status && labelOf(status)}</td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
    {#if rows.length > limit}<div class="h-px" {@attach more}></div>{/if}
  </div>
</section>

<style>
  .preview-pill {
    position: relative;
    top: -2px;
    line-height: 1.25rem;
  }
</style>
