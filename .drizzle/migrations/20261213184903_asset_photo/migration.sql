ALTER TABLE "asset" ADD COLUMN "photo" bytea;--> statement-breakpoint
ALTER TABLE "asset" ADD COLUMN "photo_type" text;--> statement-breakpoint
ALTER TABLE "asset" ADD COLUMN "photo_url" text;--> statement-breakpoint
ALTER TABLE "asset" ADD COLUMN "photo_at" timestamp with time zone;