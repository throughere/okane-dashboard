<script lang="ts">
  import { untrack } from "svelte";
  import { currencyAlpha, currencyExponent } from "#lib/currency.ts";

  let { quote, rate, unit }: { quote: number; rate: number; unit: number } = $props();

  const UAH = 980;
  const parse = (s: string) => {
    const n = Number(s.replace(/[\s\u00a0]/g, "").replace(",", "."));
    return s.trim() && Number.isFinite(n) ? n : null;
  };
  const show = (n: number | null, code: number) =>
    n == null
      ? ""
      : n.toLocaleString("en-GB", { minimumFractionDigits: Math.max(2, currencyExponent(code)), maximumFractionDigits: Math.max(2, currencyExponent(code)), useGrouping: false });

  let side = $state<"foreign" | "uah">("foreign");
  let text = $state(untrack(() => String(unit)));

  const amount = $derived(parse(text));
  const foreign = $derived(side === "foreign" ? text : show(amount == null ? null : amount / rate, quote));
  const uah = $derived(side === "uah" ? text : show(amount == null ? null : amount * rate, UAH));
</script>

{#snippet field(code: number, value: string, set: (v: string) => void)}
  <label class="border-input focus-within:border-ring focus-within:ring-ring/50 dark:bg-input/30 flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border px-2.5 focus-within:ring-3">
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
  {@render field(quote, foreign, (v) => ((side = "foreign"), (text = v)))}
  <span class="text-muted-foreground text-sm">=</span>
  {@render field(UAH, uah, (v) => ((side = "uah"), (text = v)))}
</div>
