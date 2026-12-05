create table realm_listings (
  realm text primary key check (realm in ('poe1', 'poe2')),
  index_etag text null
);

alter table items add column listed boolean not null default true;
alter table items add column details_etag text null;

create table type_cursors (
  realm text,
  league text,
  type text,
  overview_etag text null,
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
