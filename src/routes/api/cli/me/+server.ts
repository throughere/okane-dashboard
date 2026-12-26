import { api, userId } from "#lib/server/api.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = api(async (event) => ({ id: userId(event), email: event.locals.user!.email }));
