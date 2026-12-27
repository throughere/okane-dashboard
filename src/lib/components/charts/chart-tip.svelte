<script lang="ts">
  import { TIP_GAP, place, textWidth, type Tip } from "./chart-utils.ts";

  let { tip, W, H }: { tip: Tip; W: number; H: number } = $props();

  type Look = { title: number; names: number; note?: boolean; under?: boolean; short?: boolean };
  const LOOKS: Look[] = [
    { title: 208, names: 208, note: true },
    { title: 208, names: 72, note: true },
    { title: 96, names: 72 },
    { title: 96, names: 96, under: true },
    { title: 96, names: 0 },
  ];
  const SHORT: Look = { title: 72, names: 0, short: true };
  const SPILL = 16;

  let w = $state(0);
  let h = $state(0);

  const need = (look: Look) =>
    (look.short ? 18 : 26) +
    Math.max(
      Math.min(look.title, textWidth(tip.title, 14, 600)) + (look.note && tip.note ? textWidth(` · ${tip.note}`, 14) : 0),
      ...tip.lines.map(
        (l) =>
          (l.colour ? 14 : 0) +
          (look.names && l.label && !look.under ? Math.min(look.names, textWidth(l.label, 14, 600)) + 16 : 0) +
          Math.max(look.under && l.label ? Math.min(look.names, textWidth(l.label, 14, 600)) : 0, textWidth((look.short && l.short) || l.value, 14, 600)),
      ),
    );
  const tall = $derived(38 + 40 * tip.lines.length);
  const looks = $derived(LOOKS.filter((l) => !l.under || (tall <= H && tip.lines.every((x) => x.label))));
  const beside = $derived(Math.floor(Math.max(W - tip.mark.x1, tip.mark.x0) - TIP_GAP));
  const above = $derived(tip.mark.y0 - TIP_GAP - 38 - 20 * tip.lines.length >= 0);
  const look = $derived(
    looks.find((l) => need(l) <= beside) ??
      (above ? looks.find((l) => need(l) <= W) : need(SHORT) <= beside + SPILL ? SHORT : looks.find((l) => need(l) <= W)) ??
      SHORT,
  );
  const spill = $derived(look.short ? SPILL : 0);
  const at = $derived(place(tip, { w, h }, W, H, spill));
  const limit = $derived(need(look) <= beside + spill ? beside + spill : W);
</script>

<div
  role="tooltip"
  class="bg-popover text-popover-foreground pointer-events-none absolute z-10 grid w-max gap-0.5 rounded-md border py-2 text-xs whitespace-nowrap shadow-md dark:border-white/16 dark:shadow-[0_12px_32px_oklch(0_0_0/0.5)] {look.short ? 'px-2' : 'px-3'}"
  style="left: {at.x}px; top: {at.y}px; max-width: {limit}px; visibility: {w ? 'visible' : 'hidden'}"
  bind:offsetWidth={w}
  bind:offsetHeight={h}
>
  <span class="flex min-w-0 font-semibold"><span class="max-w-52 truncate">{tip.title}</span>{#if tip.note && look.note}<span class="text-muted-foreground font-normal whitespace-pre">{` · ${tip.note}`}</span>{/if}</span>
  {#each tip.lines as l, i (i)}
    <span class="flex min-w-0 {look.under ? 'flex-col' : 'items-center justify-between gap-4'} {l.total ? 'mt-0.5 border-t pt-1' : ''} {l.strong || l.total ? 'font-semibold' : l.colour ? '' : 'text-muted-foreground'}">
      {#if l.colour || (l.label && look.names)}
        <span class="flex min-w-0 items-center gap-1.5">
          {#if l.colour}<i class="size-2 shrink-0 rounded-full" style="background: {l.colour}"></i>{/if}
          {#if l.label && look.names}<span class="truncate {look.under ? 'text-muted-foreground font-normal' : ''}">{l.label}</span>{/if}
        </span>
      {/if}
      <span class="num {look.under ? `text-foreground ${l.colour ? 'pl-3.5' : ''}` : l.label ? 'ml-auto' : ''}" style:color={l.ink}>{(look.short && l.short) || l.value}</span>
    </span>
  {/each}
</div>
