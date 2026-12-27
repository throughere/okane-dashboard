import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { customType } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { user } from "./auth";

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  fromDriver: (v) => new Uint8Array(v),
  toDriver: (v) => Buffer.from(v),
});

export const DOC_KINDS = [
  "connection", "account", "transaction", "raw", "group", "category",
  "rule", "dashboard", "widget", "placement", "asset", "photo", "regular", "settings",
] as const;

export type DocKind = (typeof DOC_KINDS)[number];

export const doc = pgTable(
  "doc",
  {
    id: uuid().primaryKey().defaultRandom(),
    user_id: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text().$type<DocKind>().notNull(),
    parent_id: uuid().references((): AnyPgColumn => doc.id, { onDelete: "cascade" }),
    ref_id: uuid().references((): AnyPgColumn => doc.id, { onDelete: "cascade" }),
    ext: text(),
    v: integer().notNull().default(1),
    rev: integer().notNull().default(1),
    data: jsonb(),
    bin: bytea(),
    sealed: bytea(),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("doc_user_kind_idx").on(t.user_id, t.kind),
    index("doc_parent_idx").on(t.parent_id),
    index("doc_ref_idx").on(t.ref_id),
    uniqueIndex("doc_ext_uq")
      .on(t.user_id, t.kind, sql`coalesce(${t.parent_id}, '00000000-0000-0000-0000-000000000000'::uuid)`, t.ext)
      .where(sql`${t.ext} is not null`),
    check(
      "doc_body",
      sql`(${t.sealed} is not null and ${t.data} is null and ${t.bin} is null) or (${t.sealed} is null and (${t.data} is not null or ${t.bin} is not null))`,
    ),
  ],
);

export const vault = pgTable("vault", {
  user_id: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  mode: text().$type<"standard" | "encrypting" | "encrypted" | "decrypting">().notNull().default("standard"),
  salt: text().notNull(),
  kdf: jsonb().$type<{ m: number; t: number; p: number }>().notNull(),
  wrapped_password: text(),
  wrapped_recovery: text(),
  recovery_proof_hash: text(),
  vault_proof_hash: text(),
  epoch: integer().notNull().default(0),
  updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
