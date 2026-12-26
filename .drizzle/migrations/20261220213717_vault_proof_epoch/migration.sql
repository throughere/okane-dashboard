ALTER TABLE "vault" ADD COLUMN "vault_proof_hash" text;--> statement-breakpoint
ALTER TABLE "vault" ADD COLUMN "epoch" integer DEFAULT 0 NOT NULL;