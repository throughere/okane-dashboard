<script lang="ts">
  import Front from "#lib/components/app/front.svelte";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<Front>{@render children()}</Front>
