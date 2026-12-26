<script lang="ts">
  let { class: klass = "" }: { class?: string } = $props();
</script>

<p class="text-muted-foreground text-sm {klass}" role="status">
  Some amounts have no exchange rate. <a href="/rates" class="hover:text-foreground whitespace-nowrap underline underline-offset-2">Update rates</a>
</p>
