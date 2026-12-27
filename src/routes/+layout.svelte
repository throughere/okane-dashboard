<script lang="ts">
  import "./layout.css";
  import { ModeWatcher } from "mode-watcher";
  import icon from "#lib/assets/icon-180.png?inline";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<svelte:head><link rel="apple-touch-icon" href={icon} /></svelte:head>

<ModeWatcher disableHeadScriptInjection />
{@render children()}
