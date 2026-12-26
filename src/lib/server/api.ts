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

export function api(fn: Handler) {
  return async (event: RequestEvent) => {
    try {
      const out = await fn(event);
      return out instanceof Response ? out : json(out ?? { ok: true });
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
