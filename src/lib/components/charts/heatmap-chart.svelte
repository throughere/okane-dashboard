<script lang="ts">
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { heat, inkOn, compactMoney } from "./chart-utils.ts";
  import { formatMoney } from "#lib/currency.ts";

  type Row = { key: string; label: string; value: number; count: number };
  let {
    rows,
    group,
    currency,
    isCount = false,
    hue = "var(--series-1)",
    hrefFor,
  }: {
    rows: Row[];
    group: string;
    currency: number;
    isCount?: boolean;
    hue?: string;
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  const cells = $derived(rows.filter((r) => r.key !== "__other").toSorted((a, b) => a.key.localeCompare(b.key)));
  let W = $state(0);
  let hovered = $state<{ key: string; x: number; y: number } | null>(null);

  const byKey = $derived(new Map(cells.map((r) => [r.key, r])));
  const hover = (key: string, e: Event) => {
    const el = e.currentTarget as HTMLElement;
    hovered = { key, x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop };
  };
  const peak = $derived(Math.max(1, ...cells.map((r) => Math.abs(r.value))));
  const t = (v: number) => Math.sqrt(Math.abs(v) / peak);
  const fmt = (v: number) => (isCount ? v.toLocaleString("en-GB") : formatMoney(v, currency));
  const short = (v: number) => (isCount ? v.toLocaleString("en-GB") : compactMoney(v, currency));
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAYS = ["Mon", "", "Wed", "", "Fri", "", "Sun"];

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const dayName = (key: string) =>
    `${new Date(`${key}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${showDay(key)}`;
  const weeks = $derived.by(() => {
    if (group !== "day" || !cells.length) return [];
    const keys = cells.map((r) => r.key);
    const start = new Date(`${keys[0]}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const end = new Date(`${keys.at(-1)}T00:00:00Z`);
    const out: string[][] = [];
    for (const d = new Date(start); d <= end; ) {
      const wk: string[] = [];
      for (let i = 0; i < 7; i++, d.setUTCDate(d.getUTCDate() + 1)) wk.push(iso(d));
      out.push(wk);
    }
    return out;
  });
  const LABEL_W = 28;
  const fit = $derived(Math.max(1, Math.floor((W - LABEL_W) / 12)));
  const shown = $derived(weeks.slice(-fit));
  const cell = $derived(shown.length ? Math.max(10, Math.min(20, Math.floor((W - LABEL_W) / shown.length) - 2)) : 0);

  const years = $derived(
    group === "month" ? [...new Set(cells.map((r) => r.key.slice(0, 4)))] : [],
  );
</script>

