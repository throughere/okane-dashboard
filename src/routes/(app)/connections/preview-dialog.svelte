<script lang="ts" module>
  import { tick } from "svelte";

  export const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

  export type PreviewTab = { id: string; title: string; currency?: number; rows: unknown[] };

  export async function showPreview() {
    await tick();
    document.getElementById("i-preview")?.scrollIntoView({ block: "nearest" });
  }
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { currencyAlpha } from "#lib/currency.ts";

  let {
    heading,
    description,
    tabs,
    current,
    onselect,
    aside,
    children,
    busy,
    guarded = false,
    error,
    note,
    action,
    destructive = false,
    ready,
    onconfirm,
    oncancel,
    onopen,
    onescape,
  }: {
    heading: Snippet;
    description: string;
    tabs: PreviewTab[];
    current: string | undefined;
    onselect: (id: string) => void;
    aside?: Snippet;
    children: Snippet;
    busy: boolean;
    guarded?: boolean;
    error: string | null;
    note: string | null;
    action: string;
    destructive?: boolean;
    ready: boolean;
    onconfirm: () => void;
    oncancel: () => void;
    onopen?: (e: Event) => void;
    onescape?: (e: KeyboardEvent) => void;
  } = $props();

  $effect(() => {
    if (tabs.length) document.getElementById(`i-tab-${current}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
</script>

<Dialog.Root open onOpenChange={(o) => !o && !busy && oncancel()}>
  <Dialog.Content onOpenAutoFocus={onopen} onEscapeKeydown={onescape} onInteractOutside={(e) => guarded && e.preventDefault()} class="flex h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(110rem,calc(100%-2rem))]">
    <Dialog.Header class="gap-1 border-b py-2.5 pr-12 pl-4">
      <Dialog.Title class="text-muted-foreground flex items-center gap-1.5 text-xs font-normal">{@render heading()}</Dialog.Title>
      <Dialog.Description class="sr-only">{description}</Dialog.Description>
      <div class="scrollbar-none -ml-2 flex gap-1 overflow-x-auto" role="tablist" aria-label="Accounts">
        {#each tabs as t (t.id)}
          <button
            type="button" role="tab" id="i-tab-{t.id}" aria-selected={t.id === current} aria-controls="i-preview" title={t.title}
            class="{FOCUS} flex h-9 shrink-0 items-center gap-1 rounded-md px-2 text-sm font-medium whitespace-nowrap transition-colors lg:h-7 {t.id === current ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground hover:text-foreground'}"
            onclick={() => onselect(t.id)}
          >
            <span class="max-w-40 truncate sm:max-w-80">{t.title}</span>
            <span class="text-muted-foreground num text-xs font-normal">{t.currency == null ? "" : `${currencyAlpha(t.currency)} · `}{t.rows.length.toLocaleString("en-GB")}</span>
          </button>
        {/each}
      </div>
    </Dialog.Header>

    <div class="flex min-h-0 flex-1 flex-col max-lg:overflow-y-auto lg:flex-row">
      <div id="i-preview" role="tabpanel" aria-labelledby="i-tab-{current}" class="flex min-w-0 flex-col max-lg:shrink-0 lg:min-h-0 lg:flex-1">
        {@render children()}
      </div>
      {#if aside}
        <aside inert={busy} class="grid shrink-0 content-start gap-5 border-b px-4 py-3 max-lg:order-first lg:w-[25rem] lg:overflow-y-auto lg:border-b-0 lg:border-l xl:w-[30rem]">
          {@render aside()}
        </aside>
      {/if}
    </div>

    <footer class="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
      <p role={error ? "alert" : "status"} class="w-full text-sm empty:hidden sm:mr-2 sm:w-auto {error ? 'text-destructive' : 'text-muted-foreground'}">{error ?? note}</p>
      <Button type="button" id="i-cancel" variant="outline" disabled={busy} onclick={oncancel}>Cancel</Button>
      <Button type="button" id="i-confirm" variant={destructive ? "destructive" : "default"} disabled={busy || !ready} onclick={onconfirm}>{action}</Button>
    </footer>
  </Dialog.Content>
</Dialog.Root>
