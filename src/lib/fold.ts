export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/−/g, "-").toLowerCase().replace(/\s+/g, " ");

export function hasWords(text: string, query: string): boolean {
  const t = fold(text);
  return fold(query).split(" ").every((w) => t.includes(w));
}
