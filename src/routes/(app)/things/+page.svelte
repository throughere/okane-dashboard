<script lang="ts">
  import { showDay } from "#lib/client/dates.svelte.ts";
  import PageChrome from "#lib/components/app/page-chrome.svelte";
  import Panel from "#lib/components/app/panel.svelte";
  import Money from "#lib/components/app/money.svelte";
  import FigureStrip from "#lib/components/app/figure-strip.svelte";
  import EmptyState from "#lib/components/app/empty-state.svelte";
  import AppCombobox from "#lib/components/app/app-combobox.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import DatePicker from "#lib/components/app/date-picker.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import MoreIcon from "@lucide/svelte/icons/ellipsis";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TrashIcon from "@lucide/svelte/icons/trash-2";
  import TagIcon from "@lucide/svelte/icons/tag";
  import UndoIcon from "@lucide/svelte/icons/undo-2";
  import XIcon from "@lucide/svelte/icons/x";
  import PackageIcon from "@lucide/svelte/icons/package";
  import { currencyAlpha, currencyExponent, formatMoney, fromMinor } from "#lib/currency.ts";
  import { localDay } from "#lib/time.ts";
  import { onDestroy, untrack } from "svelte";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { hash, hashHref } from "#lib/client/hash-params.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { pages } from "#lib/engine/index.ts";
  import type { Ledger } from "#lib/engine/index.ts";
  import { Action } from "#lib/client/action.svelte.ts";
  import { assetFields, createAsset, readPhoto, setSold, setUnsold, updateAsset, deleteAsset, type Change } from "#lib/client/commands/index.ts";

  const data = $derived(pages.things(db.ledger, { search: hash }));
  const act = new Action();
  type Item = (typeof data.items)[number];
  type Purchase = (typeof data.purchases)[number];

  const dayLabel = (iso: string | null) => (iso ? showDay(iso) : "—");
  const plain = (minor: number, currency: number) => String(fromMinor(minor, currency));
  const toMinor = (text: string, currency: number) => Math.round(Number(text.replace(",", ".")) * 10 ** currencyExponent(currency)) || 0;
  const pctOf = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
  const pct = (part: number, whole: number) => {
    if (!whole) return "";
    const r = pctOf(part, whole);
    return r === 0 ? "0%" : `${r > 0 ? "+" : "−"}${Math.abs(r)}%`;
  };
  const link = (c: number) => {
    const p = hash.copy();
    p.set("c", String(c));
    return hashHref(page.url.pathname, p);
  };
  const purchaseLabel = (p: Purchase) => `${dayLabel(p.day)} · ${p.description ?? p.category ?? "—"} · ${formatMoney(p.amount, p.currency)}`;

  const held = $derived(data.items.filter((i) => i.soldPrice == null));
  const sold = $derived(data.items.filter((i) => i.soldPrice != null));
  const cost = $derived(held.reduce((a, i) => a + i.priceShown, 0));
  const costNow = $derived(held.reduce((a, i) => a + (i.currentShown ?? i.priceShown), 0));
  const unpriced = $derived(held.filter((i) => i.currentShown == null).length);
  const sellable = $derived(held.filter((i) => i.usedShown != null));
  const toSell = $derived(sellable.reduce((a, i) => a + (i.usedShown ?? 0), 0));
  const sellableCost = $derived(sellable.reduce((a, i) => a + i.priceShown, 0));
  const left = $derived(held.reduce((a, i) => a + i.leftShown, 0));
  const owing = $derived(held.filter((i) => i.left > 0).length);
  const got = $derived(sold.reduce((a, i) => a + (i.soldShown ?? 0), 0));

  type Job =
    | { kind: "add" }
    | { kind: "edit"; item: Item }
    | { kind: "sold"; item: Item }
    | { kind: "delete"; item: Item };
  let job = $state<Job | null>(null);
  const pending = $derived(act.pending);
  let jobError = $state("");
  let f = $state({ name: "", boughtOn: "", price: "", currentPrice: "", usedPrice: "", currency: "980", note: "", day: "", value: "" });
  let linked = $state<Purchase[]>([]);
  let photoInput = $state<HTMLInputElement | null>(null);
  let photoPreview = $state<string | null>(null);
  let previewOwned = false;
  let photoUrl = $state("");
  let photoUrlWas = $state("");
  let photoClear = $state(false);
  let photoBusy = $state(false);

  function setPreview(src: string | null, owned = false) {
    if (previewOwned && photoPreview) URL.revokeObjectURL(photoPreview);
    photoPreview = src;
    previewOwned = owned;
  }

  const bodies = $derived(new Map(db.ledger.assets.map((a) => [a.id, a.body])));
  const wantedPhotos = $derived(
    data.items.flatMap((i) => {
      const b = bodies.get(i.id);
      return i.photoId ? [{ key: `${i.photoId}:${b?.photoAt ?? ""}`, id: i.photoId, type: b?.photoType ?? "image/webp" }] : [];
    }),
  );
  let blobs = $state<Record<string, string>>({});
  const loading = new Set<string>();
  let gone = false;

  async function loadPhoto(w: { key: string; id: string; type: string }) {
    loading.add(w.key);
    try {
      const bytes = (await db.fetchBody(w.id)) as Uint8Array<ArrayBuffer>;
      if (gone || !wantedPhotos.some((x) => x.key === w.key)) return;
      blobs = { ...blobs, [w.key]: URL.createObjectURL(new Blob([bytes], { type: w.type })) };
    } catch {
      return;
    } finally {
      loading.delete(w.key);
    }
  }

  $effect(() => {
    const list = wantedPhotos;
    untrack(() => {
      const keys = new Set(list.map((w) => w.key));
      const stale = Object.keys(blobs).filter((k) => !keys.has(k));
      if (stale.length) {
        for (const k of stale) URL.revokeObjectURL(blobs[k]);
        blobs = Object.fromEntries(Object.entries(blobs).filter(([k]) => keys.has(k)));
      }
      for (const w of list) if (!(w.key in blobs) && !loading.has(w.key)) loadPhoto(w);
    });
  });

  const photoOf = (i: Item) => {
    if (!i.photoId) return i.photo;
    const b = bodies.get(i.id);
    return blobs[`${i.photoId}:${b?.photoAt ?? ""}`] ?? null;
  };

  onDestroy(() => {
    gone = true;
    setPreview(null);
    for (const url of Object.values(blobs)) URL.revokeObjectURL(url);
  });

  async function choosePhoto(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    photoBusy = true;
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/webp", 0.85));
      const small = new File([blob], "photo.webp", { type: "image/webp" });
      const dt = new DataTransfer();
      dt.items.add(small);
      input.files = dt.files;
      setPreview(URL.createObjectURL(small), true);
      photoUrl = "";
      photoClear = false;
    } catch {
      input.value = "";
      jobError = "That picture can't be read. Try a JPEG, PNG or WebP.";
    } finally {
      photoBusy = false;
    }
  }
  let pick = $state("");

  const open = (j: Job) => {
    const i = "item" in j ? j.item : null;
    f = {
      name: i?.name ?? "",
      boughtOn: i?.boughtOn ?? "",
      price: i ? plain(i.price, i.currency) : "",
      currentPrice: i?.currentPrice != null ? plain(i.currentPrice, i.currency) : "",
      usedPrice: i?.usedPrice != null ? plain(i.usedPrice, i.currency) : "",
      currency: String(i?.currency ?? 980),
      note: i?.note ?? "",
      day: i?.soldOn ?? localDay(new Date()),
      value: "",
    };
    linked = i?.purchases ? [...i.purchases] : [];
    setPreview(i ? photoOf(i) : null);
    photoUrl = i?.photo ?? "";
    photoUrlWas = photoUrl;
    photoClear = false;
    pick = "";
    jobError = "";
    job = j;
  };

  const pickOptions = $derived(
    data.purchases.filter((p) => !linked.some((l) => l.id === p.id)).map((p) => ({ value: p.id, label: purchaseLabel(p) })),
  );
  function addPurchase(id: string) {
    const p = data.purchases.find((x) => x.id === id);
    pick = "";
    if (!p) return;
    if (!linked.length) {
      if (!f.name.trim()) f.name = p.description ?? "";
      if (!f.price.trim()) { f.price = plain(p.amount, p.currency); f.currency = String(p.currency); }
      if (!f.boughtOn) f.boughtOn = p.day;
    }
    linked = [...linked, p];
  }
  const linkedTotal = $derived(linked.every((p) => String(p.currency) === f.currency) ? linked.reduce((a, p) => a + p.amount, 0) : null);

  async function perform(fn: (l: Ledger) => Change | Promise<Change>) {
    jobError = "";
    const ch = await act.run(fn);
    if (ch) job = null;
    else if (job && act.error) jobError = act.error;
  }

  const source = (l: Ledger) => ({ ledger: l, store: db.store });

  async function save(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const file = f.get("photoFile");
    const fields = () =>
      assetFields({
        name: f.get("name"),
        boughtOn: f.get("boughtOn"),
        price: f.get("price"),
        currentPrice: f.get("currentPrice"),
        usedPrice: f.get("usedPrice"),
        currency: f.get("currency"),
        transactionIds: f.getAll("transactionIds"),
        note: f.get("note"),
      });
    const photo = () =>
      readPhoto({ file: file instanceof File ? file : null, clear: f.get("photoClear"), url: f.get("photoUrl"), urlWas: f.get("photoUrlWas") });
    const id = f.get("id");
    await perform(async (l) =>
      id == null ? createAsset(source(l), fields(), await photo()) : updateAsset(source(l), { ...fields(), id }, await photo()),
    );
  }

  async function markSold(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await perform((l) => setSold(l, { id: f.get("id"), day: f.get("day"), price: f.get("price") }));
  }

  async function remove(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await perform((l) => deleteAsset(l, { id: f.get("id") }));
  }
