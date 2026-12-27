import { formatNumber } from "#lib/numbers.ts";

export const count = (n: number, word: string) =>
  `${formatNumber(n)} ${n === 1 ? word : word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`}`;

export const importAgain = (n: number) => `You can import ${n === 1 ? "it" : "them"} again.`;
