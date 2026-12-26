import { redirect } from "@sveltejs/kit";
import { nextPath } from "#lib/next-path.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, route, url }) => {
  if (locals.user && route.id !== "/(auth)/recover") redirect(303, nextPath(url.searchParams.get("to")));
  return {};
};
