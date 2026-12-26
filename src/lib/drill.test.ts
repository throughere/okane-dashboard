import { expect, test } from "bun:test";
import { drillHref, drillSpec, parseDrill, splitDrill, type DrillSpec } from "./drill.ts";
import { DEFAULT_CONFIG } from "./engine/widgets.ts";

test("drill links keep the spec in the fragment", () => {
  const spec: DrillSpec = { label: "Food & drinks · 50% off + more", counted: true, from: "2024-01-01", to: "2024-12-31", search: "a#b?c", direction: "out" };
  const href = drillHref(spec);
  const [path, frag] = href.split("#");
  expect(path).toBe("/transactions");
  expect(href).not.toContain("?");
  expect(parseDrill(new URLSearchParams(frag).get("d"))).toEqual(spec);
});

test("the days of a link are a period of their own", () => {
  const days = (d: Partial<DrillSpec>) => {
    const { from, to } = splitDrill({ label: "x", counted: true, ...d });
    return [from, to];
  };
  const year = { from: "2026-01-15", to: "2026-12-31" };
  expect(days(year)).toEqual(["2026-01-15", "2026-12-31"]);
  expect(days({ ...year, group: "category", key: "Food" })).toEqual(["2026-01-15", "2026-12-31"]);
  expect(days({ ...year, group: "month", key: "2026-02" })).toEqual(["2026-02-01", "2026-02-28"]);
  expect(days({ ...year, group: "month", key: "2026-01" })).toEqual(["2026-01-15", "2026-01-31"]);
  expect(days({ ...year, group: "day", key: "2026-03-04" })).toEqual(["2026-03-04", "2026-03-04"]);
  expect(days({ group: "year", key: "2025" })).toEqual(["2025-01-01", "2025-12-31"]);
  expect(days({ group: "month", key: "2026-02", shift: { start: 5, end: 0 } })).toEqual(["2026-02-06", "2026-02-28"]);
  expect(days({ group: "month", key: "2026-02", shift: { start: -3, end: -3 } })).toEqual(["2026-01-29", "2026-02-25"]);
  expect(splitDrill({ label: "x", counted: true, group: "month", key: "2026-02" }).spec).toEqual({ label: "x", counted: true });
  expect(splitDrill({ label: "x", counted: true, group: "weekday", key: "1" }).spec).toMatchObject({ group: "weekday", key: "1" });
});

test("a link is named after its widget, and its row when that isn't a date", () => {
  const name = (group: string, key: string, row: string) =>
    drillSpec({ ...DEFAULT_CONFIG, group: group as never }, { from: null, to: null }, "Spending", key, row).label;
  expect(name("category", "Food", "Food")).toBe("Spending · Food");
  expect(name("month", "2026-02", "February")).toBe("Spending");
});

test("a balance opens everything that made it, for one account too", () => {
  const spec = drillSpec({ ...DEFAULT_CONFIG, metric: "balance", group: "account" }, { from: "2026-01-01", to: "2026-05-31" }, "Balance", "Card", "Card", 980);
  expect(spec).toMatchObject({ label: "Balance · Card", counted: false, from: null, to: "2026-05-31", group: "account", key: "Card" });
});
