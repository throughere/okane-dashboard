CREATE TABLE "doc" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"parent_id" uuid,
	"ref_id" uuid,
	"ext" text,
	"v" integer DEFAULT 1 NOT NULL,
	"rev" integer DEFAULT 1 NOT NULL,
	"data" jsonb,
	"bin" bytea,
	"sealed" bytea,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doc_body" CHECK (("sealed" is not null and "data" is null and "bin" is null) or ("sealed" is null and ("data" is not null or "bin" is not null)))
);
--> statement-breakpoint
CREATE TABLE "vault" (
	"user_id" text PRIMARY KEY,
	"mode" text DEFAULT 'standard' NOT NULL,
	"salt" text NOT NULL,
	"kdf" jsonb NOT NULL,
	"upgraded" integer DEFAULT 0 NOT NULL,
	"wrapped_password" text,
	"wrapped_recovery" text,
	"recovery_proof_hash" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "doc_user_kind_idx" ON "doc" ("user_id","kind");--> statement-breakpoint
CREATE INDEX "doc_parent_idx" ON "doc" ("parent_id");--> statement-breakpoint
CREATE INDEX "doc_ref_idx" ON "doc" ("ref_id");--> statement-breakpoint
CREATE UNIQUE INDEX "doc_ext_uq" ON "doc" ("user_id","kind",coalesce("parent_id", '00000000-0000-0000-0000-000000000000'::uuid),"ext") WHERE "ext" is not null;--> statement-breakpoint
ALTER TABLE "doc" ADD CONSTRAINT "doc_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "doc" ADD CONSTRAINT "doc_parent_id_doc_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "doc"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "doc" ADD CONSTRAINT "doc_ref_id_doc_id_fkey" FOREIGN KEY ("ref_id") REFERENCES "doc"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "vault" ADD CONSTRAINT "vault_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;