</script>

<svelte:head><title>Things · Okane</title></svelte:head>

<PageChrome
  title="Things"
  help={{
    title: "Things",
    body: [
      "Big purchases you own: what you paid and what they are worth now.",
      "Link the transactions that paid for them, and mark them as sold when they go.",
    ],
  }}
>
  {#snippet controls()}
    <CurrencyPicker value={String(data.show)} pinned={data.currencies} class="w-28 shrink-0" onchange={(v) => goto(link(Number(v)))} />
  {/snippet}
  {#snippet actions()}
    <Button size="sm" class="gap-1.5" onclick={() => open({ kind: "add" })}><PlusIcon class="size-4" /> Thing</Button>
  {/snippet}
</PageChrome>

{#if act.error && !job && !jobError}
  <p class="text-destructive mb-4 text-sm" role="alert">{act.error}</p>
{:else if act.success && !job}
  <p class="text-muted-foreground mb-4 text-sm" role="status">{act.success}</p>
{/if}

{#if data.missingRates}
  <p class="text-muted-foreground mb-4 text-sm" role="status">Some prices are left out of the totals: no exchange rate yet. <a href="/rates" class="underline underline-offset-2">Update rates</a></p>
{/if}

{#snippet rowMenu(i: Item)}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="ghost" size="icon" class="text-muted-foreground size-7" aria-label="Menu for {i.name}">
          <MoreIcon class="size-4" />
        </Button>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end" class="w-44">
      <DropdownMenu.Item onSelect={() => open({ kind: "edit", item: i })}><PencilIcon />Edit…</DropdownMenu.Item>
      {#if i.soldPrice == null}
        <DropdownMenu.Item onSelect={() => open({ kind: "sold", item: i })}><TagIcon />Mark as sold…</DropdownMenu.Item>
      {:else}
        <DropdownMenu.Item onSelect={() => perform((l) => setUnsold(l, { id: i.id }))}><UndoIcon />Not sold</DropdownMenu.Item>
      {/if}
      <DropdownMenu.Separator />
      <DropdownMenu.Item variant="destructive" onSelect={() => open({ kind: "delete", item: i })}><TrashIcon />Delete…</DropdownMenu.Item>
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/snippet}

{#snippet thumb(i: { name: string; photo: string | null })}
  <div class="relative aspect-square w-full overflow-hidden rounded-lg border {i.photo ? 'bg-white' : 'bg-muted'}">
    {#if i.photo}
      <img src={i.photo} alt="" loading="lazy" referrerpolicy="no-referrer" class="absolute inset-0 size-full object-contain p-1.5" />
    {:else}
      <PackageIcon class="text-muted-foreground/60 absolute inset-0 m-auto size-6" />
    {/if}
  </div>
{/snippet}

{#snippet picture(i: Item, faded = false)}
  {@const src = photoOf(i)}
  <button
    type="button"
    class="relative block aspect-[4/3] w-full overflow-hidden border-b {src || i.photoId ? 'bg-white' : 'bg-muted'} focus-visible:outline-none"
    onclick={() => open({ kind: "edit", item: i })}
    aria-label="Edit {i.name}"
  >
    {#if src}
      <img
        {src}
        alt=""
        loading="lazy"
        referrerpolicy="no-referrer"
        class="absolute inset-0 size-full object-contain p-6 transition-transform duration-300 group-hover:scale-[1.04] {faded ? 'opacity-60 grayscale' : ''}"
      />
    {:else if !i.photoId}
      <PackageIcon class="text-muted-foreground/50 absolute inset-0 m-auto size-10" />
    {/if}
  </button>
{/snippet}

{#if data.items.length}
  <div class="grid gap-6">
    <FigureStrip
      size="page"
      figures={[
        { label: "Your things", value: formatMoney(cost, data.show), hint: `${held.length} ${held.length === 1 ? "thing" : "things"}` },
        { label: "Cost now", value: formatMoney(costNow, data.show), hint: `${pct(costNow - cost, cost)} vs what you paid${unpriced ? ` · ${unpriced} without a current price` : ""}` },
        ...(sellable.length ? [{ label: "Cost to sell", value: formatMoney(toSell, data.show), hint: `${pct(toSell - sellableCost, sellableCost)} vs what you paid${held.length - sellable.length ? ` · ${held.length - sellable.length} without a used price` : ""}` }] : []),
        ...(owing ? [{ label: "Left to pay", value: formatMoney(-left, data.show), tone: "expense" as const, hint: `${owing} not paid off yet` }] : []),
        ...(sold.length ? [{ label: "Got from selling", value: formatMoney(got, data.show), tone: "income" as const, hint: `${sold.length} sold` }] : []),
      ]}
    />

    {#if held.length}
      <section class="grid gap-3">
        <h2 class="flex items-baseline gap-2 text-sm font-semibold">What you have <span class="text-muted-foreground text-xs font-normal">{held.length}</span></h2>
        <ul class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
          {#each held as i (i.id)}
            {@const share = i.price ? Math.min(1, i.paid / i.price) : 1}
            {@const facts = [i.boughtOn ? `bought ${dayLabel(i.boughtOn)}` : null, i.purchases.length > 1 ? `${i.purchases.length} purchases` : null].filter(Boolean).join(" · ")}
            <li class="group bg-card hover:border-foreground/20 flex flex-col overflow-hidden rounded-xl border transition-[border-color,box-shadow] hover:shadow-lg">
              {@render picture(i)}
              <div class="flex flex-1 flex-col gap-1 p-4 pt-3">
                <div class="flex items-start gap-1">
                  <h3 class="line-clamp-2 min-w-0 flex-1 pt-1 text-sm leading-snug font-medium" title={i.name}>{i.name}</h3>
                  <div class="-mr-2 shrink-0">{@render rowMenu(i)}</div>
                </div>
                {#if i.note}<p class="text-muted-foreground line-clamp-2 text-xs leading-relaxed" title={i.note}>{i.note}</p>{/if}
                {#if facts}<p class="text-muted-foreground/80 text-xs">{facts}</p>{/if}
                <div class="mt-auto pt-3">
                  <Money value={i.priceShown} currency={data.show} tone="plain" class="text-lg font-semibold" />
                  {#if i.currentShown != null || i.usedShown != null}
                    <dl class="text-muted-foreground mt-1 grid grid-cols-[auto_1fr_auto] gap-x-2 gap-y-0.5 text-xs">
                      {#each [["new now", i.currentShown], ["used", i.usedShown]] as const as [label, value] (label)}
                        {#if value != null}
                          <dt>{label}</dt>
                          <dd class="text-right"><Money value={value} currency={data.show} tone="plain" size="xs" class="inline" /></dd>
                          <dd class="num w-10 text-right {pctOf(value - i.priceShown, i.priceShown) > 0 ? 'text-[var(--viz-income)]' : pctOf(value - i.priceShown, i.priceShown) < 0 ? 'text-[var(--viz-expense)]' : ''}">{i.priceShown ? pct(value - i.priceShown, i.priceShown) : ""}</dd>
                        {/if}
                      {/each}
                    </dl>
                  {/if}
                </div>
                {#if i.left > 0}
                  <div class="mt-2 grid gap-1.5">
                    <div class="bg-muted h-1.5 overflow-hidden rounded-full" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Paid off">
                      <div class="h-full rounded-full bg-[var(--viz-income)]" style="width: {share * 100}%"></div>
                    </div>
                    <div class="text-muted-foreground flex justify-between gap-2 text-xs">
                      <span class="num">{Math.round(share * 100)}% paid</span>
                      <span class="whitespace-nowrap"><Money value={-i.leftShown} currency={data.show} size="xs" class="inline" /> left</span>
                    </div>
                  </div>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if sold.length}
      <section class="grid gap-3">
        <h2 class="flex items-baseline gap-2 text-sm font-semibold">Sold <span class="text-muted-foreground text-xs font-normal">{sold.length}</span></h2>
        <ul class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
          {#each sold as i (i.id)}
            {@const result = (i.soldShown ?? 0) - i.priceShown}
            <li class="group bg-card hover:border-foreground/20 flex flex-col overflow-hidden rounded-xl border transition-[border-color,box-shadow] hover:shadow-lg">
              {@render picture(i, true)}
              <div class="flex flex-1 flex-col gap-1 p-4 pt-3">
                <div class="flex items-start gap-1">
                  <h3 class="line-clamp-2 min-w-0 flex-1 pt-1 text-sm leading-snug font-medium" title={i.name}>{i.name}</h3>
                  <div class="-mr-2 shrink-0">{@render rowMenu(i)}</div>
                </div>
                <p class="text-muted-foreground text-xs">sold {dayLabel(i.soldOn)} · paid {formatMoney(i.priceShown, data.show)}</p>
                <div class="mt-auto flex items-baseline justify-between gap-3 pt-3">
                  <Money value={i.soldShown ?? 0} currency={data.show} class="text-lg font-semibold" />
                  <span class="text-xs whitespace-nowrap"><Money value={result} currency={data.show} size="xs" class="inline" /> <span class="text-muted-foreground">{pct(result, i.priceShown)}</span></span>
                </div>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
{:else}
  <Panel>
    <EmptyState icon={PackageIcon} title="Nothing here yet" body="Add something you own, like a laptop, with what you paid for it.">
      {#snippet action()}<Button class="gap-1.5" onclick={() => open({ kind: "add" })}><PlusIcon class="size-4" />Add a thing</Button>{/snippet}
    </EmptyState>
  </Panel>
{/if}

<Dialog.Root open={!!job} onOpenChange={(o) => !o && (job = null)}>
  <Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
    {#if job?.kind === "add" || job?.kind === "edit"}
      <Dialog.Header><Dialog.Title>{job.kind === "add" ? "New thing" : `Edit “${job.item.name}”`}</Dialog.Title></Dialog.Header>
      <form onsubmit={save} class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
        {#if job.kind === "edit"}<input type="hidden" name="id" value={job.item.id} />{/if}
        <div class="flex items-center gap-3">
          <div class="w-16 shrink-0">
            {@render thumb({ name: f.name, photo: photoClear ? null : (photoUrl.trim() || photoPreview) })}
          </div>
          <div class="grid min-w-0 flex-1 gap-1.5">
            <div class="flex gap-2">
              <Button type="button" size="sm" variant="outline" class="h-8" disabled={photoBusy} onclick={() => photoInput?.click()}>{photoBusy ? "Shrinking…" : "Upload photo"}</Button>
              {#if !photoClear && (photoPreview || photoUrl)}
                <Button type="button" size="sm" variant="ghost" class="text-muted-foreground h-8" onclick={() => { photoClear = true; setPreview(null); photoUrl = ""; if (photoInput) photoInput.value = ""; }}>Remove</Button>
              {/if}
            </div>
            <Input name="photoUrl" bind:value={photoUrl} placeholder="or paste an image link (https://…)" class="h-8 text-xs" oninput={() => { photoClear = false; if (photoInput) photoInput.value = ""; setPreview(null); }} />
          </div>
          <input bind:this={photoInput} type="file" name="photoFile" accept="image/*" class="hidden" onchange={choosePhoto} />
          <input type="hidden" name="photoUrlWas" value={photoUrlWas} />
          <input type="hidden" name="photoClear" value={photoClear ? "1" : ""} />
        </div>
        <div class="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label for="t-purchase">Purchases <span class="text-muted-foreground font-normal">(down payment, розстрочка payments…)</span></Label>
          {#if linked.length}
            <ul class="-mr-1 grid max-h-44 grid-cols-[minmax(0,1fr)] gap-1 overflow-x-hidden overflow-y-auto pr-1">
              {#each linked as p (p.id)}
                <input type="hidden" name="transactionIds" value={p.id} />
                <li class="bg-muted/60 flex h-8 items-center gap-2 rounded-md pr-1 pl-2.5 text-[0.9375rem]">
                  <span class="min-w-0 flex-1 truncate" title={purchaseLabel(p)}>{purchaseLabel(p)}</span>
                  <Button type="button" variant="ghost" size="icon" class="text-muted-foreground size-6" aria-label="Unlink {p.description ?? 'purchase'}" onclick={() => (linked = linked.filter((x) => x.id !== p.id))}><XIcon class="size-3.5" /></Button>
                </li>
              {/each}
            </ul>
          {/if}
          <AppCombobox id="t-purchase" options={pickOptions} bind:value={pick} onchange={addPurchase} placeholder={linked.length ? "Add another purchase" : "Link a purchase (optional)"} searchPlaceholder="Find a purchase" />
        </div>
        <div class="grid gap-1.5"><Label for="t-name">Name</Label><Input id="t-name" name="name" bind:value={f.name} placeholder="iPhone 15" required /></div>
        <div class="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
          <div class="grid gap-1.5">
            <Label for="t-price">Price</Label>
            <Input id="t-price" name="price" bind:value={f.price} inputmode="decimal" placeholder="12500" required />
          </div>
          <div class="grid gap-1.5">
            <Label for="t-cur">Currency</Label>
            <CurrencyPicker id="t-cur" name="currency" bind:value={f.currency} pinned={data.currencies} />
          </div>
        </div>
        {#if linked.length}
          {@const priceMinor = toMinor(f.price, Number(f.currency))}
          <p class="text-muted-foreground -mt-1 text-xs">
            Paid so far {linkedTotal != null ? formatMoney(linkedTotal, Number(f.currency)) : "(converted on save)"}{linkedTotal != null && priceMinor > linkedTotal ? ` · ${formatMoney(priceMinor - linkedTotal, Number(f.currency))} left` : ""}
          </p>
        {/if}
        <div class="grid grid-cols-2 gap-3">
          <div class="grid gap-1.5">
            <Label for="t-now">Current price <span class="text-muted-foreground font-normal">(new)</span></Label>
            <Input id="t-now" name="currentPrice" bind:value={f.currentPrice} inputmode="decimal" placeholder="optional" />
          </div>
          <div class="grid gap-1.5">
            <Label for="t-used">Used price <span class="text-muted-foreground font-normal">(to sell)</span></Label>
            <Input id="t-used" name="usedPrice" bind:value={f.usedPrice} inputmode="decimal" placeholder="optional" />
          </div>
        </div>
        <div class="grid gap-1.5"><Label for="t-bought">Bought</Label><DatePicker id="t-bought" name="boughtOn" bind:value={f.boughtOn} /></div>
        <div class="grid gap-1.5"><Label for="t-note">Note</Label><Input id="t-note" name="note" bind:value={f.note} placeholder="128 GB, black" /></div>
        {#if jobError}<p class="text-destructive text-sm" role="alert">{jobError}</p>{/if}
        <Dialog.Footer class="mt-1"><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>{job.kind === "add" ? "Add" : "Save"}</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "sold"}
      <Dialog.Header>
        <Dialog.Title>Sold “{job.item.name}”</Dialog.Title>
        <Dialog.Description>The money you got is a normal transaction; this only records the price.</Dialog.Description>
      </Dialog.Header>
      <form onsubmit={markSold} class="grid gap-3">
        <input type="hidden" name="id" value={job.item.id} />
        <div class="grid grid-cols-[minmax(0,1fr)_10rem] gap-3">
          <div class="grid gap-1.5"><Label for="s-price">Sold for ({currencyAlpha(job.item.currency)})</Label><Input id="s-price" name="price" bind:value={f.value} inputmode="decimal" required autofocus /></div>
          <div class="grid gap-1.5"><Label for="s-day">On</Label><DatePicker id="s-day" name="day" bind:value={f.day} /></div>
        </div>
        {#if jobError}<p class="text-destructive text-sm" role="alert">{jobError}</p>{/if}
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" disabled={pending}>Mark as sold</Button></Dialog.Footer>
      </form>
    {:else if job?.kind === "delete"}
      <Dialog.Header>
        <Dialog.Title>Delete “{job.item.name}”?</Dialog.Title>
        <Dialog.Description>Its transactions stay. If you sold it, use “Mark as sold” instead.</Dialog.Description>
      </Dialog.Header>
      <form onsubmit={remove}>
        <input type="hidden" name="id" value={job.item.id} />
        <Dialog.Footer><Button type="button" variant="ghost" onclick={() => (job = null)}>Cancel</Button><Button type="submit" variant="destructive" disabled={pending}>Delete</Button></Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
