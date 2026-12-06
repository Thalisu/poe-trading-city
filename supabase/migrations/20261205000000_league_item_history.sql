create table leagues (
  realm text not null,
  name text not null,
  standing text not null check (standing in ('current', 'ended')),
  core_primary text null,
  core_secondary text null,
  day_zero date null,
  check (
    (core_primary is null and core_secondary is null and day_zero is null)
    or (core_primary is not null and core_secondary is not null and day_zero is not null)
  ),
  primary key (realm, name)
);

create table items (
  realm text,
  league text,
  item_id text,
  details_id text not null,
  type text not null,
  name text not null,
  primary key (realm, league, item_id),
  foreign key (realm, league) references leagues
);

create table item_history (
  realm text,
  league text,
  item_id text,
  pair text,
  day date,
  rate double precision not null,
  volume double precision not null,
  primary key (realm, league, item_id, pair, day),
  foreign key (realm, league, item_id) references items
);

do $$
begin
  if not exists (select from pg_roles where rolname = 'sync_writer') then
    create role sync_writer nologin;
  end if;
end
$$;

grant usage on schema public to sync_writer;
grant select, insert, update on leagues, items, item_history to sync_writer;

alter table leagues enable row level security;
alter table items enable row level security;
alter table item_history enable row level security;

create policy sync_writer_select on leagues for select to sync_writer using (true);
create policy sync_writer_insert on leagues for insert to sync_writer with check (true);
create policy sync_writer_update on leagues for update to sync_writer using (true) with check (true);

create policy sync_writer_select on items for select to sync_writer using (true);
create policy sync_writer_insert on items for insert to sync_writer with check (true);
create policy sync_writer_update on items for update to sync_writer using (true) with check (true);

create policy sync_writer_select on item_history for select to sync_writer using (true);
create policy sync_writer_insert on item_history for insert to sync_writer with check (true);
create policy sync_writer_update on item_history for update to sync_writer using (true) with check (true);