{#snippet tip()}
  {#if hovered}
    {@const r = byKey.get(hovered.key)}
    <div
      class="bg-popover text-popover-foreground pointer-events-none absolute z-10 grid gap-0.5 rounded-md border px-3 py-2 text-xs whitespace-nowrap shadow-md"
      style="left: {Math.min(Math.max(hovered.x, 70), W - 70)}px; top: {hovered.y}px; transform: translate(-50%, calc(-100% - 6px))"
    >
      <span class="font-semibold">{group === "day" ? dayName(hovered.key) : (r?.label ?? hovered.key)}</span>
      {#if r}
        <span class="num">{fmt(r.value)}{#if !isCount} · {r.count} tx{/if}</span>
      {:else}
        <span class="text-muted-foreground">Nothing</span>
      {/if}
    </div>
  {/if}
{/snippet}

<div class="relative w-full" bind:clientWidth={W}>
  {#if W && group === "day"}
    <svg width={W} height={20 + 7 * (cell + 2)} role="img" aria-label="Calendar" class="block">
      {#each DAYS as d, i (i)}
        {#if d}<text x="0" y={20 + i * (cell + 2) + cell * 0.75} font-size="12" fill="var(--viz-axis)">{d}</text>{/if}
      {/each}
      {#each shown as wk, wi (wk[0])}
        {@const x = LABEL_W + wi * (cell + 2)}
        {#if wk.some((d) => d.endsWith("-01")) || wi === 0}
          {@const first = wk.find((d) => d.endsWith("-01")) ?? wk[0]}
          {#if wi === 0 || shown.length - wi > 2}
            <text {x} y="11" font-size="12" fill="var(--viz-axis)">{MONTHS[+first.slice(5, 7) - 1]}</text>
          {/if}
        {/if}
        {#each wk as d, di (d)}
          {@const r = byKey.get(d)}
          {@const href = r ? hrefFor?.(d) : undefined}
          {@const at = { key: d, x: x + cell / 2, y: 20 + di * (cell + 2) }}
          {#if href && r}
            <a {href} aria-label="{dayName(d)}: {fmt(r.value)}" class="outline-none" onfocus={() => (hovered = at)} onblur={() => (hovered = null)}>
              <rect {x} y={at.y} width={cell} height={cell} rx="2" fill={heat(hue, t(r.value))}
                stroke={hovered?.key === d ? "var(--foreground)" : "none"} role="presentation"
                onmouseenter={() => (hovered = at)} onmouseleave={() => (hovered = null)} />
            </a>
          {:else}
            <rect {x} y={at.y} width={cell} height={cell} rx="2"
              fill={r ? heat(hue, t(r.value)) : "var(--muted)"}
              stroke={hovered?.key === d ? "var(--foreground)" : "none"}
              role="presentation"
              onmouseenter={() => (hovered = at)} onmouseleave={() => (hovered = null)} />
          {/if}
        {/each}
      {/each}
    </svg>
    <div class="text-muted-foreground mt-2 flex items-center justify-end gap-1 text-[0.8125rem]">
      Less
      {#each [0, 0.25, 0.5, 0.75, 1] as s (s)}<i class="size-2.5 rounded-[2px]" style="background: {s ? heat(hue, s) : 'var(--muted)'}"></i>{/each}
      More
    </div>
  {:else if W && group === "month"}
    {@const wide = (W - 40) / 12 >= 54}
    <div class="grid gap-[2px]" style="grid-template-columns: 2.5rem repeat(12, minmax(0, 1fr))">
      <span></span>
      {#each MONTHS as m (m)}<span class="text-muted-foreground pb-1 text-center text-[0.8125rem]">{m}</span>{/each}
      {#each years as yr (yr)}
        <span class="text-muted-foreground num self-center text-[0.8125rem]">{yr}</span>
        {#each MONTHS as _, mi (mi)}
          {@const key = `${yr}-${String(mi + 1).padStart(2, "0")}`}
          {@const r = byKey.get(key)}
          {@const href = r ? hrefFor?.(key) : undefined}
          <svelte:element
            this={href ? "a" : "div"}
            {href}
            role={href ? undefined : "presentation"}
            aria-label={href && r ? `${r.label}: ${fmt(r.value)}` : undefined}
            class="num grid h-9 place-items-center truncate rounded-[3px] px-0.5 text-[0.8125rem] outline-none {hovered?.key === key ? 'ring-foreground/60 ring-1' : ''}"
            style="background: {r ? heat(hue, t(r.value)) : 'var(--muted)'}; color: {r ? inkOn(t(r.value)) : 'var(--muted-foreground)'}"
            onmouseenter={(e: Event) => hover(key, e)}
            onfocus={(e: Event) => hover(key, e)}
            onmouseleave={() => (hovered = null)}
            onblur={() => (hovered = null)}
          >
            {#if r && wide}{short(r.value)}{/if}
          </svelte:element>
        {/each}
      {/each}
    </div>
  {:else if W}
    <div class="grid gap-[2px]" style="grid-template-columns: repeat({cells.length}, minmax(0, 1fr))">
      {#each cells as r (r.key)}
        {@const href = hrefFor?.(r.key)}
        <svelte:element
          this={href ? "a" : "div"}
          {href}
          role={href ? undefined : "presentation"}
          aria-label={href ? `${r.label}: ${fmt(r.value)}` : undefined}
          class="focus-visible:ring-ring grid h-16 content-center justify-items-center gap-0.5 rounded-[4px] px-1 text-center outline-none focus-visible:ring-2"
          style="background: {heat(hue, t(r.value))}; color: {inkOn(t(r.value))}"
          onmouseenter={(e: Event) => hover(r.key, e)}
          onfocus={(e: Event) => hover(r.key, e)}
          onmouseleave={() => (hovered = null)}
          onblur={() => (hovered = null)}
        >
          <span class="truncate text-xs font-medium">{r.label}</span>
          {#if (W / cells.length) >= 56}<span class="num truncate text-[0.8125rem] opacity-80">{short(r.value)}</span>{/if}
        </svelte:element>
      {/each}
    </div>
  {/if}
  {@render tip()}
</div>
