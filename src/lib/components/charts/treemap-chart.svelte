<script lang="ts">
  import ChartFrame from "./chart-frame.svelte";
  import { Hover } from "./hover.svelte.ts";
  import { moneyText, heat, inkOn, percent, textWidth, type Tip } from "./chart-utils.ts";

  type Row = { key: string; label: string; value: number };
  let {
    name = "Tiles",
    rows,
    currency,
    isCount = false,
    minus = false,
    plain = false,
    height,
    hue = "var(--series-1)",
    hrefFor,
  }: {
    name?: string;
    rows: Row[];
    currency: number;
    isCount?: boolean;
    minus?: boolean;
    plain?: boolean;
    height?: number;
    hue?: string;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  let H = $state(0);
  const hover = new Hover<string>();

  const items = $derived(
    rows
      .map((r) => ({ ...r, v: Math.abs(r.value) }))
      .filter((r) => r.v > 0)
      .sort((a, b) => Number(a.key === "__other") - Number(b.key === "__other") || b.v - a.v),
  );
  const owed = (t: Row) => plain && t.value < 0;
  const total = $derived(items.reduce((a, r) => a + (owed(r) ? 0 : r.v), 0) || 1);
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

  const tiles = $derived(W ? layout(items, 0, 0, W, H) : []);
  const { full, short, figure } = $derived(moneyText(currency, isCount, minus, plain));
  const depth = (v: number) => 0.25 + 0.75 * Math.sqrt(v / biggest);

  const tip = $derived.by((): Tip | null => {
    const t = tiles.find((x) => x.key === hover.at);
    if (!t) return null;
    return {
      title: t.label,
      note: owed(t) ? undefined : percent(t.v / total),
      mark: { x0: t.x, x1: t.x + t.w, y0: t.y, y1: t.y + t.h },
      near: true,
      lines: [{ ...figure(t.value), strong: true }],
    };
  });
</script>

<ChartFrame {height} bind:W bind:H {tip}>
  <div class="absolute inset-0" role={hrefFor ? "group" : "img"} aria-roledescription="Tiles" aria-label={name}>
    {#each tiles as t (t.key)}
      {@const other = t.key === "__other" || owed(t)}
      {@const href = t.key === "__other" ? undefined : hrefFor?.(t.key)}
      {@const fill = other ? OTHER_FILL : heat(hue, depth(t.v))}
      {@const inner = t.w - 14}
      {@const whole = textWidth(t.label, 14, 500) <= inner}
      {@const lines = !whole && t.h >= 80 && t.label.split(" ").every((w) => textWidth(w, 14, 500) <= inner)}
      {@const size = whole || lines ? 14 : 12}
      {@const named = t.w >= 56 && t.h >= 34 && (inner >= 60 || lines || textWidth(t.label, size, 500) <= inner)}
      {@const amount = short(t.value)}
      {@const paid = named && t.h >= 54 && textWidth(amount, 14) <= inner}
      {@const share = owed(t) ? "" : percent(t.v / total)}
      <svelte:element
        this={href ? "a" : "div"}
        {href}
        aria-label={href ? `${t.label}: ${full(t.value)}` : undefined}
        class="focus-visible:ring-ring absolute flex flex-col justify-between overflow-hidden rounded-[4px] text-xs outline-none focus-visible:ring-2 {!named ? '' : size === 12 ? 'px-1 py-1 tracking-tight' : 'px-1.5 py-1'}"
        style="left: {t.x + 1}px; top: {t.y + 1}px; width: {Math.max(0, t.w - 2)}px; height: {Math.max(0, t.h - 2)}px;
          background: {fill}; color: {other ? 'var(--foreground)' : inkOn(fill, hue)}; opacity: {hover.at !== null && hover.at !== t.key ? 0.55 : 1}"
        role={href ? undefined : "presentation"}
        {...hover.on(t.key)}
      >
        {#if named}<span class="font-medium {lines ? 'line-clamp-2' : 'truncate'}" style="font-size: {size}px">{t.label}</span>{/if}
        {#if paid}
          <span class="flex items-baseline justify-between gap-2">
            <span class="num">{amount}</span>
            {#if textWidth(amount, 14) + textWidth(share, 14) + 12 <= inner}<span class="num">{share}</span>{/if}
          </span>
        {/if}
      </svelte:element>
    {/each}
  </div>
</ChartFrame>
