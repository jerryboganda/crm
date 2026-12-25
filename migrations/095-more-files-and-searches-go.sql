-- The attendance of a day and the message costs of a month can be taken away as well.
alter table exports drop constraint exports_kind_check,
  add constraint exports_kind_check check (kind in ('sales','customers','staff','business','overview','campaigns',
    'stalled','losses','records','deals','targets','attendance','costs'));

-- A search can hold the name or number of a customer. It is needed until the file is made, and not after that.
create function drop_export_search() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$ begin
  new.filters:=new.filters-array['q','fields'];
  return new;
end $$;
create trigger drop_export_search before update of state on exports
  for each row when (new.state<>'waiting') execute function drop_export_search();
