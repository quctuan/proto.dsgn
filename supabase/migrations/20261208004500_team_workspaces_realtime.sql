begin;

-- ── 1. Team Workspaces, Members & Invite Links ───────────────────────────────

create table if not exists public.proto_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.proto_workspace_members (
  workspace_id uuid not null references public.proto_workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  role text not null check (role in ('owner', 'editor', 'viewer')),
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists proto_workspace_members_user_idx
  on public.proto_workspace_members(user_id, workspace_id);

create table if not exists public.proto_workspace_invites (
  token uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.proto_workspaces(id) on delete cascade,
  role text not null default 'editor' check (role in ('editor', 'viewer')),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '14 days'),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists proto_workspace_invites_ws_idx
  on public.proto_workspace_invites(workspace_id, created_at desc);

-- ── 2. Link Projects to Workspaces & Backfill Existing Projects ──────────────

alter table public.proto_projects
  add column if not exists workspace_id uuid references public.proto_workspaces(id) on delete cascade;

create index if not exists proto_projects_workspace_idx
  on public.proto_projects(workspace_id, updated_at desc);

do $$
declare
  rec record;
  ws_id uuid;
begin
  for rec in
    select distinct p.owner_id, coalesce(u.email, '') as email
    from public.proto_projects p
    left join auth.users u on u.id = p.owner_id
    where p.workspace_id is null
  loop
    select m.workspace_id into ws_id
    from public.proto_workspace_members m
    where m.user_id = rec.owner_id and m.role = 'owner'
    order by m.joined_at asc
    limit 1;

    if ws_id is null then
      insert into public.proto_workspaces(name, created_by)
        values ('Personal Workspace', rec.owner_id)
        returning id into ws_id;
      insert into public.proto_workspace_members(workspace_id, user_id, email, role)
        values (ws_id, rec.owner_id, rec.email, 'owner')
        on conflict (workspace_id, user_id) do nothing;
    end if;

    update public.proto_projects
      set workspace_id = ws_id
      where owner_id = rec.owner_id and workspace_id is null;
  end loop;
end $$;

-- ── 3. Membership & Access Helpers (Security Definer, Non-Recursive) ─────────

create or replace function public.proto_is_workspace_member(p_workspace uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.proto_workspace_members
    where workspace_id = p_workspace and user_id = auth.uid()
  );
$$;

create or replace function public.proto_can_edit_workspace(p_workspace uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.proto_workspace_members
    where workspace_id = p_workspace
      and user_id = auth.uid()
      and role in ('owner', 'editor')
  );
$$;

create or replace function public.proto_can_read_project(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.proto_projects p
    where p.id = p_project and (
      p.owner_id = auth.uid()
      or (p.workspace_id is not null and exists (
        select 1 from public.proto_workspace_members m
        where m.workspace_id = p.workspace_id and m.user_id = auth.uid()
      ))
    )
  );
$$;

create or replace function public.proto_can_edit_project(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.proto_projects p
    where p.id = p_project and (
      p.owner_id = auth.uid()
      or (p.workspace_id is not null and exists (
        select 1 from public.proto_workspace_members m
        where m.workspace_id = p.workspace_id
          and m.user_id = auth.uid()
          and m.role in ('owner', 'editor')
      ))
    )
  );
$$;

-- ── 4. Row-Level Security Policies ───────────────────────────────────────────

alter table public.proto_workspaces enable row level security;
alter table public.proto_workspace_members enable row level security;
alter table public.proto_workspace_invites enable row level security;

revoke all on public.proto_workspaces, public.proto_workspace_members, public.proto_workspace_invites
  from public, anon, authenticated;
grant select on public.proto_workspaces, public.proto_workspace_members to authenticated;

drop policy if exists proto_read_workspaces on public.proto_workspaces;
create policy proto_read_workspaces on public.proto_workspaces
  for select to authenticated
  using (public.proto_is_workspace_member(id));

drop policy if exists proto_read_workspace_members on public.proto_workspace_members;
create policy proto_read_workspace_members on public.proto_workspace_members
  for select to authenticated
  using (public.proto_is_workspace_member(workspace_id));

drop policy if exists proto_read_projects on public.proto_projects;
create policy proto_read_projects on public.proto_projects
  for select to authenticated
  using (public.proto_can_read_project(id));

drop policy if exists proto_read_state on public.proto_project_state;
create policy proto_read_state on public.proto_project_state
  for select to authenticated
  using (public.proto_can_read_project(project_id));

-- ── 5. Workspace & Invite RPCs ───────────────────────────────────────────────

create or replace function public.proto_create_workspace(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  ws public.proto_workspaces;
  caller_email text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 80 then
    raise exception 'Enter a workspace name under 80 characters.' using errcode = '22023';
  end if;
  caller_email := coalesce(auth.jwt()->>'email', '');
  insert into public.proto_workspaces(name, created_by)
    values (trim(p_name), auth.uid())
    returning * into ws;
  insert into public.proto_workspace_members(workspace_id, user_id, email, role)
    values (ws.id, auth.uid(), caller_email, 'owner');
  return jsonb_build_object('id', ws.id, 'name', ws.name, 'role', 'owner', 'created_at', ws.created_at);
end;
$$;

create or replace function public.proto_create_invite(p_workspace uuid, p_role text default 'editor')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.proto_workspace_invites;
begin
  if auth.uid() is null or not public.proto_can_edit_workspace(p_workspace) then
    raise exception 'Workspace not found' using errcode = '42501';
  end if;
  if p_role not in ('editor', 'viewer') then
    raise exception 'Invalid invite role' using errcode = '22023';
  end if;
  select * into inv
    from public.proto_workspace_invites
    where workspace_id = p_workspace
      and role = p_role
      and revoked_at is null
      and expires_at > now()
    order by created_at desc
    limit 1;
  if inv.token is null then
    insert into public.proto_workspace_invites(workspace_id, role, created_by)
      values (p_workspace, p_role, auth.uid())
      returning * into inv;
  end if;
  return jsonb_build_object(
    'token', inv.token,
    'workspace_id', inv.workspace_id,
    'role', inv.role,
    'expires_at', inv.expires_at
  );
end;
$$;

create or replace function public.proto_revoke_invite(p_workspace uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.proto_can_edit_workspace(p_workspace) then
    raise exception 'Workspace not found' using errcode = '42501';
  end if;
  update public.proto_workspace_invites
    set revoked_at = now()
    where workspace_id = p_workspace and revoked_at is null;
end;
$$;

create or replace function public.proto_accept_invite(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.proto_workspace_invites;
  ws public.proto_workspaces;
  caller_email text;
  final_role text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  select * into inv
    from public.proto_workspace_invites
    where token = p_token and revoked_at is null and expires_at > now();
  if inv.token is null then
    raise exception 'Invite link is invalid or expired.' using errcode = '22023';
  end if;
  select * into ws from public.proto_workspaces where id = inv.workspace_id;
  if ws.id is null then
    raise exception 'Workspace not found.' using errcode = '22023';
  end if;
  caller_email := coalesce(auth.jwt()->>'email', '');
  insert into public.proto_workspace_members(workspace_id, user_id, email, role)
    values (ws.id, auth.uid(), caller_email, inv.role)
    on conflict (workspace_id, user_id) do update
      set email = case when excluded.email <> '' then excluded.email else public.proto_workspace_members.email end
    returning role into final_role;
  return jsonb_build_object('workspace_id', ws.id, 'name', ws.name, 'role', final_role);
end;
$$;

-- ── 6. Upgrade Existing Project RPCs for Team Workspace Access ───────────────

drop function if exists public.proto_create_project(text, text, jsonb);

create or replace function public.proto_create_project(
  p_title text,
  p_entry text,
  p_files jsonb,
  p_workspace uuid default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  project public.proto_projects;
  target_ws uuid := p_workspace;
  caller_email text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_files) is distinct from 'object' or not (p_files ? p_entry)
     or octet_length(p_files::text) > 500000 then
    raise exception 'Invalid starter files' using errcode = '22023';
  end if;

  if target_ws is not null then
    if not public.proto_can_edit_workspace(target_ws) then
      raise exception 'Workspace not found' using errcode = '42501';
    end if;
  else
    select m.workspace_id into target_ws
      from public.proto_workspace_members m
      where m.user_id = auth.uid() and m.role in ('owner', 'editor')
      order by m.joined_at asc
      limit 1;
    if target_ws is null then
      caller_email := coalesce(auth.jwt()->>'email', '');
      insert into public.proto_workspaces(name, created_by)
        values ('Team Workspace', auth.uid())
        returning id into target_ws;
      insert into public.proto_workspace_members(workspace_id, user_id, email, role)
        values (target_ws, auth.uid(), caller_email, 'owner');
    end if;
  end if;

  insert into public.proto_projects(title, entry_file, owner_id, workspace_id)
    values (trim(p_title), p_entry, auth.uid(), target_ws)
    returning * into project;

  insert into public.proto_project_state(project_id, collection, data)
    values (project.id, 'revisions', jsonb_build_array(jsonb_build_object(
      'id', 1, 'label', project.title, 'files', p_files,
      'createdAt', floor(extract(epoch from project.created_at) * 1000)
    )));

  return jsonb_build_object(
    'id', project.id,
    'title', project.title,
    'entry_file', project.entry_file,
    'workspace_id', project.workspace_id,
    'updated_at', project.updated_at
  );
end;
$$;

create or replace function public.proto_put_state(p_project uuid, p_collection text, p_version uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare next_version uuid;
begin
  if auth.uid() is null or not public.proto_can_edit_project(p_project) then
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

create or replace function public.proto_publish_preview(p_project uuid, p_revision integer, p_entry text, p_html text, p_react boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  project_title text;
  files jsonb;
  share_token uuid;
begin
  if auth.uid() is null or not public.proto_can_edit_project(p_project) then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  select title into project_title from public.proto_projects where id = p_project;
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

create or replace function public.proto_preview_link(p_project uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('token', token, 'revision_id', revision_id)
    from public.proto_shared_previews
    where project_id = p_project and public.proto_can_read_project(p_project);
$$;

create or replace function public.proto_revoke_preview(p_project uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.proto_shared_previews
    where project_id = p_project and public.proto_can_edit_project(p_project);
$$;

create or replace function public.proto_claim_ai_run(p_project uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare claimed integer;
begin
  if auth.uid() is null or not public.proto_can_edit_project(p_project) then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  insert into public.proto_ai_usage as usage(user_id, bucket, count)
    values (auth.uid(), date_trunc('hour', now()), 1)
    on conflict (user_id, bucket) do update set count = usage.count + 1 where usage.count < 12
    returning count into claimed;
  return claimed is not null;
end;
$$;

-- ── 7. Grants ────────────────────────────────────────────────────────────────

revoke all on function
  public.proto_is_workspace_member(uuid),
  public.proto_can_edit_workspace(uuid),
  public.proto_can_read_project(uuid),
  public.proto_can_edit_project(uuid),
  public.proto_create_workspace(text),
  public.proto_create_invite(uuid, text),
  public.proto_revoke_invite(uuid),
  public.proto_accept_invite(uuid),
  public.proto_create_project(text, text, jsonb, uuid)
  from public, anon, authenticated;

grant execute on function
  public.proto_is_workspace_member(uuid),
  public.proto_can_edit_workspace(uuid),
  public.proto_can_read_project(uuid),
  public.proto_can_edit_project(uuid),
  public.proto_create_workspace(text),
  public.proto_create_invite(uuid, text),
  public.proto_revoke_invite(uuid),
  public.proto_accept_invite(uuid),
  public.proto_create_project(text, text, jsonb, uuid)
  to authenticated;

-- ── 8. Supabase Realtime Publication ─────────────────────────────────────────

alter table public.proto_project_state replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.proto_project_state;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.proto_projects;
exception when duplicate_object then null;
end $$;

commit;
