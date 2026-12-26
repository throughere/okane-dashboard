import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/node-postgres";

export const auth = betterAuth({
  database: drizzleAdapter(drizzle(process.env.POSTGRES_DATABASE_URL!), {
    provider: "pg",
  }),
  emailAndPassword: { enabled: true },
  user: {
    additionalFields: {
      baseCurrency: { type: "string", required: false, defaultValue: "UAH", input: false },
    },
  },
});
