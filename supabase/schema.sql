-- Simba Chess initial schema.
-- Safe to re-run: policies and the auth trigger are replaced in place.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 100),
  description text check (description is null or length(description) <= 500),
  location text check (location is null or length(location) <= 100),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (club_id, user_id)
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 600),
  format text not null default 'Other' check (format in ('Blitz', 'Rapid', 'Classical', 'Other')),
  location text check (location is null or length(location) <= 160),
  starts_at timestamptz not null,
  registration_deadline timestamptz not null,
  status text not null default 'upcoming'
    check (status in ('upcoming', 'in_progress', 'completed', 'cancelled')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (registration_deadline <= starts_at)
);

create table if not exists public.registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  player_id uuid not null references auth.users (id) on delete cascade,
  registered_at timestamptz not null default now(),
  unique (event_id, player_id)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  round_number integer not null check (round_number > 0),
  white_player uuid not null references auth.users (id),
  black_player uuid not null references auth.users (id),
  result text not null check (result in ('white_win', 'draw', 'black_win')),
  entered_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  check (white_player <> black_player)
);

create unique index if not exists matches_unique_pair_per_round
  on public.matches (
    event_id,
    round_number,
    least(white_player, black_player),
    greatest(white_player, black_player)
  );
create index if not exists memberships_user_club_idx on public.memberships (user_id, club_id);
create index if not exists registrations_event_idx on public.registrations (event_id);
create index if not exists matches_event_round_idx on public.matches (event_id, round_number);
create index if not exists events_starts_at_idx on public.events (starts_at);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
set row_security = off
as $$
  select exists (
    select 1
    from public.admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  chosen_name text;
begin
  chosen_name := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 60), '');
  if chosen_name is null then
    chosen_name := left(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Player'), 60);
  end if;

  insert into public.profiles (id, display_name)
  values (new.id, chosen_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
revoke all on function public.handle_new_user() from public;

alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.clubs enable row level security;
alter table public.memberships enable row level security;
alter table public.events enable row level security;
alter table public.registrations enable row level security;
alter table public.matches enable row level security;

drop policy if exists profiles_public_read on public.profiles;
create policy profiles_public_read on public.profiles
  for select to anon, authenticated using (true);
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists admins_read_self_or_admin on public.admins;
create policy admins_read_self_or_admin on public.admins
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists clubs_public_read on public.clubs;
create policy clubs_public_read on public.clubs
  for select to anon, authenticated using (true);
drop policy if exists clubs_admin_insert on public.clubs;
create policy clubs_admin_insert on public.clubs
  for insert to authenticated with check (public.is_admin());
drop policy if exists clubs_admin_update on public.clubs;
create policy clubs_admin_update on public.clubs
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists clubs_admin_delete on public.clubs;
create policy clubs_admin_delete on public.clubs
  for delete to authenticated using (public.is_admin());

drop policy if exists memberships_read_self_or_admin on public.memberships;
create policy memberships_read_self_or_admin on public.memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());
drop policy if exists memberships_request_self on public.memberships;
create policy memberships_request_self on public.memberships
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');
drop policy if exists memberships_retry_self on public.memberships;
create policy memberships_retry_self on public.memberships
  for update to authenticated
  using (user_id = (select auth.uid()) and status = 'rejected')
  with check (user_id = (select auth.uid()) and status = 'pending');
drop policy if exists memberships_admin_update on public.memberships;
create policy memberships_admin_update on public.memberships
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists memberships_delete_self_pending on public.memberships;
create policy memberships_delete_self_pending on public.memberships
  for delete to authenticated
  using ((user_id = (select auth.uid()) and status = 'pending') or public.is_admin());

drop policy if exists events_public_read on public.events;
create policy events_public_read on public.events
  for select to anon, authenticated using (true);
drop policy if exists events_admin_insert on public.events;
create policy events_admin_insert on public.events
  for insert to authenticated with check (public.is_admin());
drop policy if exists events_admin_update on public.events;
create policy events_admin_update on public.events
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists events_admin_delete on public.events;
create policy events_admin_delete on public.events
  for delete to authenticated using (public.is_admin());

drop policy if exists registrations_public_read on public.registrations;
create policy registrations_public_read on public.registrations
  for select to anon, authenticated using (true);
drop policy if exists registrations_register_self on public.registrations;
create policy registrations_register_self on public.registrations
  for insert to authenticated
  with check (
    player_id = (select auth.uid())
    and exists (
      select 1
      from public.events
      where events.id = registrations.event_id
        and events.status = 'upcoming'
        and events.registration_deadline >= now()
    )
  );
drop policy if exists registrations_cancel_self on public.registrations;
create policy registrations_cancel_self on public.registrations
  for delete to authenticated
  using (
    player_id = (select auth.uid())
    and exists (
      select 1
      from public.events
      where events.id = registrations.event_id
        and events.status = 'upcoming'
        and events.registration_deadline >= now()
    )
  );
drop policy if exists registrations_admin_delete on public.registrations;
create policy registrations_admin_delete on public.registrations
  for delete to authenticated using (public.is_admin());

drop policy if exists matches_public_read on public.matches;
create policy matches_public_read on public.matches
  for select to anon, authenticated using (true);
drop policy if exists matches_admin_insert on public.matches;
create policy matches_admin_insert on public.matches
  for insert to authenticated with check (public.is_admin());
drop policy if exists matches_admin_update on public.matches;
create policy matches_admin_update on public.matches
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists matches_admin_delete on public.matches;
create policy matches_admin_delete on public.matches
  for delete to authenticated using (public.is_admin());

grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.clubs, public.events, public.registrations, public.matches to anon, authenticated;
grant select on public.admins to authenticated;
grant update on public.profiles to authenticated;
grant insert, update, delete on public.clubs, public.events, public.memberships, public.matches to authenticated;
grant select, insert, delete on public.registrations to authenticated;
grant select, insert, update, delete on public.memberships to authenticated;
