<script lang="ts">
  let {
    points,
    w = 64,
    h = 18,
    tone = "neutral",
    area = false,
    fill = false,
  }: { points: number[]; w?: number; h?: number; tone?: "neutral" | "income" | "expense"; area?: boolean; fill?: boolean } =
    $props();

  const stroke = $derived(
    tone === "income"
      ? "var(--viz-income)"
      : tone === "expense"
        ? "var(--viz-expense)"
        : "var(--viz-neutral)",
  );

  const scale = $derived(area ? [0, ...points] : points);
  const lo = $derived(Math.min(...scale));
  const span = $derived(Math.max(...scale) - lo);
  const x = (i: number) => (fill ? (i / (points.length - 1)) * w : (i / (points.length - 1)) * (w - 2) + 1);
  const y = (p: number) => (span ? h - 1 - ((p - lo) / span) * (h - 2) : area ? h - 1 : h / 2);

  const path = $derived(
    points.length < 2 ? "" : points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" "),
  );
</script>

{#if path}
  <svg
    width={area || fill ? "100%" : w}
    height={fill ? "100%" : h}
    viewBox="0 0 {w} {h}"
    preserveAspectRatio={area || fill ? "none" : undefined}
    class="block shrink-0 overflow-visible {fill ? 'absolute inset-0' : ''}"
    aria-hidden="true"
  >
    {#if fill}<path d="{path} L{x(points.length - 1)},{h} L{x(0)},{h} Z" fill={stroke} fill-opacity="0.1" />{/if}
    {#if area}<path d="{path} L{x(points.length - 1)},{y(0)} L{x(0)},{y(0)} Z" fill={stroke} fill-opacity="0.16" />{/if}
    <path d={path} fill="none" {stroke} stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
  </svg>
{/if}
