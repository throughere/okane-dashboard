import { json, redirect } from "@sveltejs/kit";
import type { Handle } from "@sveltejs/kit/hooks";
import { loginPath } from "#lib/next-path.ts";
import { auth, authHeaders } from "#lib/server/auth.ts";

const PUBLIC_API = new Set([
  "/api/vault/prelogin",
  "/api/vault/recovery",
  "/api/vault/recover",
  "/api/cli/login",
  "/api/cli/login/poll",
]);

const LOST = "/(app)/[...path]";

function secure(response: Response, https: boolean) {
  const h = response.headers;
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  h.set("X-Frame-Options", "DENY");
  if (https) h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return response;
}

export const handle: Handle = async ({ event, resolve }) => {
  const session = await auth.api.getSession({ headers: authHeaders(event) });
  event.locals.user = session?.user ?? null;
  event.locals.session = session?.session ?? null;
  const https = event.url.protocol === "https:";
  const route = event.route.id ?? "";
  const lost = route === LOST;
  if (lost && event.url.pathname.startsWith("/api/")) return secure(json({ error: "Not found" }, { status: 404 }), https);
  if (!event.locals.user) {
    if (lost) redirect(303, "/login");
    if (route.startsWith("/(app)")) redirect(303, loginPath({ pathname: event.url.pathname, search: event.request.method === "GET" ? event.url.search : "" }));
    if (route.startsWith("/api") && !PUBLIC_API.has(route))
      return secure(json({ error: "Not signed in" }, { status: 401 }), https);
  }
  let response = await resolve(event);
  if (lost && response.status === 200 && !event.isDataRequest) response = new Response(response.body, { status: 404, headers: response.headers });
  try {
    return secure(response, https);
  } catch {
    return secure(new Response(response.body, response), https);
  }
};
