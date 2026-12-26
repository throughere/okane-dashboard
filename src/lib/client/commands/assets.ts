import { isDisplayCurrency, plainNumber } from "#lib/currency.ts";
import { purchasesById } from "#lib/engine/assets.ts";
import { isDay, isUuid, localDay } from "#lib/engine/clock.ts";
import type { Asset, Ledger } from "#lib/engine/ledger.ts";
import type { Bodies } from "#lib/engine/model.ts";
import {
  amount, change, clean, currency, day, docsOf, edit, fail, ledgerOf, newId, now, patch, put, text, uuid,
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
  soldPrice?: number | null;
  soldOn?: string | null;
};

export type PhotoChange = { bytes: Uint8Array; type: string; id?: string } | { url: string | null };

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO = 1_500_000;

function priceOf(v: unknown, cur: number, field: string): number | null {
  const s = text(v);
  if (Number.isNaN(Number(plainNumber(s).replace("−", "-")))) fail(`“${s}” isn’t a price`, field);
  const n = amount(s, cur, field);
  if (n != null && n < 0) fail("A price can’t be negative", field);
  return n;
}

export function assetFields(input: {
  name: unknown; boughtOn?: unknown; price: unknown; currentPrice?: unknown; usedPrice?: unknown;
  currency?: unknown; transactionIds?: unknown; note?: unknown; soldPrice?: unknown; soldOn?: unknown;
}): AssetInput {
  const cur = currency(input.currency);
  const name = text(input.name);
  if (!name) fail("Enter a name", "name");
  const price = priceOf(input.price, cur, "price") ?? fail("Enter a price", "price");
  return {
    name,
    boughtOn: day(input.boughtOn),
    price,
    currentPrice: priceOf(input.currentPrice, cur, "currentPrice"),
    usedPrice: priceOf(input.usedPrice, cur, "usedPrice"),
    currency: cur,
    transactionIds: (Array.isArray(input.transactionIds) ? input.transactionIds : []).filter(isUuid),
    note: text(input.note) || null,
    ...(input.soldPrice === undefined ? {} : { soldPrice: priceOf(input.soldPrice, cur, "soldPrice"), soldOn: day(input.soldOn) }),
  };
}

export async function photoChange(input: { file?: Blob | null; url?: string | null; id?: string }): Promise<PhotoChange> {
  const file = input.file?.size ? input.file : null;
  if (file) {
    if (!PHOTO_TYPES.includes(file.type)) fail("This photo can’t be opened");
    if (file.size > MAX_PHOTO) fail("This photo is too big");
    return { bytes: new Uint8Array(await file.arrayBuffer()), type: file.type, id: input.id };
  }
  const url = (input.url ?? "").trim();
  if (url && !/^https:\/\/[^\s"'<>]+$/i.test(url)) fail("The link must start with https://", "photoUrl");
  return { url: url || null };
}

export async function readPhoto(input: { file?: Blob | null; clear?: unknown; url?: unknown; urlWas?: unknown; id?: string }): Promise<PhotoChange | undefined> {
  if (input.file?.size) return photoChange({ file: input.file, id: input.id });
  if (text(input.clear) === "1" || input.clear === true) return { url: null };
  if (input.url !== undefined && text(input.url) !== text(input.urlWas)) return photoChange({ url: text(input.url) });
}

function resolve(l: Ledger, input: AssetInput) {
  const name = clean(input.name);
  if (!name) fail("Enter a name", "name");
  if (!isDisplayCurrency(input.currency)) fail("Unknown currency");
  for (const v of [input.price, input.currentPrice, input.usedPrice, input.soldPrice]) if (v != null && v < 0) fail("A price can’t be negative");
  if (input.boughtOn != null && !isDay(input.boughtOn)) fail("Enter a date");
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
    const doc = keep ? edit("photo", keep, photo.bytes) : put("photo", photo.bytes, { id: photo.id, parentId: assetId });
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

export function createAsset(s: Source, input: AssetInput & { id?: string }, photo?: PhotoChange): Change {
  const l = ledgerOf(s);
  const r = resolve(l, input);
  const id = input.id ?? newId();
  const p = withPhoto(s, id, photo);
  const body: Bodies["asset"] = {
    ...r, photoUrl: null, photoType: null, photoAt: null, soldOn: null, soldPrice: null, ...p.fields,
  };
  const a = put("asset", body, { id });
  return change([a, ...p.change.puts], [], "Added", id);
}

function sale({ soldPrice, soldOn }: AssetInput): Partial<Bodies["asset"]> {
  if (soldPrice === undefined) return {};
  return { soldPrice, soldOn: soldPrice == null ? null : (soldOn ?? localDay(Date.now())) };
}

export function updateAsset(s: Source, input: AssetInput & { id: unknown }, photo?: PhotoChange): Change {
  const l = ledgerOf(s);
  const a = owned(l, input.id);
  const r = resolve(l, input);
  const p = withPhoto(s, a.id, photo);
  return change([patch("asset", a, { ...r, ...sale(input), ...p.fields }), ...p.change.puts], p.change.deletes, "Saved");
}

export function deleteAsset(s: Source, input: { id: unknown }): Change {
  const id = uuid(input.id);
  return change([], ledgerOf(s).assets.some((a) => a.id === id) ? [id] : [], "Deleted");
}
