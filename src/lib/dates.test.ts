import { expect, test } from "bun:test";
import { buildLedger } from "./engine/ledger.ts";
import { resolveRange } from "./engine/widgets.ts";
import { setSettings } from "./client/commands/index.ts";
import { DATE_FORMATS, formatDate, formatRange } from "./dates.ts";
import type { Bodies, Doc } from "./engine/model.ts";

test("every format writes the same day", () => {
  expect(DATE_FORMATS.map((f) => formatDate("2026-03-05", f))).toEqual([
    "2026.03.05", "2026-03-05", "05.03.2026", "05/03/2026", "03/05/2026", "5 Mar 2026",
  ]);
});

test("a period in one year says the year once", () => {
  expect(DATE_FORMATS.map((f) => formatRange("2026-12-10", "2026-12-18", f))).toEqual([
    "2026.12.10 – 12.18", "2026-12-10 – 12-18", "10.12 – 18.12.2026", "10/12 – 18/12/2026", "12/10 – 12/18/2026", "10 Dec – 18 Dec 2026",
  ]);
  expect(formatRange("2025-12-10", "2026-01-18", "YYYY.MM.DD")).toBe("2025.12.10 – 2026.01.18");
  expect(formatRange("2026-12-10", "2026-12-10", "DD.MM.YYYY")).toBe("10.12.2026");
});

test("the format is saved in settings without touching the rest", () => {
  const onboarding = { welcomeSeenAt: "x", checklistDismissedAt: null, accountsReviewedAt: null, encryptionDecidedAt: null, startedAt: "y" };
  const doc: Doc<Bodies["settings"]> = { id: "s", parentId: null, refId: null, ext: null, v: 1, body: { onboarding }, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
  const l = buildLedger({ rates: [], docs: { settings: [doc] } });
  expect(l.dateFormat).toBe("YYYY.MM.DD");
  expect(setSettings(l, { dateFormat: "DD.MM.YYYY" }).puts.map((p) => p.body)).toEqual([{ onboarding, dateFormat: "DD.MM.YYYY" }]);
  expect(() => setSettings(l, { dateFormat: "nope" })).toThrow("Choose one of the date formats");
  doc.body.dateFormat = "nope";
  expect(buildLedger({ rates: [], docs: { settings: [doc] } }).dateFormat).toBe("YYYY.MM.DD");
});

test("custom periods use the format", () => {
  expect(resolveRange({ mode: "static", from: "2026-01-02", to: "2026-02-03" }, undefined, "2026-12-25", "DD/MM/YYYY").label).toBe("02/01 – 03/02/2026");
});
