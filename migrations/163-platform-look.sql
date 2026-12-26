-- The name, colour, logo and support address of the service itself. There is one service, so there is one row.
-- What is null shows the neutral look the app was built with.
create table platform_look (
  one boolean primary key default true check (one),
  name_en text check (length(name_en) between 1 and 60),
  name_ar text check (length(name_ar) between 1 and 60),
  accent text check (accent ~ '^#[0-9a-f]{6}$'),
  support text check (length(support) between 3 and 254),
  logo_id uuid,
  logo_type text check (logo_type in ('image/png','image/jpeg','image/webp')),
  logo_bytes integer check (logo_bytes between 1 and 524288),
  -- A square made from the logo, for the home screen of a phone.
  icon_id uuid,
  icon_bytes integer check (icon_bytes between 1 and 524288),
  changed_at timestamptz not null default now(),
  changed_by text not null,
  check ((logo_id is null)=(logo_type is null) and (logo_id is null)=(logo_bytes is null)),
  check ((icon_id is null)=(icon_bytes is null) and (icon_id is null or logo_id is not null)),
  check ((name_en is null)=(name_ar is null))
);
grant select,insert,update on platform_look to crm_operator_reader;

-- The sign-in page shows all of this to anyone. Who changed it stays inside.
create function platform_look_now() returns table (name_en text,name_ar text,accent text,support text,
    logo_id uuid,logo_type text,logo_bytes integer,icon_id uuid,icon_bytes integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select name_en,name_ar,accent,support,logo_id,logo_type,logo_bytes,icon_id,icon_bytes from public.platform_look
  $$;
create function save_platform_look(in_english text,in_arabic text,colour text,address text) returns timestamptz
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    insert into public.platform_look (name_en,name_ar,accent,support,changed_by)
      select in_english,in_arabic,colour,address,current_setting('crm.actor',true) where public.acting_operator()
      on conflict (one) do update set name_en=excluded.name_en,name_ar=excluded.name_ar,accent=excluded.accent,
        support=excluded.support,changed_at=now(),changed_by=excluded.changed_by
      returning changed_at
  $$;
-- A new logo, or none, ends the square that was made from the one before.
create function save_platform_logo(picture uuid,kind text,size integer) returns timestamptz
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    insert into public.platform_look (logo_id,logo_type,logo_bytes,changed_by)
      select picture,kind,size,current_setting('crm.actor',true) where public.acting_operator()
      on conflict (one) do update set logo_id=excluded.logo_id,logo_type=excluded.logo_type,logo_bytes=excluded.logo_bytes,
        icon_id=null,icon_bytes=null,changed_at=now(),changed_by=excluded.changed_by
      returning changed_at
  $$;
create function save_platform_icon(picture uuid,size integer,made_from uuid) returns timestamptz
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.platform_look set icon_id=picture,icon_bytes=size,changed_at=now(),
        changed_by=current_setting('crm.actor',true)
      where logo_id=made_from and public.acting_operator() returning changed_at
  $$;
do $$ declare signature text; begin
  foreach signature in array array['platform_look_now()','save_platform_look(text,text,text,text)',
      'save_platform_logo(uuid,text,integer)','save_platform_icon(uuid,integer,uuid)'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;

select let_eraser_in();
