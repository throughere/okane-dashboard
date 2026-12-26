import { skillZip } from "#lib/server/cli/index.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ url }) =>
  new Response(skillZip(url.origin), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="okane-skill.zip"',
      "cache-control": "no-store",
    },
  });
