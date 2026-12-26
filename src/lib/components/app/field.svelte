<script lang="ts">
  import type { Snippet } from "svelte";
  import { Label } from "#lib/components/ui/label/index.ts";

  let { label, hint, for: id, children, class: klass = "" }: { label: string; hint?: string; for?: string; children: Snippet; class?: string } = $props();
</script>

<div class="grid min-w-0 content-start gap-1.5 {klass}">
  <Label for={id}>{label}</Label>
  {@render children()}
  {#if hint}<p class="text-muted-foreground text-xs">{hint}</p>{/if}
</div>
