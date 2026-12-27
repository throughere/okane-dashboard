import type { Bodies } from "./model.ts";

export const OWN_IN = "Transfer from own account";
export const OWN_OUT = "Transfer to own account";

export const isOwnTransfer = (category: string | null | undefined): category is string => category === OWN_IN || category === OWN_OUT;

export const changedByHand = ({ edit, category }: Pick<Bodies["transaction"], "edit" | "category">) =>
  Object.entries(edit ?? {}).some(([key, v]) => v != null && !(key === "category" && isOwnTransfer(v as string) && (category == null || isOwnTransfer(category))));

export const MIRROR_BANKS = {
  jars: "monobank",
  deposits: "monobank",
  bonds: "monobank",
  "bonds-usd": "monobank",
  "revolut-invest": "revolut",
} as const;

export type MirrorId = keyof typeof MIRROR_BANKS;

export const isMirror = (externalId: string): externalId is MirrorId => Object.hasOwn(MIRROR_BANKS, externalId);
