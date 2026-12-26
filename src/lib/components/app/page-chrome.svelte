<script lang="ts">
  import { chrome, type Help } from "./page-chrome.svelte.ts";
  import { afterNavigate } from "$app/navigation";
  import type { Snippet } from "svelte";

  let {
    title,
    parent,
    controls,
    fillControls = false,
    actions,
    help,
  }: {
    title: string;
    parent?: { label: string; href: string };
    controls?: Snippet;
    fillControls?: boolean;
    actions?: Snippet;
    help?: Help;
  } = $props();

  const token = Symbol("page-chrome");
  const publish = () => chrome.set(token, { title, parent, controls, fillControls, actions, help });

  $effect(() => {
    publish();
    return () => chrome.clear(token);
  });

  afterNavigate(publish);
</script>
