create table "doc_usage" (
  "user_id" text primary key references "user"("id") on delete cascade,
  "docs" bigint not null default 0,
  "bytes" bigint not null default 0
);--> statement-breakpoint
create function doc_bytes(d jsonb, b bytea, s bytea) returns bigint language sql immutable as $$
  select coalesce(octet_length(d::text), 0) + coalesce(octet_length(b), 0) + coalesce(octet_length(s), 0)
$$;--> statement-breakpoint
create function doc_usage_track() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    update doc_usage u set docs = u.docs - x.n, bytes = u.bytes - x.b
    from (select user_id, count(*) as n, sum(doc_bytes(data, bin, sealed)) as b from old_rows group by user_id) x
    where u.user_id = x.user_id;
  elsif tg_op = 'INSERT' then
    insert into doc_usage (user_id, docs, bytes)
    select user_id, count(*), sum(doc_bytes(data, bin, sealed)) from new_rows group by user_id
    on conflict (user_id) do update set docs = doc_usage.docs + excluded.docs, bytes = doc_usage.bytes + excluded.bytes;
  else
    insert into doc_usage (user_id, docs, bytes)
    select user_id, sum(n), sum(b) from (
      select user_id, 1 as n, doc_bytes(data, bin, sealed) as b from new_rows
      union all
      select user_id, -1, -doc_bytes(data, bin, sealed) from old_rows
    ) x group by user_id
    on conflict (user_id) do update set docs = doc_usage.docs + excluded.docs, bytes = doc_usage.bytes + excluded.bytes;
  end if;
  return null;
end $$;--> statement-breakpoint
create trigger doc_usage_insert after insert on doc referencing new table as new_rows
  for each statement execute function doc_usage_track();--> statement-breakpoint
create trigger doc_usage_update after update on doc referencing old table as old_rows new table as new_rows
  for each statement execute function doc_usage_track();--> statement-breakpoint
create trigger doc_usage_delete after delete on doc referencing old table as old_rows
  for each statement execute function doc_usage_track();--> statement-breakpoint
insert into doc_usage (user_id, docs, bytes)
select user_id, count(*), sum(doc_bytes(data, bin, sealed)) from doc group by user_id;
