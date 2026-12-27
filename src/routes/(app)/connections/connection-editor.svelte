<script lang="ts" module>
  import { ApiError } from "#lib/client/api.ts";
  import { Downgrade, Locked } from "#lib/client/codec.ts";
  import { CommandError } from "#lib/client/commands/index.ts";
  import { Stale } from "#lib/client/store.svelte.ts";
  import { statementFormat } from "#lib/bank/index.ts";
  import type { pages } from "#lib/engine/index.ts";

  export type Connection = ReturnType<typeof pages.connections>["connections"][number];

  const EXTENSION = { CSV: ".csv", Excel: ".xlsx", PDF: ".pdf" };
  const A_FILE = { CSV: "a CSV file", Excel: "an Excel file", PDF: "a PDF file" };

  const known = (e: unknown) => e instanceof ApiError || e instanceof Stale || e instanceof Locked || e instanceof Downgrade || e instanceof CommandError;

  export async function plain<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (known(e) || e instanceof TypeError || !(e instanceof Error)) throw e;
      throw new CommandError(e.message);
    }
  }
</script>

<script lang="ts">
  import { count } from "#lib/count.ts";
  import { untrack } from "svelte";
  import { notice } from "#lib/components/app/notice.svelte.ts";
  import { Action, errorMessage } from "#lib/client/action.svelte.ts";
  import { deleteConnection, renameConnection } from "#lib/client/commands/index.ts";
  import { commitPlan } from "#lib/client/plan.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { readStatements, type Plan } from "#lib/bank/index.ts";
  import ConnectionDialog from "./connection-dialog.svelte";
  import { fileDrop } from "./file-drop.svelte.ts";
  import ImportDialog, { type Picked } from "./import-dialog.svelte";
  import UndoDialog from "./undo-dialog.svelte";

  let { conn, onclose }: { conn: Connection | null; onclose: () => void } = $props();

  const act = new Action();
  let file = $state<HTMLInputElement | null>(null);
  let importing = $state.raw<{ conn: Connection; files: Picked[] } | null>(null);
  let undoing = $state.raw<Connection | null>(null);

  const openId = $derived(conn?.id);
  $effect(() => {
    if (openId) untrack(() => act.reset());
  });

  const perform = async (fn: () => Promise<unknown>) => (await act.task(() => plain(fn).then(() => true))) === true;
  const rename = (id: string, label: string) => perform(() => db.run((l) => renameConnection(l, { id, label })));

  async function remove(id: string) {
    if (await perform(() => db.run((l) => deleteConnection(l, { id })))) onclose();
  }

  function pickFiles(from: Connection, input: HTMLInputElement) {
    const chosen = [...(input.files ?? [])];
    input.value = "";
    if (chosen.length) importFiles(from, chosen);
  }

  function refuse(text: string) {
    if (conn) act.error = text;
    else notice.fail(text);
  }

  export async function importFiles(from: Connection, chosen: File[]) {
    act.reset();
    notice.close();
    const format = statementFormat(from.provider)!;
    if (chosen.some((f) => !f.name.toLowerCase().endsWith(EXTENSION[format]))) return refuse(`Choose ${A_FILE[format]}`);
    const files: Picked[] = [];
    for (const f of chosen) {
      try {
        for (const statement of await readStatements(from.provider, f)) files.push({ name: f.name, statement });
      } catch (e) {
        const text = errorMessage(e instanceof Error ? new CommandError(e.message) : e);
        return refuse(chosen.length > 1 ? `${f.name}: ${text}` : text);
      }
    }
    if (!files.length) return refuse(`No transactions in the ${chosen.length > 1 ? "files" : "file"}`);
    onclose();
    importing = { conn: from, files };
  }

  function startUndo(from: Connection) {
    act.reset();
    onclose();
    undoing = from;
  }

  async function save(plan: Plan, added = 0) {
    if (!(await perform(() => commitPlan()(plan)))) return;
    importing = null;
    undoing = null;
    if (added) notice.say(`${count(added, "transaction")} imported`);
    else notice.close();
  }
</script>

<svelte:window ondragover={fileDrop.page.ondragover} ondragleave={fileDrop.page.ondragleave} ondrop={fileDrop.page.ondrop} />

{#if conn}
  {@const c = conn}
  {@const format = statementFormat(c.provider)}
  {#key c.id}
    {#if format}
      <input bind:this={file} type="file" accept={EXTENSION[format]} multiple class="sr-only"
        tabindex="-1" aria-hidden="true" onchange={(e) => pickFiles(c, e.currentTarget)} />
    {/if}
    <ConnectionDialog conn={c} {format} busy={act.pending} failed={act.error}
      onimport={() => file?.click()} onfiles={(files) => importFiles(c, files)} onundo={() => startUndo(c)} onrename={(label) => rename(c.id, label)} onedit={() => act.reset()} onremove={() => remove(c.id)} {onclose} />
  {/key}
{/if}

{#if importing}
  <ImportDialog conn={importing.conn} files={importing.files} busy={act.pending} failed={act.error} onconfirm={({ plan, added }) => save(plan, added)} onclose={() => (importing = null)} />
{:else if undoing}
  <UndoDialog conn={undoing} busy={act.pending} failed={act.error} onconfirm={(plan) => save(plan)} onclose={() => (undoing = null)} />
{/if}
