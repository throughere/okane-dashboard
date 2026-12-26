import { defineEnvVars } from "@sveltejs/kit/env";

const required = (name: string) => (value: string | undefined) => {
  if (!value?.trim()) throw new Error(`${name} must be set`);
  return value;
};

const secret = (name: string) => (value: string | undefined) => {
  if (!value || value.length < 32) throw new Error(`${name} must be at least 32 characters`);
  return value;
};

const origins = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

export const variables = defineEnvVars({
  POSTGRES_DATABASE_URL: { schema: required("POSTGRES_DATABASE_URL") },
  BETTER_AUTH_SECRET: { schema: secret("BETTER_AUTH_SECRET") },
  BETTER_AUTH_URL: { schema: required("BETTER_AUTH_URL") },
  TRUSTED_ORIGINS: { schema: origins },
});
