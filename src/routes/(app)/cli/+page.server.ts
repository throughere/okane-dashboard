import { pendingLogin } from "#lib/server/cli/login.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ url }) => {
  const code = url.searchParams.get("code");
  return { code, request: code ? pendingLogin(code) : null };
};
