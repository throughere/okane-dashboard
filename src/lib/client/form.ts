import { same } from "./commands/util.ts";

export function takeFresh<T extends object>(form: T, seen: T, now: T): T {
  for (const key of Object.keys(now) as (keyof T)[]) if (same(form[key], seen[key])) form[key] = now[key];
  return now;
}
