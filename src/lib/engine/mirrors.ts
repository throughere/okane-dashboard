export const MIRROR_BANKS = {
  jars: "monobank",
  deposits: "monobank",
  bonds: "monobank",
  "bonds-usd": "monobank",
  "revolut-invest": "revolut",
} as const;

export type MirrorId = keyof typeof MIRROR_BANKS;

export const isMirror = (externalId: string): externalId is MirrorId => Object.hasOwn(MIRROR_BANKS, externalId);
