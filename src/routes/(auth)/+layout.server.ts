import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, route }) => {
  if (locals.user && route.id !== "/(auth)/recover") redirect(303, "/");
  return {};
};
