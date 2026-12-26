<script lang="ts">
  import { goto } from "$app/navigation";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";

  $effect(() => {
    try {
      pages.home(db.ledger);
    } catch (e) {
      if (!(e instanceof pages.Redirect)) throw e;
      goto(e.location, { replace: true });
    }
  });
</script>
