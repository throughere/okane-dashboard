import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
  const remembered = cookies.get("sidebar_state");
  return {
    sidebarOpen: remembered === undefined ? null : remembered === "true",
    user: locals.user!,
  };
};
