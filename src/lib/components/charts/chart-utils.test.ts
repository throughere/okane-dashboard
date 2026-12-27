import { expect, test } from "bun:test";
import { axisLabels, axisText, compactMoney, moneyText, niceScale, percent, pickLabels, pieSlices, place, textWidth } from "./chart-utils.ts";

const UAH = 980;
const months = Array.from({ length: 26 }, (_, i) => `M${String(i + 1).padStart(2, "0")} 26`);

test("axis labels go evenly up to the last one and never touch", () => {
  for (const n of [2, 7, 12, 13, 25, 26]) {
    for (const W of [120, 220, 330, 600, 1200]) {
      const labels = months.slice(0, n);
      const at = (i: number) => 20 + (i / (n - 1)) * (W - 40);
      const picked = pickLabels(labels, at, W);
      if (picked.length === 1) continue;
      const steps = picked.slice(1).map((p, j) => p.i - picked[j].i);
      expect(picked.at(-1)!.i).toBe(n - 1);
      expect(picked[0].i).toBeLessThan(steps[0]);
      expect(new Set(steps).size).toBe(1);
      for (const [j, p] of picked.slice(1).entries()) {
        expect(p.x - textWidth(p.text) / 2).toBeGreaterThan(picked[j].x + textWidth(picked[j].text) / 2);
      }
    }
  }
});

test("axis labels start with the first one when a near step allows it", () => {
  expect(pickLabels(months, (i) => (i / 25) * 640, 640).map((p) => p.i)).toEqual([0, 5, 10, 15, 20, 25]);
  expect(pickLabels(months.slice(0, 12), (i) => 20 + i * 34, 410).map((p) => p.i)).toEqual([1, 3, 5, 7, 9, 11]);
});

test("months of one year go without the year when only so they all fit", () => {
  const rows = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m, i) => ({ key: `2026-${String(i + 1).padStart(2, "0")}`, label: `${m} 26` }));
  expect(axisLabels(rows, (i) => 20 + i * 34, 420, 34).map((p) => p.text).join(" ")).toBe("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec");
  expect(axisLabels(rows, (i) => 20 + i * 100, 1200, 100)[0].text).toBe("Jan 26");
});

test("long names under columns are cut to their column", () => {
  const rows = ["Household items and repairs", "Rent"].map((label) => ({ key: label, label }));
  const picked = axisLabels(rows, (i) => 50 + i * 100, 200, 100);
  expect(picked.map((p) => p.text)).toEqual(["Household…", "Rent"]);
});

test("in narrow columns every second name is written, from the first one", () => {
  const rows = ["Rent", "Food", "Fuel", "Health", "Shoes", "Travel"].map((label) => ({ key: label, label }));
  expect(axisLabels(rows, (i) => 60 + i * 40, 290, 40).map((p) => p.text)).toEqual(["Rent", "Fuel", "Shoes"]);
});

test("compact money", () => {
  const money = (n: number) => compactMoney(n * 100, UAH);
  expect([0, 7.5, 950, 1500, 157_686.85, 999_999, 1_489_905, -1_976_136, 695_412_327].map(money)).toEqual([
    "₴0", "₴7.50", "₴950", "₴1.5k", "₴158k", "₴1M", "₴1.5M", "−₴2M", "₴695M",
  ]);
  expect(axisText([0, 25_000_00, 50_000_00], UAH)).toEqual(["₴0", "₴25k", "₴50k"]);
  expect(axisText([0, 125_000_000], UAH)).toEqual(["₴0", "₴1.25M"]);
  expect(axisText([0, 250, 500, 750], UAH)).toEqual(["₴0", "₴2.50", "₴5.00", "₴7.50"]);
  expect(axisText([0, 750_00, 1_000_00, 1_250_00], UAH)).toEqual(["₴0", "₴750", "₴1k", "₴1.25k"]);
});

test("small shares are never 0%", () => {
  expect([0, 0.001, 0.014, 0.998, 1].map(percent)).toEqual(["0%", "<1%", "1%", ">99%", "100%"]);
});

