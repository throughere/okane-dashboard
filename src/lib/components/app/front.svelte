<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";

  let { children, ...rest }: HTMLAttributes<HTMLElement> = $props();
</script>

<main class="flex min-h-svh justify-center px-6 pt-[16svh] pb-6" {...rest}>
  <div class="touch-size grid w-full max-w-sm content-start gap-6">
    <div class="flex items-center justify-center gap-2.5">
      <span class="bg-brand text-brand-foreground grid size-8 place-items-center rounded-md font-semibold">金</span>
      <span class="text-lg font-semibold tracking-[-0.01em]">Okane</span>
    </div>
    {@render children?.()}
  </div>
</main>
