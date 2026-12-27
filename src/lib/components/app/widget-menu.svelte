<script lang="ts" module>
  export type WidgetAction = "duplicate" | "earlier" | "later" | "width" | "move" | "add" | "remove" | "delete";
</script>

<script lang="ts">
  import Popup from "./popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import BackIcon from "@lucide/svelte/icons/chevron-left";
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import DownIcon from "@lucide/svelte/icons/arrow-down-right";
  import LayoutIcon from "@lucide/svelte/icons/layout-dashboard";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import MoveIcon from "@lucide/svelte/icons/folder-output";
  import NextIcon from "@lucide/svelte/icons/chevron-right";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import UpIcon from "@lucide/svelte/icons/arrow-up-left";
  import WidthIcon from "@lucide/svelte/icons/move-horizontal";
  import XIcon from "@lucide/svelte/icons/x";
  import { WIDTHS } from "#lib/catalog.ts";
  import { MediaQuery } from "svelte/reactivity";

  let {
    name,
    editHref,
    boards,
    on,
    width,
    columns = true,
    full = 12,
    first = false,
    last = false,
    class: klass = "",
    onaction,
  }: {
    name: string;
    editHref: string;
    boards: { id: string; name: string }[];
    on: string[];
    width?: number;
    columns?: boolean;
    full?: number;
    first?: boolean;
    last?: boolean;
    class?: string;
    onaction: (action: WidgetAction, fields?: { w?: number; dashboardId?: string }) => void;
  } = $props();

  type Choice = { label: string; checked: boolean; off?: boolean; run: () => void };
  type Row = { label: string; icon: typeof PencilIcon; href?: string; run?: () => void; off?: boolean; bad?: boolean; line?: boolean; choices?: Choice[] };

  const coarse = new MediaQuery("(pointer: coarse)");
  let open = $state(false);
  let inside = $state<string | null>(null);

  const onBoards = (action: WidgetAction): Choice[] =>
    boards.map((b) => ({ label: b.name, checked: on.includes(b.id), off: on.includes(b.id), run: () => onaction(action, { dashboardId: b.id }) }));

  const widths = $derived(
    columns
      ? WIDTHS.map((o) => ({ ...o, checked: o.w === width }))
      : [{ w: 3, label: "Half", checked: width! <= 3 }, { w: full, label: "Full", checked: width! > 3 }],
  );
  const rows = $derived.by(() => {
    const placed = width !== undefined;
    const list: Row[] = [
      { label: "Edit", icon: PencilIcon, href: editHref },
      { label: "Duplicate", icon: CopyIcon, run: () => onaction("duplicate") },
    ];
    if (placed)
      list.push(
        { label: "Width", icon: WidthIcon, choices: widths.map((o) => ({ label: o.label, checked: o.checked, run: () => o.checked || onaction("width", { w: o.w }) })) },
        { label: "Move earlier", icon: UpIcon, off: first, run: () => onaction("earlier") },
        { label: "Move later", icon: DownIcon, off: last, run: () => onaction("later") },
      );
    if (placed && boards.length) list.push({ label: "Move to", icon: MoveIcon, line: true, choices: onBoards("move") });
    if (boards.length) list.push({ label: "Add to dashboard", icon: LayoutIcon, choices: onBoards("add") });
    list.push(
      placed
        ? { label: "Remove from dashboard", icon: XIcon, line: true, run: () => onaction("remove") }
        : { label: "Delete", icon: TrashIcon, bad: true, line: true, run: () => onaction("delete") },
    );
    return list;
  });
  const within = $derived(rows.find((r) => r.label === inside));

  function press(run?: () => void) {
    open = false;
    run?.();
  }

  const ROW = "hover:bg-muted active:bg-muted flex h-11 low:h-10 w-full min-w-0 items-center gap-3 rounded-md px-3 text-left text-sm disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";
</script>

{#snippet dots(props: Record<string, unknown>)}
  <Button {...props} variant="ghost" size="icon" class="text-muted-foreground hover:text-foreground {klass}" aria-label="Menu for {name}">
    <MoreIcon class="size-4" />
  </Button>
{/snippet}

{#if coarse.current}
  {@render dots({ onclick: () => ((inside = null), (open = true)) })}
  {#snippet back()}
    <Button variant="ghost" size="icon" class="text-muted-foreground -ml-2 size-9" aria-label="Back" onclick={() => (inside = null)}><BackIcon class="size-5" /></Button>
  {/snippet}
  <Popup bind:open title={within?.label ?? name} flush lead={within ? back : undefined}
    onEscapeKeydown={(e) => { if (within) { e.preventDefault(); inside = null; } }}>
    <div class="p-2">
      {#if within}
        {#each within.choices ?? [] as c, i (i)}
          <button type="button" class={ROW} disabled={c.off} onclick={() => press(c.run)}>
            <span class="min-w-0 flex-1 truncate">{c.label}</span>{#if c.checked}<CheckIcon />{/if}
          </button>
        {/each}
      {:else}
        {#each rows as r (r.label)}
          {#if r.line}<div class="bg-border -mx-2 my-2 h-px"></div>{/if}
          {#if r.href}
            <a href={r.href} class={ROW}><r.icon class="text-muted-foreground" />{r.label}</a>
          {:else}
            <button type="button" class="{ROW} {r.bad ? 'text-destructive' : ''}" disabled={r.off} onclick={() => (r.choices ? (inside = r.label) : press(r.run))}>
              <r.icon class={r.bad ? "" : "text-muted-foreground"} />{r.label}{#if r.choices}<NextIcon class="text-muted-foreground ml-auto" />{/if}
            </button>
          {/if}
        {/each}
      {/if}
    </div>
  </Popup>
{:else}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}{@render dots(props)}{/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end" class="w-60">
      {#each rows as r (r.label)}
        {#if r.line}<DropdownMenu.Separator />{/if}
        {#if r.href}
          <DropdownMenu.Item>
            {#snippet child({ props })}<a href={r.href} {...props}><r.icon />{r.label}</a>{/snippet}
          </DropdownMenu.Item>
        {:else if r.choices}
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger><r.icon />{r.label}</DropdownMenu.SubTrigger>
            <DropdownMenu.SubContent class="max-h-80 max-w-64 min-w-40 overflow-y-auto">
              {#each r.choices as c, i (i)}
                <DropdownMenu.Item disabled={c.off} onSelect={c.run}>
                  <span class="min-w-0 flex-1 truncate">{c.label}</span>{#if c.checked}<CheckIcon />{/if}
                </DropdownMenu.Item>
              {/each}
            </DropdownMenu.SubContent>
          </DropdownMenu.Sub>
        {:else}
          <DropdownMenu.Item variant={r.bad ? "destructive" : "default"} disabled={r.off} onSelect={r.run}><r.icon />{r.label}</DropdownMenu.Item>
        {/if}
      {/each}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
