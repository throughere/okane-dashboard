<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { oneEmoji } from "#lib/category-look.ts";
  import SearchField from "#lib/components/app/search-field.svelte";
  import { fold, hasWords } from "#lib/fold.ts";
  import { EXACT, rank } from "#lib/options.ts";

  type Emoji = { char: string; name: string; tags: string[] };

  let { value = $bindable() }: { value: string } = $props();

  const GROUPS: [string, number][] = [["Food", 4], ["Travel", 5], ["Things", 7], ["Activities", 6], ["Animals and nature", 3], ["Smileys", 0], ["People", 1], ["Symbols", 8], ["Flags", 9]];
  const OFTEN: string[] = "🛒🍽️☕🚌🚕🚆✈️🏠💡🔥🚰🌐📱🩺💊🎮🎬🎵📚🎓🛍️👕🎁🧾💳💵🏦📈💼🛠️🤝🔄📥📤🐾🧰📦❤️".match(/\p{Extended_Pictographic}️?/gu) ?? [];

  let find = $state("");
  let all = $state.raw<{ title: string; list: Emoji[] }[]>([]);
  let box = $state<HTMLElement>();

  void import("emojibase-data/en/compact.json").then(({ default: data }) => {
    all = GROUPS.map(([title, group]) => ({
      title,
      list: data
        .filter((e) => e.group === group)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((e) => ({ char: e.unicode, name: e.label, tags: e.tags ?? [] })),
    }));
  });

  const names = $derived(new Map(all.flatMap((g) => g.list).map((e) => [e.char, e.name])));
  const plain = (char: string) => char.replaceAll("\uFE0F", "");
  const COMMON = new Set(OFTEN.map(plain));
  const often = $derived(OFTEN.map((char) => ({ char, name: names.get(char) ?? char, tags: [] })));
  const typed = $derived(oneEmoji(find));
  const found = $derived.by(() => {
    const word = fold(find).trim();
    const near = (e: Emoji) => {
      const named = rank(e.name, find);
      return Math.max(named, e.tags.includes(word) ? EXACT - 0.5 : 0) + (COMMON.has(plain(e.char)) ? 0.4 : 0) + (named ? 0.05 : 0);
    };
    return all
      .flatMap((g) => g.list)
      .filter((e) => hasWords([e.name, ...e.tags].join(" "), find))
      .sort((a, b) => near(b) - near(a));
  });
  const shown = $derived.by(() => {
    if (typed) return [{ title: "", list: [{ char: typed, name: names.get(typed) ?? typed, tags: [] }] }];
    if (find.trim()) return [{ title: "", list: found }];
    const own = value && !OFTEN.includes(value) ? [{ char: value, name: names.get(value) ?? value, tags: [] }] : [];
    return [{ title: "", list: [...own, ...often] }, ...all];
  });
  const none = $derived(!shown.some((g) => g.list.length));

  function pickFirst(e: KeyboardEvent) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (find.trim() && !none) value = shown[0].list[0].char;
  }

  function onkeydown(e: KeyboardEvent) {
    const cells = [...(box?.querySelectorAll<HTMLElement>("[role=radio]") ?? [])];
    const at = cells.indexOf(e.target as HTMLElement);
    if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const here = cells[at].getBoundingClientRect();
    const near = (list: HTMLElement[]) => {
      const row = list.find((c) => Math.abs(c.getBoundingClientRect().top - here.top) > 4)?.getBoundingClientRect().top;
      return list.filter((c) => c.getBoundingClientRect().top === row).sort((a, b) => Math.abs(a.getBoundingClientRect().left - here.left) - Math.abs(b.getBoundingClientRect().left - here.left))[0];
    };
    const to = {
      ArrowLeft: () => cells[at - 1],
      ArrowRight: () => cells[at + 1],
      ArrowUp: () => near(cells.slice(0, at).reverse()),
      ArrowDown: () => near(cells.slice(at + 1)),
      Home: () => cells[0],
      End: () => cells[cells.length - 1],
    }[e.key];
    if (!to) return;
    e.preventDefault();
    to()?.focus();
  }

  const CELL = "hover:bg-muted aria-checked:bg-muted aria-checked:ring-ring focus-visible:ring-ring grid h-9 place-items-center rounded-md text-xl outline-none aria-checked:ring-1 focus-visible:ring-2 focus-visible:ring-inset";
</script>

<div class="overflow-hidden rounded-md border">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="border-b p-1.5" onkeydown={pickFirst}><SearchField bind:value={find} label="Search emoji" class="sm:w-full" /></div>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div bind:this={box} class="h-48 overflow-y-auto p-1.5" role="radiogroup" aria-label="Emoji" {onkeydown}>
    {#if none && all.length}<p class="text-muted-foreground grid h-full place-items-center text-sm">Nothing found</p>{/if}
    {#each shown as g, n (g.title)}
      {#if g.title}<p class="text-muted-foreground px-1 pt-3 pb-1 text-xs">{g.title}</p>{/if}
      <div class="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]">
        {#if !n && !find.trim()}
          <button type="button" role="radio" aria-checked={!value} aria-label="No emoji" title="No emoji" class={CELL} onclick={() => (value = "")}><XIcon class="text-muted-foreground size-4" /></button>
        {/if}
        {#each g.list as e, i (e.char)}
          <button type="button" role="radio" aria-checked={value === e.char} aria-label={e.name} title={e.name} tabindex={!n && !i && find.trim() ? 0 : !n && value === e.char ? 0 : -1} class={CELL} onclick={() => (value = e.char)}>{e.char}</button>
        {/each}
      </div>
    {/each}
  </div>
</div>
