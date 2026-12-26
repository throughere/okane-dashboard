import { expect, test } from "bun:test";
import { categoryColor, oneEmoji, toHex, toHsl } from "./category-look.ts";

test("a category takes a named colour or any hex colour, nothing else", () => {
  expect(categoryColor("red")).toStartWith("oklch(");
  expect(categoryColor("#12abEF")).toBe("#12abEF");
  for (const bad of ["", null, "toString", "#123", "#12345g", "red; background: url(x)"]) expect(categoryColor(bad)).toBeNull();
});

test("hex and hue sliders say the same colour", () => {
  for (const hex of ["#000000", "#ffffff", "#ff0000", "#3b82f6", "#8a5a2b"]) expect(toHex(toHsl(hex))).toBe(hex);
});

test("only an emoji is an emoji", () => {
  for (const e of ["🛒", "❤️", "👩🏽‍🚀", "🇺🇦", "1️⃣"]) expect(oneEmoji(` ${e} `)).toBe(e);
  for (const word of ["", "hello", "1", "#"]) expect(oneEmoji(word)).toBeNull();
});
