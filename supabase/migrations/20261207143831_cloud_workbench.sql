begin;

create table public.proto_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 100),
  entry_file text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index proto_projects_owner_idx on public.proto_projects(owner_id, updated_at desc);

create table public.proto_project_state (
  project_id uuid not null references public.proto_projects(id) on delete cascade,
  collection text not null check (collection in ('revisions', 'annotations', 'board', 'flow', 'agent')),
  version uuid not null default gen_random_uuid(),
  data jsonb not null check (octet_length(data::text) <= 3200000),
  primary key (project_id, collection)
);

create table public.proto_shared_previews (
  project_id uuid primary key references public.proto_projects(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  revision_id integer not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);

create table public.proto_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket timestamptz not null,
  count integer not null check (count between 1 and 12),
  primary key (user_id, bucket)
);

alter table public.proto_projects enable row level security;
alter table public.proto_project_state enable row level security;
alter table public.proto_shared_previews enable row level security;
alter table public.proto_ai_usage enable row level security;

revoke all on public.proto_projects, public.proto_project_state, public.proto_shared_previews, public.proto_ai_usage
  from public, anon, authenticated;
grant select on public.proto_projects, public.proto_project_state to authenticated;
create policy proto_read_projects on public.proto_projects for select to authenticated using (owner_id = (select auth.uid()));
create policy proto_read_state on public.proto_project_state for select to authenticated using (
  exists (select 1 from public.proto_projects where id = project_id and owner_id = (select auth.uid()))
);

create function public.proto_create_project(p_title text, p_entry text, p_files jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare project public.proto_projects;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_files) is distinct from 'object' or not (p_files ? p_entry)
     or octet_length(p_files::text) > 500000 then
    raise exception 'Invalid starter files' using errcode = '22023';
  end if;
  insert into public.proto_projects(title, entry_file, owner_id)
    values (trim(p_title), p_entry, auth.uid()) returning * into project;
  insert into public.proto_project_state(project_id, collection, data)
    values (project.id, 'revisions', jsonb_build_array(jsonb_build_object(
      'id', 1, 'label', project.title, 'files', p_files,
      'createdAt', floor(extract(epoch from project.created_at) * 1000)
    )));
  return jsonb_build_object('id', project.id, 'title', project.title, 'entry_file', project.entry_file, 'updated_at', project.updated_at);
end;
$$;

-- The version predicate and update are one statement. A stale tab can never
-- replace a newer snapshot, including two writers creating the first row.
create function public.proto_put_state(p_project uuid, p_collection text, p_version uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare next_version uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.proto_projects where id = p_project and owner_id = auth.uid()
  ) then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  if p_data is null
    or p_collection not in ('revisions', 'annotations', 'board', 'flow', 'agent')
    or (p_collection = 'revisions' and jsonb_typeof(p_data) <> 'array')
    or (p_collection <> 'revisions' and jsonb_typeof(p_data) <> 'object') then
    raise exception 'Invalid project data' using errcode = '22023';
  end if;
  if p_version is null then
    insert into public.proto_project_state(project_id, collection, data)
      values (p_project, p_collection, p_data)
      on conflict (project_id, collection) do nothing returning version into next_version;
  else
    update public.proto_project_state
      set data = p_data, version = gen_random_uuid()
      where project_id = p_project and collection = p_collection and version = p_version
      returning version into next_version;
  end if;
  if next_version is not null and p_collection = 'revisions' then
    update public.proto_projects set updated_at = now() where id = p_project;
  end if;
  return next_version;
end;
$$;

create function public.proto_publish_preview(p_project uuid, p_revision integer, p_entry text, p_html text, p_react boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  project_title text;
  files jsonb;
  share_token uuid;
begin
  select title into project_title from public.proto_projects where id = p_project and owner_id = auth.uid();
  if project_title is null then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  select item->'files' into files
    from jsonb_array_elements((
      select data from public.proto_project_state where project_id = p_project and collection = 'revisions'
    )) as item where item->>'id' = p_revision::text;
  if files is null or jsonb_typeof(files->p_entry) is distinct from 'string' then
    raise exception 'Version or screen not found' using errcode = '22023';
  end if;
  if p_html is null or octet_length(p_html) > 1700000 or p_react is null then
    raise exception 'Invalid published preview' using errcode = '22023';
  end if;
  insert into public.proto_shared_previews(project_id, revision_id, snapshot)
    values (p_project, p_revision, jsonb_build_object('title', project_title, 'html', p_html, 'react', p_react))
    on conflict (project_id) do update set
      token = case when public.proto_shared_previews.snapshot = excluded.snapshot
        and public.proto_shared_previews.revision_id = excluded.revision_id
        then public.proto_shared_previews.token else gen_random_uuid() end,
      revision_id = excluded.revision_id, snapshot = excluded.snapshot, created_at = now()
    returning token into share_token;
  return share_token;
end;
$$;

create function public.proto_preview_link(p_project uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('token', token, 'revision_id', revision_id)
    from public.proto_shared_previews
    where project_id = p_project and exists (
      select 1 from public.proto_projects where id = p_project and owner_id = auth.uid()
    );
$$;

create function public.proto_revoke_preview(p_project uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.proto_shared_previews
    where project_id = p_project and exists (
      select 1 from public.proto_projects where id = p_project and owner_id = auth.uid()
    );
$$;

create function public.proto_read_preview(p_token uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select snapshot from public.proto_shared_previews where token = p_token;
$$;

create function public.proto_claim_ai_run(p_project uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare claimed integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.proto_projects where id = p_project and owner_id = auth.uid()
  ) then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  insert into public.proto_ai_usage as usage(user_id, bucket, count)
    values (auth.uid(), date_trunc('hour', now()), 1)
    on conflict (user_id, bucket) do update set count = usage.count + 1 where usage.count < 12
    returning count into claimed;
  return claimed is not null;
end;
$$;

revoke all on function
  public.proto_create_project(text, text, jsonb), public.proto_put_state(uuid, text, uuid, jsonb),
  public.proto_publish_preview(uuid, integer, text, text, boolean), public.proto_revoke_preview(uuid), public.proto_preview_link(uuid),
  public.proto_read_preview(uuid), public.proto_claim_ai_run(uuid)
  from public, anon, authenticated;
grant execute on function
  public.proto_create_project(text, text, jsonb), public.proto_put_state(uuid, text, uuid, jsonb),
  public.proto_publish_preview(uuid, integer, text, text, boolean), public.proto_revoke_preview(uuid), public.proto_preview_link(uuid),
  public.proto_claim_ai_run(uuid) to authenticated;
grant execute on function public.proto_read_preview(uuid) to anon, authenticated;

commit;
