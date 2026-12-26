import type { Kind } from "#lib/engine/model.ts";

export type Step = (body: any) => any;

const without = (...keys: string[]): Step => (body) => {
  const out = { ...body };
  for (const k of keys) delete out[k];
  return out;
};

export const STEPS: Partial<Record<Kind, Step[]>> = {
  connection: [without("token", "secret")],
  account: [without("syncedUntil", "backfilledTo")],
};

export class TooNew extends Error {
  constructor(public kind: Kind, public v: number) {
    super(`A ${kind} was saved by a newer version of Okane (v${v}).`);
  }
}

export const version = (kind: Kind) => 1 + (STEPS[kind]?.length ?? 0);

export function upgrade(kind: Kind, v: number, body: unknown): unknown {
  const top = version(kind);
  if (v > top) throw new TooNew(kind, v);
  let out = body;
  for (let at = Math.max(v, 1); at < top; at++) out = STEPS[kind]![at - 1](out);
  return out;
}
