import type { Bodies, Doc } from "#lib/engine/model.ts";
import type { Draft } from "./plan.ts";

export type Account = Doc<Bodies["account"]>;
export type Transaction = Doc<Bodies["transaction"]>;

export type AccountSpec = { externalId: string; type: string; title: string | null; currency: number };

const plainName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export const sameName = (a: string, b: string) => plainName(a) === plainName(b);

export function ensureAccount(draft: Draft, connectionId: string, spec: AccountSpec, newId?: string): Account {
  const existing = draft.children("account", connectionId).find((a) => a.body.externalId === spec.externalId);
  if (existing) return existing;
  const id = draft.put("account", { id: newId, parentId: connectionId, ext: spec.externalId, body: { ...spec } });
  return draft.get("account", id)!;
}
