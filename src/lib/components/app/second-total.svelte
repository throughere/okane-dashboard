<script lang="ts">
  import { formatMoney } from "#lib/currency.ts";

  let { value, currency, whole = false, class: klass = "" }: { value: number; currency: number; whole?: boolean; class?: string } = $props();
</script>

<span class="num text-muted-foreground block text-xs leading-tight font-normal {klass}">{formatMoney(value, currency, whole)}</span>
