<script lang="ts" module>
  const N = 24;
  const CLEAR = "#e4e4e7";

  export function backdrop(img: HTMLImageElement): string | null {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = N;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, N, N);
    const corners = [[0, 0], [N - 1, 0], [0, N - 1], [N - 1, N - 1]].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    if (corners.some((c) => c[3] < 128)) return CLEAR;
    const even = [0, 1, 2].every((i) => Math.max(...corners.map((c) => c[i])) - Math.min(...corners.map((c) => c[i])) <= 12);
    return even ? `rgb(${[0, 1, 2].map((i) => Math.max(...corners.map((c) => c[i]))).join(" ")})` : null;
  }
</script>

<script lang="ts">
  import PackageIcon from "@lucide/svelte/icons/package";
  import { cn } from "#lib/utils.ts";

  let {
    src,
    large = false,
    waiting = false,
    onbroken,
    class: klass = "size-11",
  }: { src: string | null; large?: boolean; waiting?: boolean; onbroken?: () => void; class?: string } = $props();

  let broken = $state<string | null>(null);
  let behind = $state<string | null>("#fff");
  const shown = $derived(src && src !== broken ? src : null);

  function loaded(e: Event & { currentTarget: Element }) {
    try {
      behind = backdrop(e.currentTarget as HTMLImageElement);
    } catch {
      behind = "#fff";
    }
  }

  function failed() {
    broken = shown;
    onbroken?.();
  }
</script>

<span class={cn("bg-muted relative block shrink-0 overflow-hidden rounded-xs border", klass)} style:background={shown && behind}>
  {#if shown}
    <img src={shown} alt="" loading="lazy" referrerpolicy="no-referrer" onload={loaded} onerror={failed}
      class="absolute inset-0 size-full {behind ? `object-contain ${large ? 'p-4' : 'p-0.5'}` : 'object-cover'} {large ? 'transition-transform duration-300 group-hover:scale-[1.04]' : ''}" />
  {:else if !waiting}
    <PackageIcon class="text-muted-foreground absolute inset-0 m-auto size-1/2 max-h-8 max-w-8" strokeWidth={1.5} />
  {/if}
</span>
