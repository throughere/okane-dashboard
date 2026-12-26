import { unzipSync } from "fflate";
import { parseLocal } from "#lib/time.ts";

const SHEET = /^xl\/worksheets\/sheet\d+\.xml$/;
const STRINGS = "xl/sharedStrings.xml";
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

const unescape = (xml: string) =>
  xml.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
    name ? (ENTITIES[name] ?? all) : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)));

const textOf = (xml: string) => unescape([...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

const attribute = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

const columnOf = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function unpack(bytes: Uint8Array) {
  try {
    return unzipSync(bytes, { filter: (f) => f.name === STRINGS || SHEET.test(f.name) });
  } catch {
    return {};
  }
}

export function readXlsx(bytes: Uint8Array): string[][] | null {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  const files = unpack(bytes);
  const sheet = Object.keys(files).filter((name) => SHEET.test(name)).sort()[0];
  if (!sheet) return null;
  const xml = (name: string) => new TextDecoder().decode(files[name]);
  const shared = files[STRINGS] ? [...xml(STRINGS).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : [];

  const rows: string[][] = [];
  for (const [, rowAttrs, rowXml = ""] of xml(sheet).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const cells: string[] = [];
    for (const [, attrs, body = ""] of rowXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const type = attribute(attrs, "t") ?? "n";
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
      const ref = attribute(attrs, "r");
      const at = ref ? columnOf(ref) : cells.length;
      while (cells.length < at) cells.push("");
      if (type === "s") cells[at] = shared[Number(value)] ?? "";
      else if (type === "inlineStr") cells[at] = textOf(body);
      else cells[at] = type === "n" && value ? String(Number(value)) : unescape(value);
    }
    const line = Number(attribute(rowAttrs, "r") ?? rows.length + 1) - 1;
    while (rows.length < line) rows.push([]);
    rows[line] = cells;
  }
  return rows;
}

export function excelDate(text: string): Date | null {
  if (!/^\d{5}(\.\d+)?$/.test(text)) return null;
  const at = Date.UTC(1899, 11, 30) + Math.round(Number(text) * 86_400) * 1000;
  return parseLocal(new Date(at).toISOString().slice(0, 19));
}
