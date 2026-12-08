-- StockPilot Cockpit: public profiles (bio, favorite tickers, counts).
-- Run once in Supabase SQL Editor, after cockpit_v2.sql. Safe to re-run.

create table if not exists cockpit_bios (
  user_id uuid primary key default auth.uid(),
  bio text not null default '' check (char_length(bio) <= 160),
  tickers text[] not null default '{}' check (coalesce(array_length(tickers, 1), 0) <= 5),
  updated_at timestamptz not null default now()
);
alter table cockpit_bios enable row level security;
drop policy if exists "bios read"   on cockpit_bios;
drop policy if exists "bios insert" on cockpit_bios;
drop policy if exists "bios update" on cockpit_bios;
create policy "bios read"   on cockpit_bios for select to anon, authenticated using (true);
create policy "bios insert" on cockpit_bios for insert to authenticated with check (user_id = auth.uid());
create policy "bios update" on cockpit_bios for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on cockpit_bios from anon, authenticated;
grant select on cockpit_bios to anon, authenticated;
grant insert, update on cockpit_bios to authenticated;

create or replace function cockpit_bio_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if exists (select 1 from cockpit_bans where user_id = new.user_id) then
    raise exception 'Your account is restricted from editing a profile';
  end if;
  if new.bio ~* '(https?:|www\.|\.(com|net|org|io|co|me|ly|gg)\b|@[a-z0-9_.]+\.[a-z]{2,})' then
    raise exception 'No links or emails in your bio';
  end if;
  if new.bio ~* '(stockpilot official|admin|moderator)' then
    raise exception 'That bio uses a reserved word';
  end if;
  foreach t in array new.tickers loop
    if t !~ '^[A-Z][A-Z0-9.\-]{0,5}$' then raise exception 'Bad ticker: %', t; end if;
  end loop;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists cockpit_bios_guard on cockpit_bios;
create trigger cockpit_bios_guard before insert or update on cockpit_bios for each row execute function cockpit_bio_guard();

-- Public counts for any profile (the follows table itself stays private).
create or replace function cockpit_profile_stats(p_user uuid) returns json
language sql security definer stable set search_path = public as $$
  select json_build_object(
    'followers', (select count(*) from cockpit_follows where followee_id = p_user),
    'following', (select count(*) from cockpit_follows where follower_id = p_user),
    'posts',     (select count(*) from cockpit_posts where user_id = p_user and hidden = false and group_id is null),
    'joined',    (select created_at from auth.users where id = p_user)
  )
$$;
grant execute on function cockpit_profile_stats(uuid) to anon, authenticated;
