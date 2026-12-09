begin;

alter table public.proto_projects add column if not exists trashed_at timestamptz;

create index if not exists proto_projects_trash_idx
  on public.proto_projects(trashed_at desc, id) where trashed_at is not null;

create or replace function public.proto_can_read_project(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.proto_projects p
    where p.id = p_project and p.trashed_at is null
      and (p.owner_id = auth.uid() or public.proto_is_workspace_member(p.workspace_id))
  );
$$;

create or replace function public.proto_can_edit_project(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.proto_projects p
    where p.id = p_project and p.trashed_at is null
      and (p.owner_id = auth.uid() or public.proto_can_edit_workspace(p.workspace_id))
  );
$$;

drop policy proto_read_projects on public.proto_projects;
create policy proto_read_projects on public.proto_projects
  for select to authenticated using (
    public.proto_can_read_project(id)
    or (trashed_at is not null and (owner_id = auth.uid() or public.proto_can_edit_workspace(workspace_id)))
  );

-- Draft state remains private in Trash. The published preview works again after Restore.
create or replace function public.proto_read_preview(p_token uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select s.snapshot from public.proto_shared_previews s
    join public.proto_projects p on p.id = s.project_id
    where s.token = p_token and p.trashed_at is null;
$$;

create or replace function public.proto_put_state(p_project uuid, p_collection text, p_version uuid, p_data jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare next_version uuid;
begin
  -- Serialize writes with the project lifecycle before checking whether it is active.
  perform 1 from public.proto_projects
    where id = p_project and trashed_at is null
      and (owner_id = auth.uid() or public.proto_can_edit_workspace(workspace_id))
    for update;
  if not found then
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

create function public.proto_manage_project(p_project uuid, p_operation text, p_title text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  project public.proto_projects;
  new_project public.proto_projects;
  caller uuid := auth.uid();
  target_workspace uuid;
begin
  if caller is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_operation is null or p_operation not in ('rename', 'duplicate', 'trash', 'restore', 'delete')
    or (p_operation = 'rename' and p_title is null)
    or (p_title is not null and length(trim(p_title)) not between 1 and 100) then
    raise exception 'Invalid project action' using errcode = '22023';
  end if;

  select * into project from public.proto_projects where id = p_project for update;
  if project.id is null then
    raise exception 'Project not found' using errcode = 'P0002';
  end if;

  if p_operation = 'duplicate' then
    if not public.proto_can_read_project(p_project) then
      raise exception 'Project not found' using errcode = '42501';
    end if;
    if public.proto_can_edit_workspace(project.workspace_id) then
      target_workspace := project.workspace_id;
    end if;
    -- A read-only member gets a private copy instead of writing to a workspace
    -- they cannot edit or publishing content into a different team.
    insert into public.proto_projects(title, entry_file, owner_id, workspace_id) values (
      coalesce(trim(p_title), left(project.title, 95) || ' copy'),
      project.entry_file, caller, target_workspace
    ) returning * into new_project;
    insert into public.proto_project_state(project_id, collection, data)
      select new_project.id, collection, data
      from public.proto_project_state
      where project_id = p_project and collection in ('revisions', 'board', 'flow', 'annotations');
    return to_jsonb(new_project);
  end if;

  if project.owner_id <> caller and not public.proto_can_edit_workspace(project.workspace_id) then
    raise exception 'Project not found' using errcode = '42501';
  end if;

  if p_operation = 'delete' then
    if project.owner_id <> caller and not exists (
      select 1 from public.proto_workspace_members
      where workspace_id = project.workspace_id and user_id = caller and role = 'owner'
    ) then
      raise exception 'Project not found' using errcode = '42501';
    end if;
    if project.trashed_at is null then
      raise exception 'Move the project to Trash first' using errcode = '55000';
    end if;
    delete from public.proto_projects where id = p_project;
    return jsonb_build_object('id', p_project, 'deleted', true);
  elsif p_operation = 'trash' then
    update public.proto_projects set trashed_at = coalesce(trashed_at, now())
      where id = p_project returning * into project;
  elsif p_operation = 'restore' then
    update public.proto_projects set trashed_at = null
      where id = p_project returning * into project;
  else
    if project.trashed_at is not null then
      raise exception 'Restore the project first' using errcode = '55000';
    end if;
    update public.proto_projects set title = trim(p_title), updated_at = now()
      where id = p_project returning * into project;
  end if;
  return to_jsonb(project);
end;
$$;

revoke all on function public.proto_manage_project(uuid, text, text) from public, anon, authenticated;
grant execute on function public.proto_manage_project(uuid, text, text) to authenticated;

commit;
