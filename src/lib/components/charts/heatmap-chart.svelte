<script lang="ts">
  import { count } from "#lib/count.ts";
  import { untrack } from "svelte";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { shortWeekday, weekPlace } from "#lib/dates.ts";
  import ChartFrame from "./chart-frame.svelte";
  import { Hover } from "./hover.svelte.ts";
  import { heat, inkOn, moneyText, textWidth, valueLabels, widest, type Box, type Tip } from "./chart-utils.ts";

  type Row = { key: string; label: string; value: number; count: number };
  let {
    name = "Calendar",
    rows,
    group,
    currency,
    isCount = false,
    minus = false,
    hue = "var(--series-1)",
    legend = true,
    hrefFor,
  }: {
    name?: string;
    rows: Row[];
    group: string;
    currency: number;
    isCount?: boolean;
    minus?: boolean;
    hue?: string;
    legend?: boolean;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  const cells = $derived(rows.filter((r) => r.key !== "__other").toSorted((a, b) => a.key.localeCompare(b.key)));
  let W = $state(0);
  let H = $state(0);
  let scroller = $state<HTMLElement | null>(null);
  let scrolled = $state(0);
  const hover = new Hover<string>();

  const byKey = $derived(new Map(cells.map((r) => [r.key, r])));
  const peak = $derived(Math.max(1, ...cells.map((r) => Math.abs(r.value))));
  const fill = (r: Row | undefined) => (r?.value ? heat(hue, Math.sqrt(Math.abs(r.value) / peak)) : "var(--muted)");
  const ink = (r: Row | undefined) => (r?.value ? inkOn(fill(r), hue) : "var(--foreground)");
  const { full, short, figure } = $derived(moneyText(currency, isCount, minus));
  const amounts = $derived(cells.map((r) => short(r.value)));
  const link = (key: string) => (byKey.has(key) ? hrefFor?.(key) : undefined);

  const STEPS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
  const days = $derived(group === "day" ? cells.map((r) => r.key).filter(link) : []);
  let visited = $state("");
  const stop = $derived(days.includes(visited) ? visited : days.at(-1));
  function step(e: KeyboardEvent, key: string) {
    const by = STEPS[e.key];
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const goal = iso(new Date(Date.parse(key) + by * 86400000));
    const next = by > 0 ? days.find((d) => d >= goal) : days.findLast((d) => d <= goal);
    if (!next) return;
    visited = next;
    scroller?.querySelector<SVGAElement>(`[data-day="${next}"]`)?.focus();
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const LEFT = 32;
  const TOP = 20;
  const FOOT = $derived(legend ? 28 : 0);
  const YEARS = 40;
  const GAP = 2;
  const between = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const dayName = (key: string) => `${shortWeekday(new Date(`${key}T00:00:00Z`).getUTCDay())} ${showDay(key)}`;
  const weeks = $derived.by(() => {
    if (group !== "day" || !cells.length) return [];
    const from = cells[0].key;
    const to = cells[cells.length - 1].key;
    const start = new Date(`${from}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - weekPlace(start.getUTCDay(), db.weekStart));
    const out: (string | null)[][] = [];
    for (const d = start; iso(d) <= to; ) {
      const week: (string | null)[] = [];
      for (let i = 0; i < 7; i++, d.setUTCDate(d.getUTCDate() + 1)) week.push(iso(d) < from || iso(d) > to ? null : iso(d));
      out.push(week);
    }
    return out;
  });
  const widthFrom = (least: number) => {
    const fitting = Math.min(weeks.length, Math.floor((W - LEFT + GAP) / (least + GAP)));
    return between((W - LEFT + GAP) / Math.max(fitting, 1) - GAP, least, 120);
  };
  const least = $derived(W < 480 ? 14 : 10);
  const lowest = $derived(Math.min(28, Math.floor(widthFrom(least))));
  const tall = $derived(Math.floor((H - TOP - FOOT) / 7) - GAP);
  const each = $derived((W - LEFT + GAP) / Math.max(weeks.length, 1) - GAP);
  const cellW = $derived(W >= 480 && each >= 7 && tall <= each * 1.5 ? Math.min(each, 120) : widthFrom(between(tall, least, 18)));
  const cellH = $derived(between(tall, lowest, Math.min(44, Math.floor(cellW * 1.5))));
  const across = $derived(weeks.length * (cellW + GAP) - GAP);
  const manyYears = $derived(weeks.length > 54);

  const months = $derived.by(() => {
    const starts = weeks.flatMap((week, i) => {
      const first = week.find((d) => d?.endsWith("-01")) ?? (i ? null : week.find((d) => d));
      if (!first) return [];
      const january = manyYears && first.slice(5, 7) === "01";
      return [{ x: i * (cellW + GAP), text: january ? first.slice(0, 4) : MONTHS[+first.slice(5, 7) - 1], january }];
    });
    return starts.filter((m, i) => {
      const end = m.x + textWidth(m.text, 12);
      return end <= across && (i + 1 === starts.length || end + 6 <= starts[i + 1].x);
    });
  });

  $effect(() => {
    void across;
    if (scroller) untrack(() => (scroller!.scrollLeft = scroller!.scrollWidth));
  });

  const years = $derived(group === "month" ? [...new Set(cells.map((r) => r.key.slice(0, 4)))] : []);
  const monthW = $derived((W - YEARS) / 12);
  const monthH = $derived(between(Math.floor((H - TOP) / Math.max(years.length, 1)) - GAP, 36, 64));
  const tileNeed = $derived(Math.min(96, Math.max(widest(cells.map((r) => r.label), 14, 500), widest(amounts)) + 12));
  const perRow = $derived(cells.length <= 7 ? cells.length : Math.max(1, Math.min(cells.length, Math.floor((W + GAP) / (tileNeed + GAP)))));
  const tileW = $derived((W + GAP) / perRow - GAP);
  const lines = $derived(Math.ceil(cells.length / perRow));
  const tileH = $derived(between(Math.floor(H / Math.max(lines, 1)) - GAP, 64, 128));

  const height = $derived(
    group === "day" ? TOP + 7 * (lowest + GAP) + FOOT : group === "month" ? TOP + years.length * (36 + GAP) : lines * (64 + GAP) - GAP,
  );

  const place = $derived.by((): Box | null => {
    const key = hover.at;
    if (key === null) return null;
    const box = (x: number, y: number, w: number, h: number) => ({ x0: x, x1: x + w, y0: y, y1: y + h });
    if (group === "day") {
      const i = weeks.findIndex((week) => week.includes(key));
      return i < 0 ? null : box(LEFT + i * (cellW + GAP) - scrolled, TOP + weeks[i].indexOf(key) * (cellH + GAP), cellW, cellH);
    }
    if (group === "month") {
      return box(YEARS + (+key.slice(5, 7) - 1) * monthW, TOP + GAP + years.indexOf(key.slice(0, 4)) * (monthH + GAP), monthW, monthH);
    }
    const i = cells.findIndex((r) => r.key === key);
    return box((i % perRow) * (tileW + GAP), Math.floor(i / perRow) * (tileH + GAP), tileW, tileH);
  });

  const tip = $derived.by((): Tip | null => {
    if (!place || hover.at === null) return null;
    const r = byKey.get(hover.at);
    const [y, m] = hover.at.split("-");
    return {
      title: group === "day" ? dayName(hover.at) : (r?.label ?? (group === "month" ? `${MONTHS[+m - 1]} ${y.slice(2)}` : hover.at)),
      note: r?.count && !isCount ? count(r.count, "transaction") : undefined,
      mark: place,
      near: true,
      lines: r?.count || r?.value ? [{ ...figure(r.value), strong: true }] : [{ value: "Nothing" }],
    };
  });
</script>

{#snippet cell(key: string, x: number, y: number)}
  {@const r = byKey.get(key)}
  {@const href = link(key)}
  {@const stroke = hover.at === key ? "var(--foreground)" : "none"}
  {#if href && r}
    <a {href} tabindex={key === stop ? 0 : -1} data-day={key} aria-label="{dayName(key)}: {full(r.value)}" class="outline-none" onkeydown={(e) => step(e, key)} {...hover.on(key)}>
      <rect {x} {y} width={cellW} height={cellH} rx="2" fill={fill(r)} {stroke} />
    </a>
  {:else}
    <rect {x} {y} width={cellW} height={cellH} rx="2" fill={fill(r)} {stroke} role="presentation" {...hover.over(key)} />
  {/if}
{/snippet}

<ChartFrame {height} bind:W bind:H {tip}>
  <div class="absolute inset-0" role={hrefFor ? "group" : "img"} aria-roledescription="Calendar" aria-label={name}>
  {#if group === "day"}
    <div class="flex">
      <svg width={LEFT} height={TOP + 7 * (cellH + GAP)} class="block shrink-0">
        {#each [0, 2, 4, 6] as i (i)}
          <text x="0" y={TOP + i * (cellH + GAP) + cellH / 2 + 4} font-size="12" fill="var(--viz-axis)">{shortWeekday(db.weekStart + i)}</text>
        {/each}
      </svg>
      <div class="min-w-0 flex-1 overflow-x-auto [scrollbar-width:thin]" bind:this={scroller} onscroll={() => { scrolled = scroller?.scrollLeft ?? 0; if (!scroller?.querySelector(":focus-visible")) hover.at = null; }}>
        <svg width={across} height={TOP + 7 * (cellH + GAP)} class="block">
          {#each months.filter((m) => m.x >= scrolled - 1) as m (m.x)}
            <text x={m.x} y="12" font-size="12" font-weight={m.january ? 600 : 400} fill={m.january ? "var(--foreground)" : "var(--viz-axis)"}>{m.text}</text>
          {/each}
          {#each weeks as week, i (i)}
            {#each week as d, j (j)}
              {#if d}{@render cell(d, i * (cellW + GAP), TOP + j * (cellH + GAP))}{/if}
            {/each}
          {/each}
        </svg>
      </div>
    </div>
    {#if legend}
      <div class="text-muted-foreground mt-2 flex max-w-full items-center justify-end gap-1 text-[0.8125rem]" style="width: {LEFT + across}px">
        Less
        {#each [0, 0.25, 0.5, 0.75, 1] as s (s)}<i class="size-2.5 rounded-[2px]" style="background: {s ? heat(hue, s) : 'var(--muted)'}"></i>{/each}
        More
      </div>
    {/if}
  {:else if group === "month"}
    {@const paid = valueLabels(amounts, monthW - GAP - 4)}
    <div class="grid gap-[2px]" style="grid-template-columns: 38px repeat(12, minmax(0, 1fr))">
      <span></span>
      {#each MONTHS as m, i (m)}<span class="text-muted-foreground h-5 text-center text-[0.8125rem]">{monthW >= 32 ? m : monthW >= 15 || i % 3 === 0 ? m[0] : ""}</span>{/each}
      {#each years as year (year)}
        <span class="text-muted-foreground num self-center text-[0.8125rem]">{year}</span>
        {#each MONTHS as _, i (i)}
          {@const key = `${year}-${String(i + 1).padStart(2, "0")}`}
          {@const r = byKey.get(key)}
          {@const href = link(key)}
          <svelte:element
            this={href ? "a" : "div"}
            {href}
            role={href ? undefined : "presentation"}
            aria-label={href && r ? `${r.label}: ${full(r.value)}` : undefined}
            class="num grid place-items-center rounded-[3px] text-[0.8125rem] outline-none {hover.at === key ? 'ring-foreground ring-1' : ''}"
            style="height: {monthH}px; background: {fill(r)}; color: {ink(r)}"
            {...hover.on(key)}
          >
            {#if r?.value && paid}<span style="font-size: {paid.size}px">{paid.texts[cells.indexOf(r)]}</span>{/if}
          </svelte:element>
        {/each}
      {/each}
    </div>
  {:else}
    {@const paid = valueLabels(amounts, tileW - 6)}
    <div class="grid gap-[2px]" style="grid-template-columns: repeat({perRow}, minmax(0, 1fr))">
      {#each cells as r, i (r.key)}
        {@const href = link(r.key)}
        <svelte:element
          this={href ? "a" : "div"}
          {href}
          role={href ? undefined : "presentation"}
          aria-label={href ? `${r.label}: ${full(r.value)}` : undefined}
          class="grid grid-cols-[minmax(0,1fr)] content-center gap-0.5 rounded-[4px] px-1 text-center outline-none {hover.at === r.key ? 'ring-foreground ring-1' : ''}"
          style="height: {tileH}px; background: {fill(r)}; color: {ink(r)}"
          {...hover.on(r.key)}
        >
          <span class="truncate text-xs font-medium">{tileW < 40 ? r.label[0] : r.label}</span>
          {#if paid}<span class="num" style="font-size: {paid.size}px">{paid.texts[i]}</span>{/if}
        </svelte:element>
      {/each}
    </div>
  {/if}
  </div>
</ChartFrame>
