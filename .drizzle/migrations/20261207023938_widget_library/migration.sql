CREATE TABLE "placement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"dashboard_id" uuid NOT NULL,
	"widget_id" uuid NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"w" integer DEFAULT 6 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "widget" DROP CONSTRAINT "widget_dashboard_id_dashboard_id_fkey";--> statement-breakpoint
DROP INDEX "widget_dashboard_idx";--> statement-breakpoint
ALTER TABLE "rule" ADD COLUMN "match" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
-- every existing widget keeps its spot: one placement per old row, in reading order
INSERT INTO "placement" ("user_id", "dashboard_id", "widget_id", "sort", "w", "created_at")
SELECT "user_id", "dashboard_id", "id",
       row_number() OVER (PARTITION BY "dashboard_id" ORDER BY "y", "x") - 1,
       "w", "created_at"
FROM "widget";--> statement-breakpoint
ALTER TABLE "widget" DROP COLUMN "dashboard_id";--> statement-breakpoint
ALTER TABLE "widget" DROP COLUMN "x";--> statement-breakpoint
ALTER TABLE "widget" DROP COLUMN "y";--> statement-breakpoint
ALTER TABLE "widget" DROP COLUMN "w";--> statement-breakpoint
ALTER TABLE "widget" DROP COLUMN "h";--> statement-breakpoint
CREATE INDEX "placement_dashboard_idx" ON "placement" ("dashboard_id","sort");--> statement-breakpoint
CREATE INDEX "widget_user_idx" ON "widget" ("user_id");--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_dashboard_id_dashboard_id_fkey" FOREIGN KEY ("dashboard_id") REFERENCES "dashboard"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_widget_id_widget_id_fkey" FOREIGN KEY ("widget_id") REFERENCES "widget"("id") ON DELETE CASCADE;