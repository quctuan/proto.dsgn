begin;

-- Keep legacy tokens in their original table. Publishing or revoking one Page
-- can only touch that Page's link, even if a sibling shares its revision number.
create table public.proto_shared_page_previews (
  project_id uuid not null references public.proto_projects(id) on delete cascade,
  page_id uuid not null,
  revision_id bigint not null,
  entry_file text not null,
  token uuid not null unique default gen_random_uuid(),
  snapshot jsonb not null,
  primary key (project_id, page_id)
);

create table public.proto_page_ai_runs (
  project_id uuid primary key references public.proto_projects(id) on delete cascade,
  user_id uuid not null,
  turn_id uuid not null,
  lease_id uuid not null default gen_random_uuid(),
  expires_at timestamptz not null
);

alter table public.proto_shared_page_previews enable row level security;
alter table public.proto_page_ai_runs enable row level security;
revoke all on public.proto_shared_page_previews, public.proto_page_ai_runs from public, anon, authenticated;

create function public.proto_publish_page_preview(p_project uuid, p_page uuid, p_revision bigint, p_entry text, p_html text, p_react boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare project_title text;
declare page jsonb;
declare page_snapshot jsonb;
declare share_token uuid;
begin
  select title into project_title from public.proto_projects
    where id = p_project and trashed_at is null
      and (owner_id = auth.uid() or public.proto_can_edit_workspace(workspace_id))
    for update;
  if not found then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  select item into page from public.proto_project_state state,
    jsonb_array_elements(state.data->'pages') item
    where state.project_id = p_project and state.collection = 'page-index' and item->>'pageId' = p_page::text;
  if page is null then raise exception 'Page not found' using errcode = 'PWB01'; end if;
  if page->>'archivedAt' is not null then raise exception 'Page archived' using errcode = 'PWB04'; end if;
  select item->'snapshot' into page_snapshot from public.proto_project_state state,
    jsonb_array_elements(state.data->'revisions') item
    where state.project_id = p_project and state.collection = 'page:' || p_page
      and item->'id' = to_jsonb(p_revision);
  if page_snapshot is null or not coalesce(public.proto_page_entry(p_entry), false)
    or jsonb_typeof(page_snapshot->'files'->p_entry) is distinct from 'string'
    or (page_snapshot->>'entryFile' <> p_entry and not exists (
      select 1 from jsonb_array_elements(page_snapshot->'screens') screen where screen->>'file' = p_entry
    )) then
    raise exception 'Version or screen not found' using errcode = 'PWB01';
  end if;
  if p_html is null or octet_length(p_html) not between 1 and 1700000
    or p_react is distinct from (p_entry ~* '\.[jt]sx$')
    or (not p_react and p_html is distinct from (page_snapshot->'files'->>p_entry)) then
    raise exception 'Invalid published preview' using errcode = '22023';
  end if;
  insert into public.proto_shared_page_previews as existing (project_id, page_id, revision_id, entry_file, snapshot)
    values (p_project, p_page, p_revision, p_entry, jsonb_build_object('title', project_title, 'html', p_html, 'react', p_react))
    on conflict (project_id, page_id) do update set
      token = case when existing.revision_id = excluded.revision_id and existing.entry_file = excluded.entry_file
        and existing.snapshot = excluded.snapshot then existing.token else gen_random_uuid() end,
      revision_id = excluded.revision_id, entry_file = excluded.entry_file, snapshot = excluded.snapshot
    returning token into share_token;
  return share_token;
end;
$$;

create function public.proto_page_preview_link(p_project uuid, p_page uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('token', token, 'revision_id', revision_id)
    from public.proto_shared_page_previews
    where project_id = p_project and page_id = p_page and public.proto_can_read_project(p_project);
$$;

create function public.proto_revoke_page_preview(p_project uuid, p_page uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.proto_can_edit_project(p_project) then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  delete from public.proto_shared_page_previews where project_id = p_project and page_id = p_page;
end;
$$;

create or replace function public.proto_read_preview(p_token uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select snapshot from public.proto_shared_previews s
    join public.proto_projects p on p.id = s.project_id
    where s.token = p_token and p.trashed_at is null
  union all
  select snapshot from public.proto_shared_page_previews s
    join public.proto_projects p on p.id = s.project_id
    where s.token = p_token and p.trashed_at is null
  limit 1;
$$;

-- This lease spans Cloud workers. A different holder cannot release an expired
-- lease's replacement. The Page commit still checks the Send-time Page version.
create function public.proto_claim_page_ai_run(p_project uuid, p_page uuid, p_base bigint, p_turn uuid, p_mode text, p_cloud boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare page jsonb;
declare content jsonb;
declare lease uuid;
begin
  if p_turn is null or p_mode is null or p_mode not in ('Build', 'Ask', 'Plan') or p_cloud is null then
    raise exception 'Invalid turn' using errcode = 'PWB08';
  end if;
  -- Cloud provider usage retains its existing editor permission and quota.
  -- A local provider only needs read access for Ask and Plan.
  perform 1 from public.proto_projects where id = p_project and trashed_at is null
    and case when p_cloud or p_mode = 'Build' then public.proto_can_edit_project(p_project)
      else public.proto_can_read_project(p_project) end for update;
  if not found then raise exception 'Project not found' using errcode = '42501'; end if;
  select item into page from public.proto_project_state state, jsonb_array_elements(state.data->'pages') item
    where state.project_id = p_project and state.collection = 'page-index' and item->>'pageId' = p_page::text;
  select data into content from public.proto_project_state
    where project_id = p_project and collection = 'page:' || p_page;
  if page is null or content is null then raise exception 'Page not found' using errcode = 'PWB01'; end if;
  if page->>'archivedAt' is not null then raise exception 'Page archived' using errcode = 'PWB04'; end if;
  if content->>'headRevisionId' is distinct from p_base::text then
    raise exception 'Page revision changed' using errcode = 'PWB03';
  end if;
  delete from public.proto_page_ai_runs where project_id = p_project and expires_at <= now();
  if exists (select 1 from public.proto_page_ai_runs where project_id = p_project) then
    raise exception 'Project already has an active turn' using errcode = 'PWB11';
  end if;
  if p_cloud and not public.proto_claim_ai_run(p_project) then return null; end if;
  insert into public.proto_page_ai_runs (project_id, user_id, turn_id, expires_at)
    values (p_project, auth.uid(), p_turn, now() + interval '5 minutes') returning lease_id into lease;
  return lease;
end;
$$;

create function public.proto_release_page_ai_run(p_project uuid, p_lease uuid)
returns void language sql security definer set search_path = ''
as $$
  delete from public.proto_page_ai_runs where project_id = p_project and user_id = auth.uid() and lease_id = p_lease;
$$;

revoke all on function public.proto_publish_page_preview(uuid, uuid, bigint, text, text, boolean),
  public.proto_page_preview_link(uuid, uuid), public.proto_revoke_page_preview(uuid, uuid),
  public.proto_claim_page_ai_run(uuid, uuid, bigint, uuid, text, boolean), public.proto_release_page_ai_run(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.proto_publish_page_preview(uuid, uuid, bigint, text, text, boolean),
  public.proto_page_preview_link(uuid, uuid), public.proto_revoke_page_preview(uuid, uuid),
  public.proto_claim_page_ai_run(uuid, uuid, bigint, uuid, text, boolean), public.proto_release_page_ai_run(uuid, uuid)
  to authenticated;

commit;
