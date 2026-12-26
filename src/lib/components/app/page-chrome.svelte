<script lang="ts">
  import { chrome, type Figure, type Help } from "./page-chrome.svelte.ts";
  import { afterNavigate } from "$app/navigation";
  import type { Snippet } from "svelte";

  let {
    title,
    parent,
    figures = [],
    controls,
    inlineControls = false,
    wideControls = false,
    actions,
    help,
  }: {
    title: string;
    parent?: { label: string; href: string };
    figures?: Figure[];
    controls?: Snippet;
    inlineControls?: boolean;
    wideControls?: boolean;
    actions?: Snippet;
    help?: Help;
  } = $props();

  const token = Symbol("page-chrome");
  const publish = () => chrome.set(token, { title, parent, figures, controls, inlineControls, wideControls, actions, help });

  $effect(() => {
    publish();
    return () => chrome.clear(token);
  });

  afterNavigate(publish);
</script>
