import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { sveltekitCookies } from "better-auth/svelte-kit";
import { bearer } from "better-auth/plugins/bearer";
import { getRequestEvent } from "$app/server";
import { BETTER_AUTH_SECRET, BETTER_AUTH_URL, TRUSTED_ORIGINS } from "$app/env/private";
import { db } from "#lib/database/db-server.ts";
import { identicon } from "#lib/avatar.ts";
import * as schema from "#lib/database/schema/index.ts";

const CLIENT_IP = "x-okane-client-ip";

export function authHeaders(event: { request: Request; getClientAddress: () => string }): Headers {
  const h = new Headers(event.request.headers);
  h.delete(CLIENT_IP);
  try {
    h.set(CLIENT_IP, event.getClientAddress());
  } catch {}
  return h;
}

export const avatar = (u: { email: string; image?: string | null }) => u.image ?? identicon(u.email);

export const auth = betterAuth({
  secret: BETTER_AUTH_SECRET,
  baseURL: BETTER_AUTH_URL,
  trustedOrigins: TRUSTED_ORIGINS,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    requireEmailVerification: false,
  },
  advanced: {
    ipAddress: {
      ipAddressHeaders: [CLIENT_IP],
    },
  },
  user: {
    additionalFields: {
      baseCurrency: {
        type: "string",
        required: false,
        defaultValue: "UAH",
        input: false,
      },
    },
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: true,
    },
    deleteUser: {
      enabled: true,
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => ({
          data: { ...user, image: avatar(user) },
        }),
      },
    },
  },
  plugins: [sveltekitCookies(getRequestEvent), bearer()],
});

export type SessionUser = typeof auth.$Infer.Session.user;
