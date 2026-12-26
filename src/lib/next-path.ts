const HERE = "http://okane.invalid";

export function nextPath(to: string | null | undefined): string {
  if (!to || !/^\/(?![/\\])/.test(to)) return "/";
  try {
    const u = new URL(to, HERE);
    const path = u.pathname + u.search + u.hash;
    return u.origin === HERE && new URL(path, HERE).origin === HERE && !path.startsWith("//") ? path : "/";
  } catch {
    return "/";
  }
}

export function loginPath(from: { pathname: string; search: string; hash?: string }, page = "/login"): string {
  const to = nextPath(from.pathname + from.search + (from.hash ?? ""));
  return to === "/" || to === "/logout" ? page : `${page}?to=${encodeURIComponent(to)}`;
}

export const wantedPath = (url: { searchParams: { get(name: string): string | null }; hash: string }): string =>
  nextPath((url.searchParams.get("to") ?? "/") + url.hash);
