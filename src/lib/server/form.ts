export class UserError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

export function text(f: FormData, key: string): string {
  const v = f.get(key);
  return typeof v === "string" ? v.trim() : "";
}
