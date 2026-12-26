import { cliScript } from "#lib/server/cli/index.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ url }) =>
  new Response(cliScript(url.origin), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "content-disposition": 'attachment; filename="okane.mjs"',
      "cache-control": "no-store",
    },
  });
