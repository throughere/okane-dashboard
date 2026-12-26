import { expect, test } from "bun:test";
import { takeFresh } from "./form.ts";

test("untouched fields take the fresh values, changed ones stay", () => {
  const seen = { name: "Food", icon: "🍞", list: [{ value: "a" }] };
  const form = { name: "Meals", icon: "🍞", list: [{ value: "a" }] };
  const now = { name: "Eating", icon: "🍔", list: [{ value: "a" }, { value: "b" }] };
  expect(takeFresh(form, seen, now)).toBe(now);
  expect(form).toEqual({ name: "Meals", icon: "🍔", list: now.list });
});
