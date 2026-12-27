<script lang="ts">
  import { untrack } from "svelte";
  import { currencyAlpha, currencyExponent, plainNumber } from "#lib/currency.ts";

  let { quote, base, rate, unit }: { quote: number; base: number; rate: number; unit: number } = $props();

  const parse = (s: string) => {
    const n = Number(plainNumber(s));
    return s.trim() && Number.isFinite(n) ? n : null;
  };
  const show = (n: number | null, code: number) => {
    if (n == null) return "";
    const digits = Math.max(n && Math.abs(n) < 1 ? 4 : 2, currencyExponent(code));
    return n.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
  };

  let side = $state<"quote" | "base">("quote");
  let text = $state(untrack(() => String(unit)));

  const amount = $derived(parse(text));
  const left = $derived(side === "quote" ? text : show(amount == null ? null : amount / rate, quote));
  const right = $derived(side === "base" ? text : show(amount == null ? null : amount * rate, base));
</script>

{#snippet field(code: number, value: string, set: (v: string) => void)}
  <label class="border-input focus-within:border-ring focus-within:ring-ring dark:bg-input/30 flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border px-2.5 focus-within:ring-1">
    <input
      size="1"
      class="num w-full min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none"
      inputmode="decimal"
      autocomplete="off"
      {value}
      oninput={(e) => set(e.currentTarget.value)}
      onfocus={(e) => e.currentTarget.select()}
      aria-label="Amount in {currencyAlpha(code)}"
    />
    <span class="text-muted-foreground text-xs font-medium">{currencyAlpha(code)}</span>
  </label>
{/snippet}

<div class="flex min-w-0 items-center gap-2">
  {@render field(quote, left, (v) => ((side = "quote"), (text = v)))}
  <span class="text-muted-foreground text-sm">=</span>
  {@render field(base, right, (v) => ((side = "base"), (text = v)))}
</div>
