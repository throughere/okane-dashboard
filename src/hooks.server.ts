import { json, redirect } from "@sveltejs/kit";
import type { Handle } from "@sveltejs/kit/hooks";
import { auth, authHeaders } from "#lib/server/auth.ts";

const PUBLIC_API = new Set([
  "/api/vault/prelogin",
  "/api/vault/recovery",
  "/api/vault/recover",
  "/api/cli/login",
  "/api/cli/login/poll",
]);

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
  if (!event.locals.user) {
    if (route.startsWith("/(app)")) redirect(303, "/login");
    if (route.startsWith("/api") && !PUBLIC_API.has(route))
      return secure(json({ error: "Not signed in" }, { status: 401 }), https);
  }
  const response = await resolve(event);
  try {
    return secure(response, https);
  } catch {
    return secure(new Response(response.body, response), https);
  }
};
