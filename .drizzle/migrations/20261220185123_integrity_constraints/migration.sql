ALTER TABLE "placement" ADD CONSTRAINT "placement_uq" UNIQUE("dashboard_id","widget_id");--> statement-breakpoint
ALTER TABLE "fx_rate" DROP CONSTRAINT "fx_rate_uq";--> statement-breakpoint
ALTER TABLE "fx_rate" ADD CONSTRAINT "fx_rate_uq" UNIQUE("base","quote","day");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_manual_uq" ON "connection" ("user_id") WHERE provider = 'manual';