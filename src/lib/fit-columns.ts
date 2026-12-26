const textWidth = (text: string) => [...text].reduce((px, c) => px + (/[\s.,]/.test(c) ? 4.6 : /[A-Z]/.test(c) ? 12.5 : 9.8), 0);

export const roomFor = (texts: string[], least: number) => Math.max(least, Math.ceil(Math.max(0, ...texts.map(textWidth)) + 28));

const textScale = () => (typeof document === "undefined" ? 1 : parseFloat(getComputedStyle(document.documentElement).fontSize) / 16);

export function fitColumns<K extends string>(px: number, groups: K[][], keep: number, room: (key: K, whole: boolean) => number) {
  const width = px / textScale();
  const total = (n: number, whole: boolean) => groups.slice(0, n).flat().reduce((px, k) => px + room(k, whole), 0);
  let n = keep;
  while (n > 1 && total(n, true) > width) n--;
  const whole = total(n, false) > width;
  while (n < groups.length && total(n + 1, whole) <= width) n++;
  const all = total(n, whole);
  return { whole, fits: all <= width, shown: new Set(groups.slice(0, n).flat()), share: (key: K) => `width: ${(room(key, whole) / all) * 100}%` };
}
