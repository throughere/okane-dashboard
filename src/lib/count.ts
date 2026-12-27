export const count = (n: number, word: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? word : word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`}`;

export const importAgain = (n: number) => `You can import ${n === 1 ? "it" : "them"} again.`;
