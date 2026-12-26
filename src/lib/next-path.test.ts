import { expect, test } from "bun:test";
import { loginPath, nextPath, wantedPath } from "./next-path.ts";

test("goes on to a page of this site", () => {
  for (const p of ["/cli?code=BCDF-GHJK", "/settings#s-encryption", "/d/1?a=/b//c", "/transactions?q=https://x.com"]) expect(nextPath(p)).toBe(p);
});

test("anything else goes to the first page", () => {
  for (const p of [
    null, undefined, "", "cli", "//evil.com", "///evil.com", "/\\evil.com", "\\\\evil.com", "https://evil.com", "http:/evil.com",
    "javascript:alert(1)", "data:text/html,x", " //evil.com", "/\t/evil.com", "/\n/evil.com", "/\r\n\\evil.com", "/.//evil.com", "/a/..//evil.com", "/%2e//evil.com",
  ])
    expect(nextPath(p)).toBe("/");
});

test("sign-in remembers the page that was asked for", () => {
  expect(loginPath({ pathname: "/", search: "" })).toBe("/login");
  expect(loginPath({ pathname: "/logout", search: "" })).toBe("/login");
  expect(loginPath({ pathname: "//evil.com", search: "" })).toBe("/login");
  expect(loginPath({ pathname: "/cli", search: "?code=BCDF-GHJK" })).toBe("/login?to=%2Fcli%3Fcode%3DBCDF-GHJK");
  const back = new URL(loginPath({ pathname: "/cli", search: "?code=A&b=c" }), "http://x").searchParams.get("to");
  expect(nextPath(back)).toBe("/cli?code=A&b=c");
});

test("sign-in keeps the filters of the page", () => {
  const filters = { pathname: "/transactions", search: "", hash: "#account=a&account=b&q=caf%C3%A9+%26+bar" };
  const all = filters.pathname + filters.hash;
  for (const page of ["/login", "/recover", "/register"]) expect(wantedPath(new URL(loginPath(filters, page), "http://x"))).toBe(all);
  expect(wantedPath(new URL("http://x/login?to=%2Ftransactions" + filters.hash))).toBe(all);
  expect(wantedPath(new URL("http://x/login"))).toBe("/");
  expect(loginPath({ pathname: "/", search: "" }, "/recover")).toBe("/recover");
});