test("a debt has no share of a balance", () => {
  const rows = [{ key: "a", label: "A", value: -900 }, { key: "b", label: "B", value: 300 }, { key: "c", label: "C", value: 100 }];
  expect(pieSlices(rows, 6, true).map((s) => [s.key, s.size, s.value])).toEqual([["b", 300, 300], ["c", 100, 100], ["a", 0, -900]]);
  expect(pieSlices(rows).map((s) => s.size)).toEqual([900, 300, 100]);
});

test("the last slice counts what the other row already holds", () => {
  const rows = [9, 8, 7, 6, 5, 4, 3, 2].map((value, i) => ({ key: `c${i}`, label: `C${i}`, value }));
  const slices = pieSlices([...rows, { key: "__other", label: "Other (12)", value: 1 }]);
  expect(slices.at(-1)).toMatchObject({ label: "Other (14)", value: 6 });
  expect(slices).toHaveLength(7);
});

test("spending keeps its minus in words, a count and a zero don't have one", () => {
  const out = moneyText(UAH, false, true), count = moneyText(UAH, true, true);
  expect([out.full(101_228), out.short(15_768_685), out.full(0)]).toEqual(["−₴1,012.28", "−₴158k", "₴0.00"]);
  expect(count.full(1_200)).toBe("1,200");
});

test("money in a tooltip is green or red, a balance and a count are plain", () => {
  const net = moneyText(UAH), out = moneyText(UAH, false, true), balance = moneyText(UAH, false, false, true), count = moneyText(UAH, true);
  expect([net.figure(5).ink, net.figure(-5).ink, net.figure(0).ink, out.figure(5).ink]).toEqual(["var(--viz-income)", "var(--viz-expense)", undefined, "var(--viz-expense)"]);
  expect([balance.figure(5).ink, balance.figure(-5).ink, count.figure(5).ink]).toEqual([undefined, undefined, undefined]);
});

test("a scale doesn't leave a third of the chart empty", () => {
  for (const count of [2, 3, 4, 5, 8]) for (const max of [1, 3, 7, 11, 13, 101, 208_000, 1_489_905, 31_000_000]) {
    const { lo, hi, step, ticks } = niceScale(0, max, true, count);
    expect([lo, ticks.at(-1)]).toEqual([0, hi]);
    expect(hi).toBeGreaterThanOrEqual(max);
    expect(ticks.length).toBeLessThanOrEqual(count + 2);
    if (max > 20) expect(hi / max).toBeLessThanOrEqual(1.5);
    expect(Number.isInteger(step)).toBe(true);
  }
  expect(niceScale(0, 208_000, true, 3).ticks).toEqual([0, 75_000, 150_000, 225_000]);
  expect(niceScale(-120, 300, true, 4)).toMatchObject({ lo: -200, hi: 300 });
});

test("the scale of nothing is one line at zero", () => {
  expect(niceScale(0, 0).ticks).toEqual([0]);
  const flat = niceScale(142_000_000, 142_000_000, false);
  expect(flat.lo).toBeLessThan(142_000_000);
  expect(flat.hi).toBeGreaterThan(142_000_000);
});

test("a tooltip stays inside and beside its mark", () => {
  const size = { w: 120, h: 60 };
  for (const x of [0, 150, 380]) {
    const mark = { x0: x, x1: x + 20, y0: 40, y1: 200 };
    const at = place({ mark }, size, 400, 240);
    expect(at.x >= 0 && at.x + size.w <= 400 && at.y >= 0 && at.y + size.h <= 240).toBe(true);
    expect(at.x >= mark.x1 || at.x + size.w <= mark.x0).toBe(true);
  }
  const low = place({ mark: { x0: 200, x1: 210, y0: 10, y1: 20 }, floor: 200, busy: () => ({ y0: 10, y1: 30 }) }, size, 400, 240);
  expect(low.y).toBe(140);
});
