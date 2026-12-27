import { describe, expect, test } from "bun:test";
import { parseMonobank } from "./bank/monobank.ts";
import { instant } from "./client/commands/util.ts";
import { knownTime, localDay, localTime } from "./time.ts";

const enc = new TextEncoder();
const shown = (d: Date) => `${localDay(d)} ${localTime(d)}`;

test("a time is shown only when the bank gave one", () => {
  expect(["2026-06-01T21:00:00.000Z", "2026-06-01T21:00:10.000Z", "2026-06-01T10:05:00.000Z"].map(knownTime)).toEqual(["", "00:00", "13:05"]);
});

describe.each(["Europe/Prague", "Europe/Kyiv", "America/New_York"])("on a device in %s", (zone) => {
  const inZone = async (run: () => Promise<void>) => {
    const old = process.env.TZ;
    process.env.TZ = zone;
    try {
      await run();
    } finally {
      if (old == null) delete process.env.TZ;
      else process.env.TZ = old;
    }
  };

  test("statement times are shown as written in the file", () =>
    inZone(async () => {
      const [{ rows }] = await parseMonobank(enc.encode(`"Date and time",Description,MCC,"Card currency amount, (UAH)","Operation amount","Operation currency","Exchange rate","Commission, (UAH)","Cashback amount, (UAH)",Balance
"13.03.2025 23:00:05",Shop,5411,-90.0,-90.0,UAH,—,—,—,0.0
"01.07.2025 00:20:00",Shop,5411,-1.0,-1.0,UAH,—,—,—,0.0`));
      expect(rows.map((r) => shown(r.date))).toEqual(["2025-03-13 23:00", "2025-07-01 00:20"]);
    }));

  test("a typed time is kept as typed, and a full timestamp stays exact", () =>
    inZone(async () => {
      expect(shown(instant("2025-07-01T00:20"))).toBe("2025-07-01 00:20");
      expect(shown(instant("2025-07-01"))).toBe("2025-07-01 00:00");
      expect(instant("2025-07-01T10:00:00Z").toISOString()).toBe("2025-07-01T10:00:00.000Z");
      expect(() => instant("2025-07-01T25:00")).toThrow("Enter a time like 09:30");
      expect(() => instant("2025-07-01T24:00")).toThrow("Enter a time like 09:30");
      expect(() => instant("2025-13-01T10:00")).toThrow("Enter a date");
    }));
});
