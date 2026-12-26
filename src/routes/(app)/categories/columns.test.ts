import { expect, test } from "bun:test";
import { columns } from "./columns.ts";

const made = (...heights: number[]) => heights.map((height) => ({ height }));
const split = (heights: number[], count: number) => columns(made(...heights), count, (g) => g.height).map((c) => c.map((g) => g.height));

test("groups fill columns of about the same height and keep their order", () => {
  expect(split([4, 4, 3, 9, 2], 2)).toEqual([[4, 4, 3], [9, 2]]);
  expect(split([5, 5, 5, 22, 5, 5, 5], 2)).toEqual([[5, 5, 5, 5, 5], [22, 5]]);
});

test("there are never more columns than groups", () => {
  expect(split([7], 2)).toEqual([[7]]);
  expect(split([], 2)).toEqual([]);
});
