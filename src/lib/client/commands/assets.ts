import { isDisplayCurrency } from "#lib/currency.ts";
import { purchasesById } from "#lib/engine/assets.ts";
import { isDay, isUuid, localDay } from "#lib/engine/clock.ts";
import type { Asset, Ledger } from "#lib/engine/ledger.ts";
import type { Bodies } from "#lib/engine/model.ts";
import {
  amount, change, clean, currency, day, docsOf, edit, fail, ledgerOf, now, parseAmount, patch, put, text, uuid,
  type Change, type Source,
} from "./util.ts";

export type AssetInput = {
  name: string;
  boughtOn: string | null;
  price: number;
  currentPrice: number | null;
  usedPrice: number | null;
  currency: number;
  transactionIds: string[];
  note: string | null;
};

export type PhotoChange = { bytes: Uint8Array; type: string } | { url: string | null };

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO = 1_500_000;

export function assetFields(input: {
  name: unknown; boughtOn?: unknown; price: unknown; currentPrice?: unknown; usedPrice?: unknown;
  currency?: unknown; transactionIds?: unknown; note?: unknown;
}): AssetInput {
  const cur = currency(input.currency);
  const price = amount(input.price, cur);
  if (price == null) fail("Price is required");
  const name = text(input.name);
  if (!name) fail("Name is required");
  return {
    name,
    boughtOn: day(input.boughtOn),
    price: price!,
    currentPrice: amount(input.currentPrice, cur),
    usedPrice: amount(input.usedPrice, cur),
    currency: cur,
    transactionIds: (Array.isArray(input.transactionIds) ? input.transactionIds : []).filter(isUuid),
    note: text(input.note) || null,
  };
}

export async function photoChange(input: { file?: Blob | null; url?: string | null }): Promise<PhotoChange> {
  const file = input.file?.size ? input.file : null;
  if (file) {
    if (!PHOTO_TYPES.includes(file.type)) fail("The photo must be a JPEG, PNG or WebP picture");
    if (file.size > MAX_PHOTO) fail("The photo is too big (1.5 MB at most)");
    return { bytes: new Uint8Array(await file.arrayBuffer()), type: file.type };
  }
  const url = (input.url ?? "").trim();
  if (url && !/^https:\/\/[^\s"'<>]+$/i.test(url)) fail("The photo link must start with https://");
  return { url: url || null };
}

export async function readPhoto(input: { file?: Blob | null; clear?: unknown; url?: unknown; urlWas?: unknown }): Promise<PhotoChange | undefined> {
  if (input.file?.size) return photoChange({ file: input.file });
  if (text(input.clear) === "1" || input.clear === true) return { url: null };
  if (input.url !== undefined && text(input.url) !== text(input.urlWas)) return photoChange({ url: text(input.url) });
}

function resolve(l: Ledger, input: AssetInput) {
  const name = clean(input.name);
  if (!name) fail("Give it a name");
  if (!isDisplayCurrency(input.currency)) fail("Unknown currency");
  for (const v of [input.price, input.currentPrice, input.usedPrice]) if (v != null && v < 0) fail("A price can't be negative");
  if (input.boughtOn != null && !isDay(input.boughtOn)) fail("Not a valid date");
  const purchases = purchasesById(l, [...new Set(input.transactionIds.filter(isUuid))]);
  return {
    name,
    currency: input.currency,
    price: input.price,
    currentPrice: input.currentPrice,
    usedPrice: input.usedPrice,
    boughtOn: input.boughtOn ?? purchases.map((p) => p.day).sort()[0] ?? null,
    note: clean(input.note) || null,
    purchases: purchases.map((p) => p.id),
  };
}

function photoDocs(s: Source, assetId: string) {
  return (docsOf(s)?.photo ?? []).filter((p) => p.parentId === assetId);
}

function withPhoto(s: Source, assetId: string, photo: PhotoChange | undefined): { fields: Partial<Bodies["asset"]>; change: Change } {
  if (!photo) return { fields: {}, change: change() };
  const old = photoDocs(s, assetId);
  const at = now();
  if ("bytes" in photo) {
    const [keep, ...rest] = old;
    const doc = keep ? edit("photo", keep, photo.bytes) : put("photo", photo.bytes, { parentId: assetId });
    return {
      fields: { photoType: photo.type, photoUrl: null, photoAt: at },
      change: change([doc], rest.map((p) => p.id)),
    };
  }
  return { fields: { photoType: null, photoUrl: photo.url, photoAt: at }, change: change([], old.map((p) => p.id)) };
}

function owned(l: Ledger, id: unknown): Asset {
  const s = text(id);
  return (isUuid(s) && l.assets.find((a) => a.id === s.toLowerCase())) || fail("Not found");
}

export function createAsset(s: Source, input: AssetInput, photo?: PhotoChange): Change {
  const l = ledgerOf(s);
  const r = resolve(l, input);
  const id = crypto.randomUUID();
  const p = withPhoto(s, id, photo);
  const body: Bodies["asset"] = {
    ...r, photoUrl: null, photoType: null, photoAt: null, soldOn: null, soldPrice: null, ...p.fields,
  };
  const a = put("asset", body, { id });
  return change([a, ...p.change.puts], [], "Added", id);
}

export function updateAsset(s: Source, input: AssetInput & { id: unknown }, photo?: PhotoChange): Change {
  const l = ledgerOf(s);
  const a = owned(l, input.id);
  const r = resolve(l, input);
  const p = withPhoto(s, a.id, photo);
  return change([patch("asset", a, { ...r, ...p.fields }), ...p.change.puts], p.change.deletes, "Saved");
}

export function deleteAsset(s: Source, input: { id: unknown }): Change {
  const a = owned(ledgerOf(s), uuid(input.id));
  return change([], [a.id], "Deleted");
}

export function setSold(s: Source, input: { id: unknown; day?: unknown; price: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const soldOn = day(input.day);
  const raw = text(input.price);
  if (!raw) fail("Price is required");
  const a = owned(l, id);
  const price = parseAmount(raw, a.body.currency);
  if (price < 0) fail("The price can't be negative");
  return change([patch("asset", a, { soldOn: soldOn ?? localDay(Date.now()), soldPrice: price })], [], "Marked as sold");
}

export function setUnsold(s: Source, input: { id: unknown }): Change {
  const a = owned(ledgerOf(s), uuid(input.id));
  return change([patch("asset", a, { soldOn: null, soldPrice: null })], [], "Back in your things");
}
