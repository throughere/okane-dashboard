import { drizzle } from "drizzle-orm/node-postgres";
import { defineRelations } from "drizzle-orm";
import * as schema from "./schema/index.ts";
import { TIME_ZONE } from "../time.ts";

const relations = defineRelations(schema);

export function createDb(url: string) {
  return drizzle({
    connection: { connectionString: url, options: `-c timezone=${TIME_ZONE}` },
    relations,
  });
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Conn = Db | Tx;
