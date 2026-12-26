export const count = (n: number, word: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? word : word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`}`;
