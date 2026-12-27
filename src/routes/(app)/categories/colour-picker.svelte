<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { CATEGORY_COLORS, categoryColor, toHex, toHsl, type Hsl } from "#lib/category-look.ts";
  import { radioKeys } from "#lib/client/radio-keys.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  let { value = $bindable() }: { value: string } = $props();

  const START = "#3b82f6";
  const own = $derived(value.startsWith("#"));
  const at = $derived(own || value in CATEGORY_COLORS ? value : "");
  let last = $state(value.startsWith("#") ? value : START);
  let hsl = $state<Hsl>(toHsl(value.startsWith("#") ? value : START));
  let hex = $state(value.startsWith("#") ? value : START);

  $effect(() => {
    if (!value.startsWith("#") || value === last) return;
    last = hex = value;
    hsl = toHsl(value);
  });

  function slide(part: keyof Hsl, n: number) {
    hsl = { ...hsl, [part]: n };
    value = last = hex = toHex(hsl);
  }

  function write(text: string) {
    hex = text;
    const full = `#${text.trim().replace(/^#/, "").toLowerCase()}`;
    if (!categoryColor(full)) return;
    value = last = full;
    hsl = toHsl(full);
  }

  const RAINBOW = "red, yellow, lime, aqua, blue, magenta, red";
  const sliders = $derived([
    { part: "h", label: "Hue", max: 360, track: RAINBOW },
    { part: "s", label: "Saturation", max: 100, track: `hsl(${hsl.h} 0% ${hsl.l}%), hsl(${hsl.h} 100% ${hsl.l}%)` },
    { part: "l", label: "Lightness", max: 100, track: `#000, hsl(${hsl.h} ${hsl.s}% 50%), #fff` },
  ] as const);

  const DOT = "ring-offset-popover aria-checked:ring-foreground grid size-6 place-items-center rounded-full ring-offset-2 aria-checked:ring-2 touch:size-8";
</script>

{#snippet dot(key: string, label: string, css: string)}
  <button type="button" role="radio" aria-checked={value === key} tabindex={key === at ? 0 : -1} aria-label={label} title={label} class="{DOT} {key ? '' : 'border'}" style="background: {css}" onclick={() => (value = key)}>
    {#if !key}<XIcon class="text-muted-foreground size-4" />{/if}
  </button>
{/snippet}

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="flex justify-between py-1 touch:grid touch:grid-cols-7 touch:gap-2" role="radiogroup" aria-label="Colour" onkeydown={radioKeys}>
  {@render dot("", "No colour", "var(--card)")}
  {#each Object.entries(CATEGORY_COLORS) as [key, css] (key)}{@render dot(key, key[0].toUpperCase() + key.slice(1), css)}{/each}
  <button type="button" role="radio" aria-checked={own} tabindex={own ? 0 : -1} aria-label="Any colour" title="Any colour" class={DOT} style="background: conic-gradient({RAINBOW})" onclick={() => (value = last)}></button>
</div>

{#if own}
  <div class="flex items-center gap-4">
    <div class="grid min-w-0 flex-1 gap-1">
      {#each sliders as s (s.part)}
        <input type="range" aria-label={s.label} min="0" max={s.max} step="1" value={hsl[s.part]} oninput={(e) => slide(s.part, e.currentTarget.valueAsNumber)} style="--track: linear-gradient(to right, {s.track}); --thumb: {s.part === 'h' ? `hsl(${hsl.h} 100% 50%)` : value}" />
      {/each}
    </div>
    <Input aria-label="Colour code" class="w-24 shrink-0 font-mono" maxlength={7} spellcheck={false} autocomplete="off" value={hex} oninput={(e) => write(e.currentTarget.value)} onblur={() => (hex = last)} />
  </div>
{/if}

<style>
  input[type="range"] {
    appearance: none;
    width: 100%;
    height: 1.5rem;
    background: transparent;
    cursor: pointer;
    outline: none;
  }
  input[type="range"]::-webkit-slider-runnable-track {
    height: 0.75rem;
    border-radius: 999px;
    background: var(--track);
  }
  input[type="range"]::-moz-range-track {
    height: 0.75rem;
    border-radius: 999px;
    background: var(--track);
  }
  input[type="range"]::-webkit-slider-thumb {
    appearance: none;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: -0.25rem;
    border: 2px solid white;
    border-radius: 999px;
    background: var(--thumb);
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.4);
  }
  input[type="range"]::-moz-range-thumb {
    box-sizing: border-box;
    width: 1.25rem;
    height: 1.25rem;
    border: 2px solid white;
    border-radius: 999px;
    background: var(--thumb);
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.4);
  }
  input[type="range"]:focus-visible::-webkit-slider-thumb {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
  input[type="range"]:focus-visible::-moz-range-thumb {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
</style>
