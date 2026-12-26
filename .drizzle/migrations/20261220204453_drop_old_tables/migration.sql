create temp table copy_go on commit drop as select not exists (select 1 from doc) as go;--> statement-breakpoint
create or replace function pg_temp.iso(t timestamptz) returns text language sql immutable as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;--> statement-breakpoint
insert into doc (id, user_id, kind, parent_id, ext, data, created_at, updated_at)
select c.id, c.user_id, 'connection', null, null,
  jsonb_build_object('provider', c.provider, 'label', c.label, 'lastSyncedAt', pg_temp.iso(c.last_synced_at),
    'token', null, 'secret', c.secret),
  c.created_at, c.created_at
from connection c where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, parent_id, ext, data, created_at, updated_at)
select a.id, a.user_id, 'account', a.connection_id, a.external_id,
  jsonb_build_object('title', a.title, 'type', a.cash_account_type, 'currency', a.currency, 'externalId', a.external_id,
    'syncedUntil', pg_temp.iso(a.synced_until), 'backfilledTo', pg_temp.iso(a.backfilled_to)),
  a.created_at, a.created_at
from money_account a where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, parent_id, ext, data, created_at, updated_at)
select t.id, t.user_id, 'transaction', t.account_id, t.external_id,
  jsonb_build_object('externalId', t.external_id, 'date', pg_temp.iso(t.date), 'amount', t.amount, 'currency', t.currency,
    'originalAmount', t.original_amount, 'originalCurrency', t.original_currency, 'description', t.description,
    'mcc', t.mcc, 'category', t.category, 'status', t.status, 'commission', t.commission_amount,
    'edit', nullif(jsonb_strip_nulls(jsonb_build_object(
      'date', pg_temp.iso(o.date), 'amount', o.amount, 'description', o.description, 'category', o.category,
      'status', o.status, 'note', o.note, 'excluded', o.excluded)), '{}'::jsonb)),
  t.created_at, coalesce(o.updated_at, t.created_at)
from transaction t left join transaction_override o on o.transaction_id = t.id where (select go from copy_go);--> statement-breakpoint
insert into doc (user_id, kind, parent_id, data, created_at, updated_at)
select t.user_id, 'raw', r.transaction_id, jsonb_build_object('payload', r.payload, 'fetchedAt', pg_temp.iso(r.fetched_at)),
  r.fetched_at, r.fetched_at
from transaction_raw r join transaction t on t.id = r.transaction_id where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, data, created_at, updated_at)
select g.id, g.user_id, 'group', jsonb_build_object('name', g.name, 'kind', g.kind, 'sort', g.sort), g.created_at, g.created_at
from category_group g where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, data, created_at, updated_at)
select c.id, c.user_id, 'category',
  jsonb_build_object('name', c.name, 'groupId', c.group_id, 'color', c.color, 'icon', c.icon, 'sort', c.sort),
  c.created_at, c.created_at
from category c where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, data, created_at, updated_at)
select r.id, r.user_id, 'rule',
  jsonb_build_object('name', r.name, 'priority', r.priority, 'enabled', r.enabled, 'conditions', r.conditions, 'match', r.match,
    'setCategory', r.set_category, 'setDescription', r.set_description, 'setExcluded', r.set_excluded,
    'createdAt', pg_temp.iso(r.created_at)),
  r.created_at, r.created_at
from rule r where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, data, created_at, updated_at)
select d.id, d.user_id, 'dashboard',
  jsonb_build_object('name', d.name, 'range', d.range, 'currency', d.currency, 'sort', d.sort, 'isDefault', d.is_default),
  d.created_at, d.created_at
from dashboard d where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, data, created_at, updated_at)
select w.id, w.user_id, 'widget', jsonb_build_object('name', w.name, 'config', w.config, 'updatedAt', pg_temp.iso(w.updated_at)),
  w.created_at, w.updated_at
from widget w where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, parent_id, ref_id, ext, data, created_at, updated_at)
select p.id, p.user_id, 'placement', p.dashboard_id, p.widget_id, p.widget_id::text, jsonb_build_object('sort', p.sort, 'w', p.w),
  p.created_at, p.created_at
from placement p where (select go from copy_go);--> statement-breakpoint
insert into doc (id, user_id, kind, data, created_at, updated_at)
select a.id, a.user_id, 'asset',
  jsonb_build_object('name', a.name, 'boughtOn', a.bought_on, 'price', a.price, 'currency', a.currency,
    'currentPrice', a.current_price, 'usedPrice', a.used_price, 'note', a.note, 'photoUrl', a.photo_url,
    'photoType', a.photo_type, 'photoAt', pg_temp.iso(a.photo_at), 'soldOn', a.sold_on, 'soldPrice', a.sold_price,
    'purchases', coalesce((select jsonb_agg(ap.transaction_id order by ap.transaction_id) from asset_purchase ap where ap.asset_id = a.id), '[]'::jsonb)),
  a.created_at, a.created_at
from asset a where (select go from copy_go);--> statement-breakpoint
insert into doc (user_id, kind, parent_id, bin, created_at, updated_at)
select a.user_id, 'photo', a.id, a.photo, coalesce(a.photo_at, a.created_at), coalesce(a.photo_at, a.created_at)
from asset a where a.photo is not null and (select go from copy_go);--> statement-breakpoint
ALTER TABLE "asset_purchase" DROP CONSTRAINT "asset_purchase_asset_id_asset_id_fkey";--> statement-breakpoint
ALTER TABLE "asset_purchase" DROP CONSTRAINT "asset_purchase_transaction_id_transaction_id_fkey";--> statement-breakpoint
ALTER TABLE "category" DROP CONSTRAINT "category_group_id_category_group_id_fkey";--> statement-breakpoint
ALTER TABLE "money_account" DROP CONSTRAINT "money_account_connection_id_connection_id_fkey";--> statement-breakpoint
ALTER TABLE "placement" DROP CONSTRAINT "placement_dashboard_id_dashboard_id_fkey";--> statement-breakpoint
ALTER TABLE "placement" DROP CONSTRAINT "placement_widget_id_widget_id_fkey";--> statement-breakpoint
ALTER TABLE "transaction" DROP CONSTRAINT "transaction_account_id_money_account_id_fkey";--> statement-breakpoint
ALTER TABLE "transaction_computed" DROP CONSTRAINT "transaction_computed_transaction_id_transaction_id_fkey";--> statement-breakpoint
ALTER TABLE "transaction_computed" DROP CONSTRAINT "transaction_computed_rule_id_rule_id_fkey";--> statement-breakpoint
ALTER TABLE "transaction_override" DROP CONSTRAINT "transaction_override_transaction_id_transaction_id_fkey";--> statement-breakpoint
ALTER TABLE "transaction_raw" DROP CONSTRAINT "transaction_raw_transaction_id_transaction_id_fkey";--> statement-breakpoint
DROP TABLE "asset";--> statement-breakpoint
DROP TABLE "asset_purchase";--> statement-breakpoint
DROP TABLE "category";--> statement-breakpoint
DROP TABLE "category_group";--> statement-breakpoint
DROP TABLE "connection";--> statement-breakpoint
DROP TABLE "dashboard";--> statement-breakpoint
DROP TABLE "money_account";--> statement-breakpoint
DROP TABLE "placement";--> statement-breakpoint
DROP TABLE "rule";--> statement-breakpoint
DROP TABLE "transaction";--> statement-breakpoint
DROP TABLE "transaction_computed";--> statement-breakpoint
DROP TABLE "transaction_override";--> statement-breakpoint
DROP TABLE "transaction_raw";--> statement-breakpoint
DROP TABLE "widget";