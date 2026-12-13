begin;

-- Local-first live share snapshots. The local daemon holds a random host secret
-- per share token and only sends its SHA-256 digest here, so a local host can
-- publish and revoke last-updated snapshots without requiring a cloud account.
create table public.proto_live_shares (
  token uuid primary key,
  host_secret_hash text not null,
  snapshot jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.proto_live_shares enable row level security;
revoke all on public.proto_live_shares from public, anon, authenticated;

create function public.proto_upsert_live_share(p_token uuid, p_secret_hash text, p_snapshot jsonb)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare existing_hash text;
declare saved_at timestamptz;
begin
  if p_token is null or p_secret_hash is null or p_secret_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid live share credentials' using errcode = '22023';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object'
    or jsonb_typeof(p_snapshot->'title') <> 'string'
    or jsonb_typeof(p_snapshot->'html') <> 'string'
    or jsonb_typeof(p_snapshot->'react') <> 'boolean'
    or octet_length(p_snapshot->>'html') not between 1 and 1700000 then
    raise exception 'Invalid live share snapshot' using errcode = '22023';
  end if;

  select host_secret_hash into existing_hash
    from public.proto_live_shares
    where token = p_token
    for update;

  if existing_hash is not null and existing_hash <> p_secret_hash then
    raise exception 'Live share token is owned by another host' using errcode = '42501';
  end if;

  insert into public.proto_live_shares (token, host_secret_hash, snapshot, updated_at)
    values (p_token, p_secret_hash, p_snapshot, now())
    on conflict (token) do update set
      snapshot = excluded.snapshot,
      updated_at = excluded.updated_at
    returning updated_at into saved_at;

  return saved_at;
end;
$$;

create function public.proto_revoke_live_share(p_token uuid, p_secret_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare deleted_count integer;
begin
  if p_token is null or p_secret_hash is null or p_secret_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid live share credentials' using errcode = '22023';
  end if;
  delete from public.proto_live_shares
    where token = p_token and host_secret_hash = p_secret_hash;
  get diagnostics deleted_count = row_count;
  return deleted_count > 0;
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
  union all
  select jsonb_set(s.snapshot, '{updatedAt}', to_jsonb(s.updated_at), true)
    from public.proto_live_shares s
    where s.token = p_token
  limit 1;
$$;

revoke all on function public.proto_upsert_live_share(uuid, text, jsonb),
  public.proto_revoke_live_share(uuid, text)
  from public, anon, authenticated;
grant execute on function public.proto_upsert_live_share(uuid, text, jsonb),
  public.proto_revoke_live_share(uuid, text)
  to anon, authenticated;

commit;
