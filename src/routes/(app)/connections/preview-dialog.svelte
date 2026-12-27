<script lang="ts" module>
  import { tick } from "svelte";

  export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

  export type PreviewTab = { id: string; title: string; rows: unknown[] };

  export async function showPreview() {
    await tick();
    document.getElementById("i-preview")?.scrollIntoView({ block: "nearest" });
  }
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";

  let {
    title,
    about,
    lead,
    tabs,
    current,
    onselect,
    aside,
    children,
    short = false,
    busy,
    guarded = false,
    error,
    note = null,
    action,
    destructive = false,
    ready,
    idle = false,
    onconfirm,
    onclose,
    onopen,
    onescape,
  }: {
    title: string;
    about: string;
    lead: Snippet;
    tabs: PreviewTab[];
    current: string | undefined;
    onselect: (id: string) => void;
    aside: Snippet;
    children: Snippet;
    short?: boolean;
    busy: boolean;
    guarded?: boolean;
    error: string | null;
    note?: string | null;
    action: string;
    destructive?: boolean;
    ready: boolean;
    idle?: boolean;
    onconfirm: () => void;
    onclose: () => void;
    onopen?: (e: Event) => void;
    onescape?: (e: KeyboardEvent) => void;
  } = $props();

  const LONGEST = 32;

  let open = $state(true);
  let content = $state<HTMLElement | null>(null);
  let strip = $state<HTMLElement | null>(null);

  const switches = $derived(
    tabs.map((t) => ({ value: t.id, label: t.title.length > LONGEST ? `${t.title.slice(0, LONGEST).trimEnd()}…` : t.title, count: t.rows.length })),
  );

  function onOpen(e: Event) {
    if (!matchMedia("(pointer: coarse)").matches) onopen?.(e);
    else e.preventDefault();
    if (e.defaultPrevented && !content?.contains(document.activeElement)) content?.focus();
  }

  $effect(() => {
    const on = current && strip?.querySelector("[aria-checked=true]");
    if (!on || !strip) return;
    const tab = on.getBoundingClientRect(), room = strip.getBoundingClientRect(), side = 20;
    if (tab.left < room.left + side) strip.scrollLeft += tab.left - room.left - side;
    else if (tab.right > room.right - side) strip.scrollLeft += tab.right - room.right + side;
  });
</script>

<Popup bind:open bind:ref={content} {title} {about} {lead} {error} {busy} size="full" flush class={short ? "h-fit xl:min-h-[32rem]" : ""} bodyClass="flex flex-col xl:flex-row xl:overflow-hidden"
  onclosed={onclose} onOpenAutoFocus={onOpen} onEscapeKeydown={onescape} onInteractOutside={(e) => guarded && e.preventDefault()}>
  <div id="i-preview" class="flex min-w-0 flex-col max-xl:shrink-0 xl:min-h-0 xl:flex-1">
    {#if tabs.length > 1}
      <div bind:this={strip} class="scrollbar-none shrink-0 overflow-x-auto px-5 pt-3">
        <Segmented label="Accounts" items={switches} bind:value={() => current ?? "", (id) => onselect(id)} />
      </div>
    {/if}
    {@render children()}
  </div>
  <aside inert={busy} class="grid shrink-0 content-start gap-5 border-b px-5 py-3 max-xl:order-first xl:w-[25rem] xl:overflow-y-auto xl:border-b-0 xl:border-l 2xl:w-[30rem]">
    {@render aside()}
  </aside>
  {#snippet footer()}
    {#if note && !error}<p role="status" class="text-muted-foreground mr-1 text-sm max-sm:mr-0">{note}</p>{/if}
    {#if idle}
      <Button id="i-cancel" onclick={() => (open = false)}>Close</Button>
    {:else}
      <Button id="i-cancel" variant="ghost" disabled={busy} onclick={() => (open = false)}>Cancel</Button>
      <Button id="i-confirm" variant={destructive ? "destructive" : "default"} disabled={busy || !ready} onclick={onconfirm}>{action}</Button>
    {/if}
  {/snippet}
</Popup>
