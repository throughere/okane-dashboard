<script lang="ts">
  import { heat, inkOn, compactMoney } from "./chart-utils.ts";
  import { formatMoney } from "#lib/currency.ts";

  type Row = { key: string; label: string; value: number };
  let {
    rows,
    currency,
    isCount = false,
    height = 260,
    hue = "var(--series-1)",
    hrefFor,
  }: {
    rows: Row[];
    currency: number;
    isCount?: boolean;
    height?: number;
    hue?: string;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  let hovered = $state<string | null>(null);

  const items = $derived(
    rows
      .map((r) => ({ ...r, v: Math.abs(r.value) }))
      .filter((r) => r.v > 0)
      .sort((a, b) => Number(a.key === "__other") - Number(b.key === "__other") || b.v - a.v),
  );
  const total = $derived(items.reduce((a, r) => a + r.v, 0) || 1);
  const biggest = $derived(Math.max(1, ...items.filter((r) => r.key !== "__other").map((r) => r.v)));
  const OTHER_FILL = "color-mix(in oklab, var(--muted-foreground) 28%, var(--card))";

  type Tile = Row & { v: number; x: number; y: number; w: number; h: number };

  function layout(list: typeof items, x: number, y: number, w: number, h: number): Tile[] {
    const out: Tile[] = [];
    let rest = [...list];
    const scale = (w * h) / (list.reduce((a, r) => a + r.v, 0) || 1);
    while (rest.length) {
      const side = Math.min(w, h);
      let row: typeof items = [];
      let worst = Infinity;
      for (const r of rest) {
        const next = [...row, r];
        const s = next.reduce((a, t) => a + t.v * scale, 0);
        const ratio = Math.max(...next.map((t) => Math.max((side * side * t.v * scale) / (s * s), (s * s) / (side * side * t.v * scale))));
        if (ratio > worst) break;
        worst = ratio;
        row = next;
      }
      const area = row.reduce((a, t) => a + t.v * scale, 0);
      const thick = area / side;
      let off = 0;
      for (const t of row) {
        const len = (t.v * scale) / thick;
        out.push(w >= h ? { ...t, x, y: y + off, w: thick, h: len } : { ...t, x: x + off, y, w: len, h: thick });
        off += len;
      }
      if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
      rest = rest.slice(row.length);
    }
    return out;
  }

  const tiles = $derived(W ? layout(items, 0, 0, W, height) : []);
  const fmt = (v: number) => (isCount ? v.toLocaleString("en-GB") : formatMoney(v, currency));
  const short = (v: number) => (isCount ? v.toLocaleString("en-GB") : compactMoney(v, currency));
  const depth = (v: number) => 0.25 + 0.75 * Math.sqrt(v / biggest);
</script>

<div class="relative w-full" bind:clientWidth={W} style="height: {height}px" role="img" aria-label="Tiles">
  {#each tiles as t (t.key)}
    {@const d = t.key === "__other" ? 0.1 : depth(t.v)}
    {@const href = t.key === "__other" ? undefined : hrefFor?.(t.key)}
    {@const roomy = t.w >= 64 && t.h >= 36}
    <svelte:element
      this={href ? "a" : "div"}
      {href}
      aria-label={href ? `${t.label}: ${fmt(t.value)}` : undefined}
      class="focus-visible:ring-ring absolute flex flex-col justify-between overflow-hidden rounded-[4px] p-2 text-xs transition-opacity outline-none focus-visible:ring-2"
      style="left: {t.x + 1}px; top: {t.y + 1}px; width: {Math.max(0, t.w - 2)}px; height: {Math.max(0, t.h - 2)}px;
        background: {t.key === '__other' ? OTHER_FILL : heat(hue, d)}; color: {t.key === '__other' ? 'var(--foreground)' : inkOn(d)};
        opacity: {hovered && hovered !== t.key ? 0.55 : 1}"
      role={href ? undefined : "presentation"}
      onmouseenter={() => (hovered = t.key)}
      onmouseleave={() => (hovered = null)}
      onfocus={() => (hovered = t.key)}
      onblur={() => (hovered = null)}
    >
      {#if roomy}
        <span class="truncate font-medium">{t.label}</span>
        {#if t.h >= 52 && t.w >= 76}
          <span class="num flex items-baseline justify-between gap-2">
            <span class="truncate">{short(t.value)}</span>
            {#if t.w >= 110}<span class="opacity-75">{Math.round((t.v / total) * 100)}%</span>{/if}
          </span>
        {/if}
      {/if}
    </svelte:element>
  {/each}

  {#if hovered}
    {@const t = tiles.find((x) => x.key === hovered)}
    {#if t}
      <div
        class="bg-popover text-popover-foreground pointer-events-none absolute z-10 grid gap-0.5 rounded-md border px-3 py-2 text-xs whitespace-nowrap shadow-md"
        style="left: {Math.min(Math.max(t.x + t.w / 2, 80), W - 80)}px; top: {Math.max(4, t.y + t.h / 2 - 40)}px; transform: translateX(-50%)"
      >
        <span class="font-semibold">{t.label}</span>
        <span class="num">{fmt(t.value)} · {Math.round((t.v / total) * 100)}%</span>
      </div>
    {/if}
  {/if}
</div>
