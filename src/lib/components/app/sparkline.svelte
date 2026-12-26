<script lang="ts">
  let {
    points,
    w = 64,
    h = 18,
    tone = "neutral",
    area = false,
  }: { points: number[]; w?: number; h?: number; tone?: "neutral" | "income" | "expense"; area?: boolean } =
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
  const span = $derived(Math.max(...scale) - lo || 1);
  const x = (i: number) => (i / (points.length - 1)) * (w - 2) + 1;
  const y = (p: number) => h - 1 - ((p - lo) / span) * (h - 2);

  const path = $derived(
    points.length < 2 ? "" : points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" "),
  );
</script>

{#if path}
  <svg
    width={area ? "100%" : w}
    height={h}
    viewBox="0 0 {w} {h}"
    preserveAspectRatio={area ? "none" : undefined}
    class="block shrink-0 overflow-visible"
    aria-hidden="true"
  >
    {#if area}<path d="{path} L{x(points.length - 1)},{y(0)} L{x(0)},{y(0)} Z" fill={stroke} fill-opacity="0.16" />{/if}
    <path d={path} fill="none" {stroke} stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
  </svg>
{/if}
