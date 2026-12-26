import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { json, type RequestEvent } from "@sveltejs/kit";
import { UserError } from "#lib/server/form.ts";

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: Record<string, unknown>,
  ) {
    super(String(body.error ?? status));
  }
}

export const bad = (error: string) => new ApiError(400, { error });

type Handler = (event: RequestEvent) => Promise<Response | unknown>;

const zip = promisify(gzip);

async function reply(event: RequestEvent, out: unknown, cached: boolean): Promise<Response> {
  const body = JSON.stringify(out);
  const headers: Record<string, string> = { "content-type": "application/json", "cache-control": cached ? "private, no-cache" : "no-store", vary: "accept-encoding" };
  if (cached) {
    headers.etag = `W/"${createHash("sha1").update(body).digest("base64url")}"`;
    if (event.request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
  }
  if (body.length < 2048 || !/\bgzip\b/.test(event.request.headers.get("accept-encoding") ?? "")) return new Response(body, { headers });
  return new Response(await zip(body), { headers: { ...headers, "content-encoding": "gzip" } });
}

export function api(fn: Handler, { cached = false } = {}) {
  return async (event: RequestEvent) => {
    try {
      const out = await fn(event);
      return out instanceof Response ? out : await reply(event, out ?? { ok: true }, cached);
    } catch (e) {
      if (e instanceof ApiError) return json(e.body, { status: e.status });
      if (e instanceof UserError) return json({ error: e.message }, { status: 400 });
      console.error(e);
      return json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
  };
}

export async function input(event: RequestEvent): Promise<Record<string, unknown>> {
  const type = event.request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw new ApiError(415, { error: "Expected JSON" });
  let body: unknown;
  try {
    body = await event.request.json();
  } catch {
    throw bad("Invalid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("Expected an object");
  return body as Record<string, unknown>;
}

export function userId(event: RequestEvent): string {
  const id = event.locals.user?.id;
  if (!id) throw new ApiError(401, { error: "Not signed in" });
  return id;
}

export function pgCode(e: unknown): { code?: string; constraint?: string } {
  let cur = e as { code?: string; constraint?: string; cause?: unknown } | undefined;
  for (let i = 0; cur && i < 5; i++) {
    if (typeof cur.code === "string") return cur;
    cur = cur.cause as typeof cur;
  }
  return {};
}
