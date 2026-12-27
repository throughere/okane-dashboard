<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import XIcon from "@lucide/svelte/icons/x";
  import { Action } from "#lib/client/action.svelte.ts";
  import { assetFields, createAsset, deleteAsset, newId, parseAmount, readPhoto, updateAsset } from "#lib/client/commands/index.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { takeFresh } from "#lib/client/form.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import Confirm from "#lib/components/app/confirm.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import DatePicker from "#lib/components/app/date-picker.svelte";
  import Field from "#lib/components/app/field.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { currencyExponent, formatMoney, fromMinor } from "#lib/currency.ts";
  import { converter } from "#lib/engine/fx.ts";
  import type { Ledger, Purchase, Thing } from "#lib/engine/index.ts";
  import { localDay } from "#lib/time.ts";
  import Photo from "./photo.svelte";

  let {
    thing,
    photo,
    purchases,
    currencies,
    onclosed,
  }: { thing: Thing | null; photo: string | null; purchases: Purchase[]; currencies: number[]; onclosed: () => void } = $props();

  const act = new Action();
  const id = newId(), photoId = newId();
  const typed = (minor: number, currency: number) => fromMinor(minor, currency).toFixed(currencyExponent(currency));
  const read = (t: Thing | null) => {
    const plain = (minor: number | null | undefined) => (t && minor != null ? typed(minor, t.currency) : "");
    return {
      name: t?.name ?? "",
      boughtOn: t?.boughtOn ?? "",
      price: plain(t?.price),
      currentPrice: plain(t?.currentPrice),
      usedPrice: plain(t?.usedPrice),
      currency: String(t?.currency ?? db.ledger.currency),
      note: t?.note ?? "",
      soldPrice: plain(t?.soldPrice),
      soldOn: t?.soldOn ?? "",
      linked: t?.purchases ?? [],
      link: t?.photo ?? "",
    };
  };

  let content = $state<HTMLElement | null>(null);
  let open = $state(true);
  let asking = $state(false);
  let seen = untrack(() => read(thing));
  const f = $state(untrack(() => read(thing)));
  $effect.pre(() => {
    const now = thing && read(thing);
    if (now) untrack(() => (seen = takeFresh(f, seen, now)));
  });
  let pick = $state("");

  let chooser = $state<HTMLInputElement | null>(null);
  let chosen = $state.raw<{ file: File; url: string } | null>(null);
  let cleared = $state(false);
  let reading = $state(false);
  let unreadable = $state(false);
  const shown = $derived(cleared ? null : (chosen?.url ?? (f.link.trim() ? (/^https:\/\//i.test(f.link.trim()) ? f.link.trim() : null) : thing?.photoId ? photo : null)));

  function clear() {
    act.reset();
    unreadable = false;
  }

  function setChosen(next: typeof chosen) {
    if (chosen) URL.revokeObjectURL(chosen.url);
    chosen = next;
  }

  onDestroy(() => setChosen(null));

  async function choose(e: Event & { currentTarget: HTMLInputElement }) {
    const input = e.currentTarget, file = input.files?.[0];
    if (!file) return;
    reading = true;
    clear();
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 640 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/webp", 0.85));
      setChosen({ file: new File([blob], "photo.webp", { type: "image/webp" }), url: URL.createObjectURL(blob) });
      f.link = "";
      cleared = false;
    } catch {
      unreadable = true;
    } finally {
      input.value = "";
      reading = false;
    }
  }

  function dropPhoto() {
    content?.focus();
    clear();
    setChosen(null);
    f.link = "";
    cleared = true;
  }

  const labelOf = (p: Purchase) => [showDay(p.day), formatMoney(p.amount, p.currency), p.description ?? p.category].filter(Boolean).join(" · ");
  const options = $derived(purchases.filter((p) => !f.linked.some((l) => l.id === p.id)).map((p) => ({ value: p.id, label: labelOf(p) })));

  const filled = { name: "", boughtOn: "", price: "" };

  function add(id: string) {
    const p = purchases.find((x) => x.id === id);
    pick = "";
    if (!p) return;
    const first = !f.linked.length;
    if (first && (!f.name.trim() || f.name === filled.name)) f.name = filled.name = p.description ?? "";
    if (first && (!f.boughtOn || f.boughtOn === filled.boughtOn)) f.boughtOn = filled.boughtOn = p.day;
    if (first && (!f.price.trim() || f.price === filled.price)) {
      f.price = filled.price = typed(p.amount, p.currency);
      f.currency = String(p.currency);
    }
    follow(() => (f.linked = [...f.linked, p]));
  }

  function paidFor(list: Purchase[]) {
    const to = Number(f.currency), convert = converter(db.ledger.fx);
    const parts = list.map((p) => convert(p.amount, p.currency, to, p.day));
    return !parts.length || parts.some((v) => v == null) ? null : Math.max(0, parts.reduce<number>((n, v) => n + v!, 0));
  }

  function priced() {
    try {
      return parseAmount(f.price, Number(f.currency));
    } catch {
      return 0;
    }
  }

  function follow(change: () => void) {
    const same = !!f.linked.length && paidFor(f.linked) === priced();
    change();
    if (!same) return;
    const now = paidFor(f.linked);
    if (now) f.price = typed(now, Number(f.currency));
    filled.price = f.price;
  }

  function unlink(id: string) {
    content?.focus();
    follow(() => (f.linked = f.linked.filter((p) => p.id !== id)));
  }

  const payments = $derived.by(() => {
    const to = Number(f.currency), paid = paidFor(f.linked), price = priced();
    if (paid == null || paid === price) return "";
    if (paid > price && f.linked.length === 1 && f.linked[0].currency === to) return "";
    return `${formatMoney(paid, to)} paid${price > paid ? ` · ${formatMoney(price - paid, to)} left` : ""}`;
  });

  const source = (ledger: Ledger) => ({ ledger, store: db.store });

  async function save(e: SubmitEvent) {
    e.preventDefault();
    clear();
    const done = await act.run(async (l) => {
      const fields = assetFields({ ...f, soldPrice: thing ? f.soldPrice : undefined, transactionIds: f.linked.map((p) => p.id) });
      const change = await readPhoto({ file: chosen?.file, clear: cleared, url: f.link, urlWas: seen.link, id: photoId });
      return thing ? updateAsset(source(l), { ...fields, id: thing.id }, change) : createAsset(source(l), { ...fields, id }, change);
    });
    if (done) open = false;
  }

  function ask() {
    clear();
    asking = true;
  }

  async function remove() {
    if (!thing) return;
    const { id } = thing;
    if ((await act.run((l) => deleteAsset(l, { id }))) || !db.get(id)) asking = open = false;
  }
</script>

{#snippet start()}<Button variant="destructive-ghost" onclick={ask}>Delete</Button>{/snippet}

<Popup bind:open bind:ref={content} title={thing?.name ?? "New thing"} size="md" bodyClass="sm:grid-cols-2" busy={act.pending}
  error={asking ? null : unreadable ? "This photo can’t be opened" : act.error} onsubmit={save} oninput={clear} {onclosed} start={thing ? start : undefined}
  onOpenAutoFocus={(e) => {
    e.preventDefault();
    if (matchMedia("(pointer: coarse)").matches) content?.focus();
    else document.getElementById("t-name")?.focus();
  }}>
  <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 sm:col-span-2">
    <Photo src={shown} onbroken={() => (unreadable = !!chosen || f.link.trim() !== seen.link)} class="size-24 max-sm:size-16.5 sm:row-span-2" />
    <Field label="Name" for="t-name"><Input id="t-name" name="name" bind:value={f.name} autocomplete="off" /></Field>
    <div class="flex gap-2 max-sm:col-span-2 max-sm:mt-1">
      <Button variant="outline" class="touch:h-10" disabled={reading} onclick={() => chooser?.click()}>Upload photo</Button>
      <Input name="photoUrl" class="min-w-0 flex-1 text-ellipsis" bind:value={f.link} placeholder="or paste a link" aria-label="Photo link" oninput={() => { cleared = false; setChosen(null); }} />
      {#if shown}<Button variant="ghost" class="text-muted-foreground touch:h-10 max-sm:w-10" aria-label="Remove photo" onclick={dropPhoto}><XIcon class="sm:hidden" /><span class="max-sm:hidden">Remove</span></Button>{/if}
    </div>
    <input bind:this={chooser} type="file" accept="image/*" class="hidden" onchange={choose} />
  </div>
  <Field label="Transactions" for="t-purchase" class="sm:col-span-2">
    {#if f.linked.length}
      <ul class="grid max-h-44 grid-cols-[minmax(0,1fr)] gap-1 overflow-y-auto">
        {#each f.linked as p (p.id)}
          <li class="bg-muted flex h-8 items-center gap-2 rounded-md pr-1 pl-2.5 text-[0.9375rem] touch:h-10">
            <span class="num min-w-0 flex-1 truncate" title={labelOf(p)}>{labelOf(p)}</span>
            <Button variant="ghost" size="icon" class="text-muted-foreground size-6 touch:size-9" aria-label="Remove {p.description ?? 'transaction'}" onclick={() => unlink(p.id)}><XIcon class="size-3.5" /></Button>
          </li>
        {/each}
      </ul>
    {/if}
    <AppCombobox id="t-purchase" {options} bind:value={pick} onchange={add} placeholder={f.linked.length ? "Add another" : "Choose"} />
    {#if payments}<p class="text-muted-foreground num text-xs">{payments}</p>{/if}
  </Field>
  <div class="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
    <Field label="Price" for="t-price"><Input id="t-price" name="price" class="num" bind:value={f.price} inputmode="decimal" autocomplete="off" /></Field>
    <Field label="Currency" for="t-cur"><CurrencyPicker id="t-cur" bind:value={f.currency} pinned={currencies} /></Field>
  </div>
  <Field label="Bought" for="t-bought"><DatePicker id="t-bought" bind:value={f.boughtOn} /></Field>
  <div class="grid grid-cols-2 gap-4 sm:col-span-2">
    <Field label="New today" for="t-now"><Input id="t-now" name="currentPrice" class="num" bind:value={f.currentPrice} inputmode="decimal" autocomplete="off" /></Field>
    <Field label="Used today" for="t-used"><Input id="t-used" name="usedPrice" class="num" bind:value={f.usedPrice} inputmode="decimal" autocomplete="off" /></Field>
    {#if thing}
      <Field label="Sold for" for="t-sold"><Input id="t-sold" name="soldPrice" class="num" bind:value={f.soldPrice} inputmode="decimal" autocomplete="off" oninput={() => (f.soldOn ||= localDay(new Date()))} /></Field>
      {#if f.soldPrice.trim()}<Field label="Sold on" for="t-sold-on"><DatePicker id="t-sold-on" bind:value={f.soldOn} /></Field>{/if}
    {/if}
  </div>
  <Field label="Note" for="t-note" class="sm:col-span-2"><Textarea id="t-note" name="note" rows={2} bind:value={f.note} /></Field>
  {#snippet footer()}
    <Button variant="ghost" disabled={act.pending} onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" disabled={act.pending || reading}>{thing ? "Save" : "Add"}</Button>
  {/snippet}
</Popup>

<Confirm bind:open={asking} title="Delete “{thing?.name ?? ''}”?" body={thing?.purchases.length ? "Its transactions stay." : undefined} busy={act.pending} error={act.error} onconfirm={remove} />
