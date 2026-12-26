<script lang="ts">
  import { formatMoney } from "#lib/currency.ts";

  let {
    value,
    currency,
    tone = "auto",
    size = "sm",
    whole = false,
    text,
    class: klass = "",
  }: {
    value: number;
    currency: number;
    tone?: "auto" | "income" | "expense" | "plain";
    size?: "xs" | "sm" | "lg" | "display";
    whole?: boolean;
    text?: string;
    class?: string;
  } = $props();

  const colour = $derived(
    tone === "plain" ? "text-foreground"
      : value === 0 ? "text-muted-foreground"
      : tone === "income" || (tone !== "expense" && value > 0) ? "text-[var(--viz-income)]"
      : tone === "expense" || value < 0 ? "text-[var(--viz-expense)]"
      : "text-muted-foreground",
  );
  const sizing = $derived(
    {
      xs: "text-xs",
      sm: "text-[0.9375rem]",
      lg: "text-2xl font-semibold tracking-[-0.02em]",
      display: "text-[clamp(1.5rem,6cqi,2.5rem)] leading-[1.05] font-semibold tracking-[-0.025em]",
    }[size],
  );
</script>

<span class="num {sizing} {colour} {klass}">{text ?? formatMoney(value, currency, whole)}</span>
