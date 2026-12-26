<svelte:options namespace="svg" />

<script lang="ts">
  import type { AxisLabel, Scale } from "./chart-utils.ts";

  let {
    scale,
    ticks,
    labels,
    y,
    left,
    right,
    H,
  }: { scale: Scale; ticks: string[]; labels: AxisLabel[]; y: (v: number) => number; left: number; right: number; H: number } = $props();
</script>

{#each scale.ticks as t, i (t)}
  {@const zero = t === 0 && scale.lo < 0}
  <line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke={zero ? "var(--viz-axis)" : "var(--viz-grid)"} stroke-opacity={zero ? 0.3 : 1} />
  <text x={left - 8} y={y(t) + 4.5} text-anchor="end" font-size="13" fill="var(--viz-axis)" class="num">{ticks[i]}</text>
{/each}
{#each labels as l (l.i)}
  <text x={l.x} y={H - 8} text-anchor="middle" font-size="13" fill="var(--viz-axis)">{l.text}</text>
{/each}
