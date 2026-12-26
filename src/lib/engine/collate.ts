const icu = new Intl.Collator("en-US");
const IGNORED = /[\p{P}\p{Z}\p{C}\p{Sm}\p{Sk}\p{So}]/u;
const IGNORED_ALL = new RegExp(IGNORED.source, "gu");
const KEEP = new Set(["№"]);
const DIGITS = /^\d*$/;
const MAX = 0x110000;

type Key = { s: string; digits: boolean };
const keys = new Map<string, Key>();

function key(s: string): Key {
  let k = keys.get(s);
  if (!k) {
    const v = s.replace(IGNORED_ALL, (ch) => (KEEP.has(ch) ? ch : ""));
    k = { s: v, digits: DIGITS.test(v) };
    keys.set(s, k);
  }
  return k;
}

function positions(a: string, b: string) {
  const x = [...a], y = [...b];
  const w = (ch: string) => (IGNORED.test(ch) && !KEEP.has(ch) ? ch.codePointAt(0)! : MAX);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = w(x[i]) - w(y[i]);
    if (d) return d;
  }
  return x.length - y.length;
}

const plain = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function collate(a: string, b: string): number {
  if (a === b) return 0;
  const x = key(a), y = key(b);
  const first = x.digits && y.digits ? plain(x.s, y.s) : icu.compare(x.s, y.s);
  return first || positions(a, b) || plain(a, b);
}
