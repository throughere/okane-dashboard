<script lang="ts">
  import { Action } from "#lib/client/action.svelte.ts";
  import { setRegular } from "#lib/client/commands/index.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import AppSelect from "#lib/components/app/app-select.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { EVERY, EVERY_LABEL } from "#lib/engine/index.ts";

  let { payees, onadded, onclosed }: { payees: string[]; onadded: (payee: string) => void; onclosed: () => void } = $props();

  const act = new Action();
  let open = $state(true);
  const f = $state({ payee: "", every: "month" });

  async function add(e: SubmitEvent) {
    e.preventDefault();
    if (!(await act.run((l) => setRegular(l, { payee: f.payee, amount: null, currency: null, every: f.every })))) return;
    open = false;
    onadded(f.payee);
  }
</script>

<Popup bind:open title="New regular payment" busy={act.pending} error={act.error} onsubmit={add} focus="n-payee" {onclosed}>
  <Field label="Payee" for="n-payee">
    <AppCombobox id="n-payee" options={payees.map((p) => ({ value: p, label: p }))} bind:value={f.payee} onchange={() => act.reset()} />
  </Field>
  <Field label="How often" for="n-every">
    <AppSelect id="n-every" options={EVERY.map((e) => ({ value: e, label: EVERY_LABEL[e] }))} bind:value={f.every} />
  </Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending}>Add</Button>
  {/snippet}
</Popup>
