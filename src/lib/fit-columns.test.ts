import { expect, test } from "bun:test";
import { fitColumns, roomFor } from "./fit-columns.ts";

const ROOM = { name: 200, net: 160, income: 160, expense: 160, first: 110 };
type Key = keyof typeof ROOM;
const GROUPS: Key[][] = [["name", "net"], ["income", "expense"], ["first"]];
const fit = (width: number, keep = 2) => {
  const f = fitColumns(width, GROUPS, keep, (k, whole) => (whole && ROOM[k] === 160 ? 120 : ROOM[k]));
  return [f.whole, f.fits, [...f.shown].join(" ")];
};

test("columns are left out before money is cut, and cents before columns", () => {
  expect(fit(800)).toEqual([false, true, "name net income expense first"]);
  expect(fit(700)).toEqual([false, true, "name net income expense"]);
  expect(fit(600)).toEqual([true, true, "name net income expense"]);
  expect(fit(600, 1)).toEqual([false, true, "name net"]);
  expect(fit(400)).toEqual([false, true, "name net"]);
  expect(fit(330)).toEqual([true, true, "name net"]);
  expect(fit(300)).toEqual([true, false, "name net"]);
});

test("widths fill the table, and every column grows alike", () => {
  const shares = (width: number) => {
    const f = fitColumns(width, GROUPS, 2, (k) => ROOM[k]);
    return [...f.shown].map((k) => (Number(/[\d.]+/.exec(f.share(k))![0]) / 100) * width);
  };
  for (const width of [720, 2000]) expect(shares(width).reduce((a, b) => a + b)).toBeCloseTo(width);
  expect(shares(1000).map(Math.round)).toEqual([253, 203, 203, 203, 139]);
  expect(roomFor(["₴1.00", "−₴198,191,262.70"], 100)).toBeGreaterThan(roomFor(["−₴198,191,263"], 100));
  expect(roomFor(["−KWD 768,224.874"], 100)).toBeGreaterThanOrEqual(176);
  expect(roomFor([], 100)).toBe(100);
});
