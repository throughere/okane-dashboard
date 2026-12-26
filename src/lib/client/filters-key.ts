const PREFIX = "okane:transactions:";

export const filtersKey = (userId: string) => PREFIX + userId;

export function forgetFilters() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
}
