<script lang="ts">
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<div class="flex min-h-svh items-center justify-center p-6">
  <div class="grid w-full max-w-sm gap-6">
    <a href="/" class="flex items-center justify-center gap-2.5">
      <span class="bg-brand text-brand-foreground grid size-8 place-items-center rounded-md font-semibold"> 金 </span>
      <span class="text-lg font-semibold tracking-[-0.01em]">Okane</span>
    </a>
    {@render children()}
  </div>
</div>
