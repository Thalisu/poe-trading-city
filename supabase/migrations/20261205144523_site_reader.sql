do $$
begin
  if not exists (select from pg_roles where rolname = 'site_reader') then
    create role site_reader nologin;
  end if;
end
$$;

grant usage on schema public to site_reader;
grant select on leagues, items, item_history, realm_listings, type_cursors to site_reader;

create policy site_reader_select on leagues for select to site_reader using (true);
create policy site_reader_select on items for select to site_reader using (true);
create policy site_reader_select on item_history for select to site_reader using (true);
create policy site_reader_select on realm_listings for select to site_reader using (true);
create policy site_reader_select on type_cursors for select to site_reader using (true);

grant site_reader to postgres with set true;
