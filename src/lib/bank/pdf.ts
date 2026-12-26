import { unzlibSync } from "fflate";

export type PdfText = { x: number; y: number; text: string };

const CENTRAL_EUROPEAN =
  "€\u0081‚\u0083„…†‡\u0088‰Š‹ŚŤŽŹ\u0090‘’“”•–—\u0098™š›śťžź\u00a0ˇ˘Ł¤Ą¦§¨©Ş«¬\u00ad®Ż°±˛ł´µ¶·¸ąş»Ľ˝ľżŔÁÂĂÄĹĆÇČÉĘËĚÍÎĎĐŃŇÓÔŐÖ×ŘŮÚŰÜÝŢßŕáâăäĺćçčéęëěíîďđńňóôőö÷řůúűüýţ˙";
const FPDF_TEXT = /BT ([\d.]+) ([\d.]+) Td \(((?:\\.|[^\\)])*)\) Tj/gs;

const centralEuropean = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => (b < 128 ? String.fromCharCode(b) : CENTRAL_EUROPEAN[b - 128])).join("");

function contentOf(bytes: Uint8Array, file: string, id: string): string {
  const [head, dict] = new RegExp(`(?<!\\d)${id} 0 obj\\s*<<([^>]*)>>\\s*stream\\r?\\n`).exec(file)!;
  const start = file.indexOf(head) + head.length;
  const data = bytes.subarray(start, start + Number(/\/Length (\d+)/.exec(dict)![1]));
  return centralEuropean(dict.includes("/FlateDecode") ? unzlibSync(data) : data);
}

export function readPdf(bytes: Uint8Array): PdfText[][] | null {
  const file = new TextDecoder("latin1").decode(bytes);
  if (!file.startsWith("%PDF-")) return null;
  try {
    return [...file.matchAll(/\/Contents (\d+) 0 R/g)].map(([, id]) =>
      [...contentOf(bytes, file, id).matchAll(FPDF_TEXT)].map(([, x, y, text]) =>
        ({ x: Number(x), y: Number(y), text: text.replace(/\\(.)/gs, "$1") })));
  } catch {
    return null;
  }
}
