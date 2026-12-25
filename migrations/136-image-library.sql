-- Pictures a business approved for its customers. Two or more products make one a comparison.
create table media_assets (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  asset_id uuid not null,
  version integer not null check (version > 0),
  -- The stored picture. New words for the same picture keep it.
  file_id uuid not null,
  media_type text not null check (media_type in ('image/jpeg','image/png')),
  byte_count integer not null check (byte_count between 1 and 5242880),
  caption text not null check (char_length(caption) between 1 and 300),
  language text not null check (language in ('en','ar','both')),
  source text check (char_length(source) between 1 and 200),
  valid_from timestamptz not null,
  valid_until timestamptz,
  approved_by text not null,
  approved_at timestamptz not null,
  retired_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,asset_id,version),
  foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id)
);
create unique index media_assets_current on media_assets(workspace_id,asset_id) where retired_at is null;

create table media_asset_products (
  workspace_id uuid not null,
  image_id uuid not null,
  product_id uuid not null,
  primary key (workspace_id,image_id,product_id),
  foreign key (workspace_id,image_id) references media_assets(workspace_id,id),
  foreign key (workspace_id,product_id) references products(workspace_id,id)
);

do $$ declare relation text; begin
  foreach relation in array array['media_assets','media_asset_products'] loop
    execute format('alter table %I enable row level security',relation);
    execute format('alter table %I force row level security',relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',relation);
    execute format('grant select,insert on %I to crm_runtime',relation);
  end loop;
end $$;
grant update (retired_at) on media_assets to crm_runtime;

-- A copy that goes into a chat remembers which approved picture it was.
alter table attachments
  add column image_id uuid,
  add foreign key (workspace_id,image_id) references media_assets(workspace_id,id);

select let_eraser_in();
