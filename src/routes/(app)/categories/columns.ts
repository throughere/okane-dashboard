export function columns<T>(list: T[], count: number, height: (item: T) => number): T[][] {
  const cols = Array.from({ length: Math.min(count, list.length) }, () => ({ items: [] as T[], height: 0 }));
  for (const item of list.slice().sort((a, b) => height(b) - height(a))) {
    const shortest = cols.reduce((a, b) => (b.height < a.height ? b : a));
    shortest.items.push(item);
    shortest.height += height(item);
  }
  const at = (item: T) => list.indexOf(item);
  return cols.map((c) => c.items.sort((a, b) => at(a) - at(b))).sort((a, b) => at(a[0]) - at(b[0]));
}
