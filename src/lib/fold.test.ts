import { expect, test } from "bun:test";
import { hasWords } from "./fold.ts";

test("words are found in any order and without accents", () => {
  expect(hasWords("Česká spořitelna", "sporitelna ceska")).toBe(true);
  expect(hasWords("Česká spořitelna", " ČESKÁ ")).toBe(true);
  expect(hasWords("Česká spořitelna", "ceska banka")).toBe(false);
  expect(hasWords("Їжа", "їжа")).toBe(true);
  expect(hasWords("Food", "")).toBe(true);
  expect(hasWords("less than −100.00", "-100")).toBe(true);
});
