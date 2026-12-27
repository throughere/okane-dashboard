<script lang="ts">
  import { Hover } from "./hover.svelte.ts";
  import SliceList from "./slice-list.svelte";
  import { percent, pieSlices, sliceColour } from "./chart-utils.ts";

  let {
    name = "Donut chart",
    rows,
    currency,
    isCount = false,
    tone = "auto",
    hrefFor,
  }: {
    name?: string;
    rows: { key: string; label: string; value: number }[];
    currency: number;
    isCount?: boolean;
    tone?: "auto" | "plain";
    hrefFor?: (key: string) => string | undefined;
  } = $props();

  let W = $state(0);
  let H = $state(0);
  const hover = new Hover<string>();

  const slices = $derived(pieSlices(rows, 6, tone === "plain"));
  const total = $derived(slices.reduce((a, s) => a + s.size, 0) || 1);
  const over = $derived(slices.find((s) => s.key === hover.at));

  const wide = $derived(W >= 420);
  const low = $derived(wide ? Math.max(136, Math.min(208, Math.round(W * 0.3))) : Math.min(168, W));
  const D = $derived(wide ? Math.max(low, Math.min(288, H, W - 332)) : low);
  const R = $derived(D / 2);
  const r0 = $derived(R - Math.min(44, R * 0.38));
  const starts = $derived(slices.map((_, i) => slices.slice(0, i).reduce((a, s) => a + s.size, 0) / total));

  function arc(from: number, share: number, r2: number) {
    if (share >= 0.9999) return `M${R},${R - r2} A${r2},${r2} 0 1 1 ${R - 0.01},${R - r2} Z M${R},${R - r0} A${r0},${r0} 0 1 0 ${R + 0.01},${R - r0} Z`;
    const gap = (r: number) => Math.min(1.25 / (2 * Math.PI * r), share / 4);
    const p = (f: number, r: number) => [R + r * Math.sin(f * 2 * Math.PI), R - r * Math.cos(f * 2 * Math.PI)];
    const start = (r: number) => p(from + gap(r), r), end = (r: number) => p(from + share - gap(r), r);
    const large = share > 0.5 ? 1 : 0;
    const [x1, y1] = start(r2), [x2, y2] = end(r2), [x3, y3] = end(r0), [x4, y4] = start(r0);
    return `M${x1},${y1} A${r2},${r2} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${r0},${r0} 0 ${large} 0 ${x4},${y4} Z`;
  }
</script>

<div class="flex w-full flex-1 items-center {wide ? 'gap-8' : 'flex-col justify-center gap-5'}" data-chart bind:clientWidth={W}>
  {#if W}
    <div class="relative grid shrink-0 place-items-center {wide ? 'self-stretch' : ''}" style="width: {D}px; min-height: {low}px" bind:clientHeight={H}>
      <svg width={D} height={D} role="img" aria-roledescription="Donut chart" aria-label={name} class="absolute">
        {#if !slices.some((s) => s.size)}<path d={arc(0, 1, R - 3)} class="fill-muted" />{/if}
        {#each slices as s, i (s.key)}
          {@const href = s.drill ? hrefFor?.(s.drill) : undefined}
          {@const d = s.size ? arc(starts[i], s.size / total, over === s ? R : R - 3) : ""}
          {@const opacity = !over || over === s ? 1 : 0.45}
          {#if href}
            <a {href} tabindex="-1" aria-hidden="true" class="outline-none" {...hover.on(s.key)}><path {d} fill={sliceColour(slices, s)} {opacity} /></a>
          {:else}
            <path {d} fill={sliceColour(slices, s)} {opacity} role="presentation" {...hover.over(s.key)} />
          {/if}
        {/each}
      </svg>
      {#if over}
        <div class="pointer-events-none absolute grid justify-items-center text-center" style="width: {r0 * 1.7}px">
          {#if over.size}<span class="num text-lg leading-6 font-semibold">{percent(over.size / total)}</span>{/if}
          <span class="text-muted-foreground max-w-full truncate text-xs">{over.label}</span>
        </div>
      {/if}
    </div>
    <SliceList {slices} {total} {currency} {isCount} {tone} {hrefFor} bind:hovered={hover.at} />
  {/if}
</div>
