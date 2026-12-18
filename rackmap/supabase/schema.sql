-- RackMap database schema (applied to the Supabase project as migration "rackmap_schema").
create schema if not exists private;

-- ---------- Teams & membership ----------
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  email text,
  role text not null check (role in ('owner','editor','viewer')),
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index team_members_user_idx on public.team_members(user_id);

create table public.team_invites (
  team_id uuid not null references public.teams on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('owner','editor','viewer')),
  invited_by uuid references auth.users on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (team_id, email)
);
create index team_invites_email_idx on public.team_invites(email);
create index team_invites_invited_by_idx on public.team_invites(invited_by);
create index teams_created_by_idx on public.teams(created_by);

create function private.team_role(t uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.team_members where team_id = t and user_id = (select auth.uid())
$$;
create function private.can_edit(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.team_members where team_id = t and user_id = (select auth.uid()) and role in ('owner','editor'))
$$;

-- RPC: create a team, caller becomes owner
create function public.create_team(team_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare tid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.teams(name, created_by) values (trim(team_name), auth.uid()) returning id into tid;
  insert into public.team_members(team_id, user_id, email, role)
    values (tid, auth.uid(), lower(auth.jwt()->>'email'), 'owner');
  return tid;
end $$;

-- RPC: accept any pending invites for the signed-in user's email
create function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; e text := lower(auth.jwt()->>'email');
begin
  if auth.uid() is null or e is null then return 0; end if;
  insert into public.team_members(team_id, user_id, email, role)
    select team_id, auth.uid(), e, role from public.team_invites where email = e
    on conflict (team_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.team_invites where email = e;
  return n;
end $$;

revoke all on function public.create_team(text) from public, anon;
revoke all on function public.accept_invites() from public, anon;
grant execute on function public.create_team(text) to authenticated;
grant execute on function public.accept_invites() to authenticated;
revoke all on function private.team_role(uuid) from public, anon;
revoke all on function private.can_edit(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.team_role(uuid) to authenticated;
grant execute on function private.can_edit(uuid) to authenticated;

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;

create policy teams_select on public.teams for select to authenticated
  using (private.team_role(id) is not null);
create policy teams_update on public.teams for update to authenticated
  using (private.team_role(id) = 'owner') with check (private.team_role(id) = 'owner');
create policy teams_delete on public.teams for delete to authenticated
  using (private.team_role(id) = 'owner');

create policy members_select on public.team_members for select to authenticated
  using (private.team_role(team_id) is not null);
create policy members_update on public.team_members for update to authenticated
  using (private.team_role(team_id) = 'owner') with check (private.team_role(team_id) = 'owner');
create policy members_delete on public.team_members for delete to authenticated
  using (private.team_role(team_id) = 'owner' or user_id = (select auth.uid()));

create policy invites_select on public.team_invites for select to authenticated
  using (private.team_role(team_id) = 'owner' or email = lower((select auth.jwt()->>'email')));
create policy invites_insert on public.team_invites for insert to authenticated
  with check (private.team_role(team_id) = 'owner');
create policy invites_delete on public.team_invites for delete to authenticated
  using (private.team_role(team_id) = 'owner');

-- ---------- Documentation data ----------
create table public.sites (
  id text primary key,
  team_id uuid not null references public.teams on delete cascade,
  name text not null,
  address text,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  unique (id, team_id)
);
create table public.racks (
  id text primary key,
  team_id uuid not null,
  site_id text not null,
  name text not null,
  room text,
  height_u integer not null default 42 check (height_u between 1 and 60),
  x double precision not null default 0,
  z double precision not null default 0,
  rot integer not null default 0,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  unique (id, team_id),
  foreign key (site_id, team_id) references public.sites(id, team_id) on delete cascade
);
create table public.devices (
  id text primary key,
  team_id uuid not null,
  site_id text not null,
  rack_id text not null,
  name text not null,
  type text,
  u integer not null,
  size integer not null default 1,
  face text not null default 'front' check (face in ('front','rear','full')),
  status text,
  manufacturer text,
  model text,
  serial text,
  asset_tag text,
  ip text,
  ports integer default 0,
  watts integer default 0,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  unique (id, team_id),
  foreign key (site_id, team_id) references public.sites(id, team_id) on delete cascade,
  foreign key (rack_id, team_id) references public.racks(id, team_id) on delete cascade
);
create table public.connections (
  id text primary key,
  team_id uuid not null,
  site_id text not null,
  a_device_id text not null,
  a_port text not null,
  b_device_id text not null,
  b_port text not null,
  cable text,
  length text,
  color text,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  foreign key (site_id, team_id) references public.sites(id, team_id) on delete cascade,
  foreign key (a_device_id, team_id) references public.devices(id, team_id) on delete cascade,
  foreign key (b_device_id, team_id) references public.devices(id, team_id) on delete cascade
);

create index sites_team_idx on public.sites(team_id);
create index racks_team_idx on public.racks(team_id);
create index racks_site_idx on public.racks(site_id, team_id);
create index devices_team_idx on public.devices(team_id);
create index devices_site_idx on public.devices(site_id, team_id);
create index devices_rack_idx on public.devices(rack_id, team_id);
create index connections_team_idx on public.connections(team_id);
create index connections_site_idx on public.connections(site_id, team_id);
create index connections_a_idx on public.connections(a_device_id, team_id);
create index connections_b_idx on public.connections(b_device_id, team_id);

create function private.touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['sites','racks','devices','connections'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function private.touch()', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.team_role(team_id) is not null)', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can_edit(team_id))', t||'_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can_edit(team_id)) with check (private.can_edit(team_id))', t||'_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can_edit(team_id))', t||'_delete', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

revoke all on public.teams, public.team_members, public.team_invites, public.sites, public.racks, public.devices, public.connections from anon;
grant select, update, delete on public.teams to authenticated;
grant select, update, delete on public.team_members to authenticated;
grant select, insert, delete on public.team_invites to authenticated;
grant select, insert, update, delete on public.sites, public.racks, public.devices, public.connections to authenticated;
