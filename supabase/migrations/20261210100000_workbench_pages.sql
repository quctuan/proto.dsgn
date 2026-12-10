begin;

-- Use the existing project-state Realtime publication and RLS. Metadata
-- changes touch the index only. A content commit updates one Page row.
alter table public.proto_project_state
  drop constraint proto_project_state_collection_check,
  drop constraint proto_project_state_data_check,
  add constraint proto_project_state_collection_check check (
    collection in ('revisions', 'annotations', 'board', 'flow', 'agent', 'page-index')
    or collection ~ '^page:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  ),
  add constraint proto_project_state_data_check check (
    octet_length(data::text) <= case when collection like 'page:%' then 8000000 else 3200000 end
  );

create table public.proto_page_requests (
  project_id uuid not null references public.proto_projects(id) on delete cascade,
  request_id uuid not null,
  command_hash bytea not null,
  receipt jsonb not null,
  primary key (project_id, request_id)
);

alter table public.proto_page_requests enable row level security;
revoke all on public.proto_page_requests from public, anon, authenticated;

create function public.proto_page_uuid(value jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_typeof(value) = 'string'
    and (value #>> '{}') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false)
$$;

create function public.proto_page_revision_id(value jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(value) = 'number'
    then (value #>> '{}')::numeric between 1 and 9007199254740991
      and trunc((value #>> '{}')::numeric) = (value #>> '{}')::numeric
    else false end
$$;

create function public.proto_page_name(value jsonb)
returns text language plpgsql immutable set search_path = ''
as $$
declare name text;
begin
  if jsonb_typeof(value) is distinct from 'string' then
    raise exception 'Invalid name' using errcode = 'PWB08';
  end if;
  -- The same whitespace as String.trim(), including legacy pasted names.
  name := btrim(value #>> '{}', U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  if char_length(name) not between 1 and 100 or name ~ '[[:cntrl:]]' then
    raise exception 'Invalid name' using errcode = 'PWB08';
  end if;
  return name;
end
$$;

create function public.proto_page_entry(value text)
returns boolean language sql immutable set search_path = ''
as $$
  select value ~* '\.(html?|[jt]sx)$'
$$;

create function public.proto_page_validate_files(files jsonb)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  if jsonb_typeof(files) is distinct from 'object' then
    raise exception 'Invalid Page files' using errcode = 'PWB08';
  end if;
  if exists (
    select 1 from jsonb_each(files) f
    where jsonb_typeof(f.value) <> 'string' or char_length(f.key) > 160
      or f.key ~ '[\\:%<>"|?*[:cntrl:]]'
      or exists (
        select 1 from unnest(string_to_array(f.key, '/')) part
        where part = '' or left(part, 1) = '.' or right(part, 1) in (' ', '.')
          or part ~* '^(aux|con|nul|prn|com[1-9]|lpt[1-9])(\.|$)'
      )
      or f.key = ''
  ) or exists (
    select 1 from jsonb_object_keys(files) file
    group by lower(file) having count(*) > 1
  ) or exists (
    select 1 from jsonb_object_keys(files) file
    cross join lateral generate_series(1, char_length(file)) component(position)
    where substr(file, component.position, 1) = '/'
      and exists (select 1 from jsonb_object_keys(files) parent
        where lower(parent) = lower(left(file, component.position - 1)))
  ) then
    raise exception 'Invalid Page file paths' using errcode = 'PWB08';
  end if;
end
$$;

create function public.proto_page_validate_snapshot(snapshot jsonb)
returns void language plpgsql immutable set search_path = ''
as $$
declare files jsonb := snapshot->'files';
declare entry text := snapshot->>'entryFile';
begin
  perform public.proto_page_validate_files(files);
  if jsonb_typeof(snapshot->'entryFile') is distinct from 'string' or not public.proto_page_entry(entry)
    or not (files ? entry) or jsonb_typeof(snapshot->'screens') is distinct from 'array'
    or coalesce(jsonb_typeof(snapshot->'board'), '') not in ('object', 'null')
    or coalesce(jsonb_typeof(snapshot->'flow'), '') not in ('object', 'null') then
    raise exception 'Invalid Page snapshot' using errcode = 'PWB08';
  end if;
  if exists (
    select 1 from jsonb_array_elements(snapshot->'screens') screen
    where jsonb_typeof(screen->'id') is distinct from 'string'
      or char_length(screen->>'id') not between 1 and 160 or screen->>'id' ~ '[[:cntrl:]]'
      or jsonb_typeof(screen->'file') is distinct from 'string'
      or not public.proto_page_entry(screen->>'file') or not (files ? (screen->>'file'))
      or (screen ? 'route' and (
        jsonb_typeof(screen->'route') is distinct from 'string' or left(screen->>'route', 1) <> '/'
        or left(screen->>'route', 2) = '//' or screen->>'route' ~ '[\\[:cntrl:]]'
        or char_length(screen->>'route') > 500
      ))
  ) or exists (
    select 1 from jsonb_array_elements(snapshot->'screens') screen
    group by screen->>'id' having count(*) > 1
  ) then
    raise exception 'Invalid Page screens' using errcode = 'PWB08';
  end if;
end
$$;

create function public.proto_page_legacy_history(revisions jsonb, entry_file text, board jsonb, flow jsonb)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare history jsonb := '[]';
declare item jsonb;
declare files jsonb;
declare screens jsonb;
declare entry text;
declare previous_id bigint := 0;
declare position integer := 0;
declare total integer;
begin
  if jsonb_typeof(revisions) is distinct from 'array' or
    (board is not null and jsonb_typeof(board) <> 'object') or
    (flow is not null and jsonb_typeof(flow) <> 'object') then
    raise exception 'Invalid legacy Page data' using errcode = 'PWB08';
  end if;
  if jsonb_array_length(revisions) = 0 and (board is not null or flow is not null) then
    revisions := '[{"id":1,"label":"Imported layout","files":{}}]';
  end if;
  total := jsonb_array_length(revisions);
  for item in select value from jsonb_array_elements(revisions) loop
    position := position + 1;
    if not public.proto_page_revision_id(item->'id') or jsonb_typeof(item->'label') is distinct from 'string'
      or (item ? 'createdAt' and jsonb_typeof(item->'createdAt') <> 'number')
      or (item ? 'bookmarked' and jsonb_typeof(item->'bookmarked') <> 'boolean') then
      raise exception 'Invalid legacy revision' using errcode = 'PWB08';
    end if;
    if (item->>'id')::numeric <= previous_id then
      raise exception 'Invalid legacy revision order' using errcode = 'PWB08';
    end if;
    previous_id := (item->>'id')::numeric::bigint;
    files := item->'files';
    perform public.proto_page_validate_files(files);
    select coalesce(jsonb_agg(jsonb_build_object('id', file, 'file', file) order by file collate "C"), '[]')
      into screens from jsonb_object_keys(files) file where public.proto_page_entry(file);
    entry := case when public.proto_page_entry(entry_file) and files ? entry_file then entry_file
      when files ? 'index.html' then 'index.html' else screens->0->>'file' end;
    history := history || jsonb_build_array((item - 'files') || jsonb_build_object('snapshot', jsonb_build_object(
      'files', files, 'entryFile', entry, 'screens', screens,
      'board', case when position = total then board end,
      'flow', case when position = total then flow end
    )));
  end loop;
  return history;
end
$$;

create function public.proto_read_workbench_pages(p_project uuid, p_page uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if not public.proto_can_read_project(p_project) then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  select data || jsonb_build_object('version', version) into result
    from public.proto_project_state
    where project_id = p_project and collection = case when p_page is null then 'page-index' else 'page:' || p_page end;
  if p_page is null then
    return jsonb_build_object('pageIndex', result);
  end if;
  if result is null then
    raise exception 'Page not found' using errcode = 'PWB01';
  end if;
  return result;
end
$$;

create function public.proto_change_workbench_pages(p_project uuid, p_command jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare project public.proto_projects;
declare operation text := p_command->>'operation';
declare target text := p_command->>'pageId';
declare request_hash bytea;
declare receipt public.proto_page_requests;
declare result jsonb;
declare page_index jsonb;
declare index_version uuid;
declare pages jsonb;
declare page jsonb;
declare page_content jsonb;
declare page_version uuid;
declare active_count integer;
declare new_name text;
declare desired_order jsonb;
declare next_id bigint;
declare snapshot jsonb;
declare revisions jsonb;
declare board jsonb;
declare flow jsonb;
declare legacy jsonb := p_command->'legacy';
begin
  -- Shares the lifecycle lock used by Trash and legacy writes. Receipt, head,
  -- history and membership changes are part of the same transaction.
  select * into project from public.proto_projects
    where id = p_project and trashed_at is null
      and (owner_id = auth.uid() or public.proto_can_edit_workspace(workspace_id))
    for update;
  if not found then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  if not public.proto_page_uuid(p_command->'requestId') or operation is null then
    raise exception 'Invalid Page command' using errcode = 'PWB08';
  end if;
  if octet_length(p_command::text) > 3400000 then
    raise exception 'Page command too large' using errcode = 'PWB09';
  end if;
  request_hash := sha256(convert_to(p_command::text, 'UTF8'));
  select * into receipt from public.proto_page_requests
    where project_id = p_project and request_id = (p_command->>'requestId')::uuid;
  if found then
    if receipt.command_hash <> request_hash then
      raise exception 'Page request ID already used' using errcode = 'PWB07';
    end if;
    return receipt.receipt;
  end if;

  select data, version into page_index, index_version from public.proto_project_state
    where project_id = p_project and collection = 'page-index';
  if operation = 'migrate' then
    if page_index is null then
      if legacy is not null and (jsonb_typeof(legacy) <> 'object'
        or (legacy ? 'board' and jsonb_typeof(legacy->'board') <> 'object')
        or (legacy ? 'flow' and jsonb_typeof(legacy->'flow') <> 'object')
        or (legacy ? 'revisions' and jsonb_typeof(legacy->'revisions') <> 'array')
        or (legacy ? 'entryFile' and (jsonb_typeof(legacy->'entryFile') <> 'string'
          or not public.proto_page_entry(legacy->>'entryFile')))) then
        raise exception 'Invalid legacy Page input' using errcode = 'PWB08';
      end if;
      select data into revisions from public.proto_project_state where project_id = p_project and collection = 'revisions';
      select data into board from public.proto_project_state where project_id = p_project and collection = 'board';
      select data into flow from public.proto_project_state where project_id = p_project and collection = 'flow';
      revisions := coalesce(revisions, legacy->'revisions', '[]');
      board := coalesce(board, legacy->'board');
      if jsonb_typeof(revisions) = 'array' and flow is null and revisions->-1->'files' ? 'user-flow.json' then
        begin
          flow := (revisions->-1->'files'->>'user-flow.json')::jsonb;
        exception when invalid_text_representation then
          raise exception 'Invalid legacy flow' using errcode = 'PWB08';
        end;
        if jsonb_typeof(flow) is distinct from 'object' then
          raise exception 'Invalid legacy flow' using errcode = 'PWB08';
        end if;
      end if;
      flow := coalesce(flow, legacy->'flow');
      revisions := public.proto_page_legacy_history(revisions, coalesce(
        case when public.proto_page_entry(project.entry_file) then project.entry_file end,
        legacy->>'entryFile'
      ), board, flow);
      page_index := jsonb_build_object(
        'defaultPageId', p_project, 'legacyPageId', p_project,
        'pages', jsonb_build_array(jsonb_build_object('pageId', p_project,
          'name', 'Default', 'position', 0, 'archivedAt', null))
      );
      insert into public.proto_project_state(project_id, collection, data)
        values (p_project, 'page:' || p_project,
          jsonb_build_object('pageId', p_project, 'headRevisionId', revisions->-1->'id', 'revisions', revisions));
      insert into public.proto_project_state(project_id, collection, data)
        values (p_project, 'page-index', page_index) returning version into index_version;
    end if;
    result := jsonb_build_object('indexVersion', index_version, 'pageId', page_index->'legacyPageId');
  elsif page_index is null then
    raise exception 'Page migration required' using errcode = 'PWB02';
  elsif operation in ('commit', 'restore-revision') then
    if not public.proto_page_uuid(p_command->'pageId') or not public.proto_page_uuid(p_command->'pageVersion')
      or not (p_command->'baseRevisionId' = 'null'::jsonb or public.proto_page_revision_id(p_command->'baseRevisionId'))
      or not (p_command ? 'baseRevisionId') then
      raise exception 'Invalid Page version' using errcode = 'PWB08';
    end if;
    select value into page from jsonb_array_elements(page_index->'pages') where value->>'pageId' = target;
    if page is null then
      raise exception 'Page not found' using errcode = 'PWB01';
    end if;
    if page->'archivedAt' <> 'null'::jsonb then
      raise exception 'Page is archived' using errcode = 'PWB04';
    end if;
    select data, version into strict page_content, page_version from public.proto_project_state
      where project_id = p_project and collection = 'page:' || target;
    if page_version::text <> p_command->>'pageVersion'
      or page_content->'headRevisionId' is distinct from p_command->'baseRevisionId' then
      raise exception 'Page version conflict' using errcode = 'PWB03';
    end if;
    new_name := public.proto_page_name(p_command->'label');
    if operation = 'commit' then
      snapshot := p_command->'snapshot';
      perform public.proto_page_validate_snapshot(snapshot);
    else
      if not public.proto_page_revision_id(p_command->'revisionId') then
        raise exception 'Invalid revision ID' using errcode = 'PWB08';
      end if;
      select value->'snapshot' into snapshot from jsonb_array_elements(page_content->'revisions')
        where value->'id' = p_command->'revisionId';
      if snapshot is null then
        raise exception 'Page revision not found' using errcode = 'PWB01';
      end if;
    end if;
    next_id := coalesce((page_content->>'headRevisionId')::numeric::bigint, 0) + 1;
    if next_id > 9007199254740991 then
      raise exception 'Page revision limit' using errcode = 'PWB09';
    end if;
    page_content := page_content || jsonb_build_object('headRevisionId', next_id, 'revisions',
      (page_content->'revisions') || jsonb_build_array(jsonb_build_object(
        'id', next_id, 'label', new_name, 'snapshot', snapshot,
        'createdAt', floor(extract(epoch from clock_timestamp()) * 1000)
      )));
    update public.proto_project_state set data = page_content, version = gen_random_uuid()
      where project_id = p_project and collection = 'page:' || target returning version into page_version;
    update public.proto_projects set updated_at = now() where id = p_project;
    result := jsonb_build_object('pageId', target, 'pageVersion', page_version, 'headRevisionId', next_id);
  else
    if operation not in ('create', 'rename', 'reorder', 'archive', 'restore')
      or not public.proto_page_uuid(p_command->'indexVersion') then
      raise exception 'Invalid Page action' using errcode = 'PWB08';
    end if;
    if index_version::text <> p_command->>'indexVersion' then
      raise exception 'Page index version conflict' using errcode = 'PWB03';
    end if;
    pages := page_index->'pages';
    select count(*) into active_count from jsonb_array_elements(pages) where value->'archivedAt' = 'null'::jsonb;
    if operation not in ('create', 'reorder') then
      if not public.proto_page_uuid(p_command->'pageId') then
        raise exception 'Invalid Page ID' using errcode = 'PWB08';
      end if;
      select value into page from jsonb_array_elements(pages) where value->>'pageId' = target;
      if page is null then
        raise exception 'Page not found' using errcode = 'PWB01';
      end if;
      if operation = 'restore' and page->'archivedAt' = 'null'::jsonb then
        raise exception 'Page already active' using errcode = 'PWB08';
      elsif operation <> 'restore' and page->'archivedAt' <> 'null'::jsonb then
        raise exception 'Page is archived' using errcode = 'PWB04';
      end if;
    end if;
    if operation in ('create', 'rename') or (operation = 'restore' and p_command ? 'name') then
      new_name := public.proto_page_name(p_command->'name');
    elsif operation = 'restore' then
      new_name := page->>'name';
    end if;
    if new_name is not null and exists (
      select 1 from jsonb_array_elements(pages) other where other->'archivedAt' = 'null'::jsonb
        and (operation <> 'rename' or other->>'pageId' <> target)
        and lower(other->>'name') = lower(new_name)
    ) then
      raise exception 'Duplicate Page name' using errcode = 'PWB05';
    end if;
    if operation = 'create' then
      target := gen_random_uuid()::text;
      pages := pages || jsonb_build_array(jsonb_build_object(
        'pageId', target, 'name', new_name, 'position', active_count, 'archivedAt', null
      ));
      insert into public.proto_project_state(project_id, collection, data) values (p_project, 'page:' || target,
        jsonb_build_object('pageId', target, 'headRevisionId', null, 'revisions', '[]'::jsonb));
    elsif operation = 'reorder' then
      target := null;
      desired_order := p_command->'pageIds';
      if jsonb_typeof(desired_order) is distinct from 'array' then
        raise exception 'Invalid Page order' using errcode = 'PWB08';
      end if;
      if jsonb_array_length(desired_order) <> active_count or exists (
        select 1 from jsonb_array_elements(pages) other where other->'archivedAt' = 'null'::jsonb
          and not (desired_order ? (other->>'pageId'))
      ) then
        raise exception 'Invalid Page order' using errcode = 'PWB08';
      end if;
      select jsonb_agg(case when ordering.position is null then item
        else item || jsonb_build_object('position', ordering.position - 1) end) into pages
        from jsonb_array_elements(pages) item
        left join jsonb_array_elements_text(desired_order) with ordinality ordering(id, position)
          on item->>'pageId' = ordering.id;
    elsif operation = 'archive' then
      if active_count = 1 then
        raise exception 'Last active Page' using errcode = 'PWB06';
      end if;
      if page_index->>'defaultPageId' = target then
        select page_index || jsonb_build_object('defaultPageId', other->'pageId') into page_index
          from jsonb_array_elements(pages) other
          where other->'archivedAt' = 'null'::jsonb and other->>'pageId' <> target
          order by (other->>'position')::integer < (page->>'position')::integer,
            abs((other->>'position')::integer - (page->>'position')::integer) limit 1;
      end if;
      select jsonb_agg(case when item->>'pageId' = target then item || jsonb_build_object(
        'archivedAt', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        when item->'archivedAt' = 'null'::jsonb and (item->>'position')::integer > (page->>'position')::integer
          then item || jsonb_build_object('position', (item->>'position')::integer - 1)
        else item end) into pages from jsonb_array_elements(pages) item;
    else
      select jsonb_agg(case when item->>'pageId' <> target then item
        when operation = 'restore' then item || jsonb_build_object('name', new_name, 'position', active_count, 'archivedAt', null)
        else item || jsonb_build_object('name', new_name) end) into pages from jsonb_array_elements(pages) item;
    end if;
    if operation in ('archive', 'restore') then
      update public.proto_project_state set version = gen_random_uuid()
        where project_id = p_project and collection = 'page:' || target;
    end if;
    select jsonb_agg(item order by item->'archivedAt' <> 'null'::jsonb, (item->>'position')::integer, item->>'pageId')
      into pages from jsonb_array_elements(pages) item;
    update public.proto_project_state set data = page_index || jsonb_build_object('pages', pages), version = gen_random_uuid()
      where project_id = p_project and collection = 'page-index' returning version into index_version;
    result := jsonb_build_object('indexVersion', index_version, 'pageId', target);
  end if;

  insert into public.proto_page_requests(project_id, request_id, command_hash, receipt)
    values (p_project, (p_command->>'requestId')::uuid, request_hash, result);
  return result;
end
$$;

-- Fence old content writes after migration, including calls made directly to
-- Supabase. The original collections remain readable for legacy share links.
alter function public.proto_put_state(uuid, text, uuid, jsonb) rename to proto_put_legacy_state;
revoke all on function public.proto_put_legacy_state(uuid, text, uuid, jsonb) from public, anon, authenticated;

create function public.proto_put_state(p_project uuid, p_collection text, p_version uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.proto_projects where id = p_project and trashed_at is null
    and (owner_id = auth.uid() or public.proto_can_edit_workspace(workspace_id)) for update;
  if not found then
    raise exception 'Project not found' using errcode = '42501';
  end if;
  if p_collection in ('revisions', 'board', 'flow') and exists (
    select 1 from public.proto_project_state where project_id = p_project and collection = 'page-index'
  ) then
    raise exception 'Project has migrated to Pages' using errcode = 'PWB10';
  end if;
  return public.proto_put_legacy_state(p_project, p_collection, p_version, p_data);
end
$$;

-- The existing duplicate permission checks and workspace selection still
-- apply. Keep Page IDs inside the copied project so copied annotation targets
-- resolve. Receipts and public share tokens remain with the source project.
alter function public.proto_manage_project(uuid, text, text) rename to proto_manage_project_legacy;
revoke all on function public.proto_manage_project_legacy(uuid, text, text) from public, anon, authenticated;

create function public.proto_manage_project(p_project uuid, p_operation text, p_title text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  result := public.proto_manage_project_legacy(p_project, p_operation, p_title);
  if p_operation = 'duplicate' then
    insert into public.proto_project_state(project_id, collection, data)
      select (result->>'id')::uuid, collection, data from public.proto_project_state
      where project_id = p_project and (collection = 'page-index' or collection like 'page:%');
  end if;
  return result;
end
$$;

revoke all on function public.proto_page_uuid(jsonb), public.proto_page_revision_id(jsonb), public.proto_page_name(jsonb),
  public.proto_page_entry(text), public.proto_page_validate_files(jsonb), public.proto_page_validate_snapshot(jsonb),
  public.proto_page_legacy_history(jsonb, text, jsonb, jsonb),
  public.proto_read_workbench_pages(uuid, uuid), public.proto_change_workbench_pages(uuid, jsonb),
  public.proto_put_state(uuid, text, uuid, jsonb), public.proto_manage_project(uuid, text, text)
  from public, anon, authenticated;

grant execute on function public.proto_read_workbench_pages(uuid, uuid), public.proto_change_workbench_pages(uuid, jsonb),
  public.proto_put_state(uuid, text, uuid, jsonb), public.proto_manage_project(uuid, text, text) to authenticated;

commit;
