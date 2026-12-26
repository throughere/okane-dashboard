import { expect, test } from "bun:test";
import { drillHref, parseDrill, type DrillSpec } from "./drill.ts";

test("drill links keep the spec in the fragment", () => {
  const spec: DrillSpec = { label: "Food & drinks · 50% off + more", counted: true, from: "2024-01-01", to: "2024-12-31", search: "a#b?c", direction: "out" };
  const href = drillHref(spec);
  const [path, frag] = href.split("#");
  expect(path).toBe("/transactions");
  expect(href).not.toContain("?");
  expect(parseDrill(new URLSearchParams(frag).get("d"))).toEqual(spec);
});
