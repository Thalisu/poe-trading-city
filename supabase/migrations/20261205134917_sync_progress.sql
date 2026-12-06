alter table leagues drop constraint leagues_check;
alter table leagues add constraint leagues_core_pair_day_zero
  check (
    (core_primary is null) = (core_secondary is null)
    and (day_zero is null or core_primary is not null)
  );

create table realm_listings (
  realm text primary key check (realm in ('poe1', 'poe2')),
  index_etag text null
);

alter table items add column listed boolean not null default true;
alter table items add column details_etag text null;
alter table items add column history_synced_at timestamptz null;

alter table leagues add column pass_started_at timestamptz null;
alter table leagues add column pass_completed_at timestamptz null;
alter table leagues add column data_changed_at timestamptz null;
alter table leagues add constraint leagues_pass_completed_after_started
  check (pass_completed_at is null or pass_started_at is not null);

create table type_cursors (
  realm text,
  league text,
  type text,
  overview_etag text null,
  state text not null default 'unread' check (state in ('unread', 'items', 'complete')),
  after_item_id text null,
  check (after_item_id is null or state = 'items'),
  primary key (realm, league, type),
  foreign key (realm, league) references leagues
);

grant select, insert, update on realm_listings, type_cursors to sync_writer;

alter table realm_listings enable row level security;
alter table type_cursors enable row level security;

create policy sync_writer_select on realm_listings for select to sync_writer using (true);
create policy sync_writer_insert on realm_listings for insert to sync_writer with check (true);
create policy sync_writer_update on realm_listings for update to sync_writer using (true) with check (true);

create policy sync_writer_select on type_cursors for select to sync_writer using (true);
create policy sync_writer_insert on type_cursors for insert to sync_writer with check (true);
create policy sync_writer_update on type_cursors for update to sync_writer using (true) with check (true);
