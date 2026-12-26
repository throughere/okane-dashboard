import { POSTGRES_DATABASE_URL } from "$app/env/private";
import { createDb } from "./db.ts";

export const db = createDb(POSTGRES_DATABASE_URL);
