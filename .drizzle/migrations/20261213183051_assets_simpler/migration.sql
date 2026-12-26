CREATE TABLE "asset_purchase" (
	"asset_id" uuid,
	"transaction_id" uuid,
	CONSTRAINT "asset_purchase_pkey" PRIMARY KEY("asset_id","transaction_id")
);
--> statement-breakpoint
ALTER TABLE "asset" DROP CONSTRAINT "asset_transaction_id_transaction_id_fkey";--> statement-breakpoint
DROP TABLE "asset_value";--> statement-breakpoint
ALTER TABLE "asset" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "asset" DROP COLUMN "transaction_id";--> statement-breakpoint
ALTER TABLE "asset_purchase" ADD CONSTRAINT "asset_purchase_asset_id_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "asset_purchase" ADD CONSTRAINT "asset_purchase_transaction_id_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transaction"("id") ON DELETE CASCADE;