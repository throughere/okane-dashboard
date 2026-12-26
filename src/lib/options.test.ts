import { expect, test } from "bun:test";
import { currencyOptions } from "./currency.ts";
import { bestFirst } from "./options.ts";

const list = [
  { label: "🚌 Public transport", group: "Transport" },
  { label: "🚕 Taxi", group: "Transport" },
  { label: "Winter sports", group: "Fun" },
  { label: "Transport card", group: "No group" },
  { label: "🏃 Sport", group: "Health" },
  { label: "Sport shoes", group: "Clothes" },
];
const found = (query: string) => bestFirst(list, query).map((o) => o.label);

test("the best match comes first: the name, its start, a word in it, then the group", () => {
  expect(found("sport")).toEqual(["🏃 Sport", "Sport shoes", "Winter sports", "🚌 Public transport", "Transport card", "🚕 Taxi"]);
  expect(found(" SPÓRT ")).toEqual(found("sport"));
  expect(found("transport")).toEqual(["Transport card", "🚌 Public transport", "🚕 Taxi"]);
  expect(found("transport taxi")).toEqual(["🚕 Taxi"]);
  expect(found("shoes sport")).toEqual(["Sport shoes"]);
  expect(found("🚕")).toEqual(["🚕 Taxi"]);
  expect(found("nothing")).toEqual([]);
  expect(found("  ")).toEqual(list.map((o) => o.label));
});

test("a currency is found by its code or its name", () => {
  const first = (query: string) => bestFirst(currencyOptions([980]), query)[0]?.label;
  expect(first("usd")).toBe("USD");
  expect(first("us dollar")).toBe("USD");
  expect(first("euro")).toBe("EUR");
});
