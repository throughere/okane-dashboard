import type { HandleClientError } from "@sveltejs/kit/hooks";
import { offline } from "#lib/client/api.ts";

export const handleError: HandleClientError = ({ kind, error }) => {
  if (kind !== "unknown") return;
  if (offline(error) || !navigator.onLine) return { message: "No internet" };
  console.error(error);
};
