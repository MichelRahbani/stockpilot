-- StockPilot Cockpit v2: notifications, scored calls (track record), edit posts, moderation.
-- Run AFTER cockpit.sql, cockpit_groups_dms.sql and cockpit_social.sql. Safe to re-run.

-- ============ EDIT POSTS ============
-- Only the text can be edited. Tickers and bull/bear stay fixed so the track record stays honest.
alter table cockpit_posts add column if not exists edited_at timestamptz;
drop policy if exists "posts update" on cockpit_posts;
create policy "posts update" on cockpit_posts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and hidden = false);
revoke update on cockpit_posts from authenticated;
grant update (body, edited_at) on cockpit_posts to authenticated;

-- ============ BANS AND ADMINS ============
create table if not exists cockpit_admins (user_id uuid primary key);
create table if not exists cockpit_bans (
  user_id uuid primary key,
  author_name text,
  reason text,
  created_at timestamptz not null default now()
);
alter table cockpit_admins enable row level security;
alter table cockpit_bans   enable row level security;
-- no policies on purpose: only the functions below (and the dashboard) can touch these tables

create or replace function cockpit_is_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from cockpit_admins where user_id = auth.uid())
$$;
grant execute on function cockpit_is_admin() to authenticated;

-- Make yourself an admin. Change the email to the one you sign in to the Cockpit with.
insert into cockpit_admins (user_id)
  select id from auth.users where lower(email) = lower('michelrahbani05@gmail.com')
  on conflict do nothing;

-- Banned accounts cannot post, reply or message. (Replaces the earlier guards, adds the ban check.)
create or replace function cockpit_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare recent int;
begin
  if exists (select 1 from cockpit_bans where user_id = new.user_id) then
    raise exception 'Your account is restricted from posting';
  end if;
  if lower(new.author_name) ~ '(stockpilot|admin|moderator|official)' then
    raise exception 'That display name is reserved';
  end if;
  if tg_table_name = 'cockpit_posts' then
    select count(*) into recent from cockpit_posts where user_id = new.user_id and created_at > now() - interval '1 hour';
    if recent >= 10 then raise exception 'Slow down: 10 posts per hour'; end if;
  else
    select count(*) into recent from cockpit_replies where user_id = new.user_id and created_at > now() - interval '1 hour';
    if recent >= 30 then raise exception 'Slow down: 30 replies per hour'; end if;
  end if;
  return new;
end $$;

create or replace function cockpit_dm_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare recent int;
begin
  if exists (select 1 from cockpit_bans where user_id = new.sender_id) then
    raise exception 'Your account is restricted from messaging';
  end if;
  if lower(new.sender_name) ~ '(stockpilot|admin|moderator|official)' then raise exception 'That display name is reserved'; end if;
  select count(*) into recent from cockpit_dms where sender_id = new.sender_id and created_at > now() - interval '1 hour';
  if recent >= 60 then raise exception 'Slow down: 60 messages per hour'; end if;
  return new;
end $$;

-- Reported posts, newest report first, including posts that were auto-hidden.
create or replace function cockpit_admin_reports() returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb;
begin
  if not cockpit_is_admin() then raise exception 'Admins only'; end if;
  select coalesce(jsonb_agg(x order by x.last_report desc), '[]'::jsonb) into out from (
    select p.id, p.user_id, p.author_name, p.body, p.hidden, p.created_at,
           count(r.id) as reports, max(r.created_at) as last_report,
           exists (select 1 from cockpit_bans b where b.user_id = p.user_id) as banned
    from cockpit_reports r join cockpit_posts p on p.id = r.post_id
    group by p.id order by max(r.created_at) desc limit 100
  ) x;
  return out;
end $$;
grant execute on function cockpit_admin_reports() to authenticated;

-- action: 'delete' (remove the post), 'dismiss' (clear reports and show the post again),
--         'ban' (remove the post and block the author from posting), 'unban'
create or replace function cockpit_admin_action(p_action text, p_post uuid, p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if not cockpit_is_admin() then raise exception 'Admins only'; end if;
  if p_action = 'delete' then
    delete from cockpit_posts where id = p_post;
  elsif p_action = 'dismiss' then
    delete from cockpit_reports where post_id = p_post;
    update cockpit_posts set hidden = false where id = p_post;
  elsif p_action = 'ban' then
    select author_name into nm from cockpit_posts where id = p_post;
    insert into cockpit_bans (user_id, author_name, reason) values (p_user, nm, 'banned by admin') on conflict do nothing;
    delete from cockpit_posts where user_id = p_user and id = p_post;
  elsif p_action = 'unban' then
    delete from cockpit_bans where user_id = p_user;
  else
    raise exception 'Unknown action';
  end if;
  return true;
end $$;
grant execute on function cockpit_admin_action(text, uuid, uuid) to authenticated;

-- ============ NOTIFICATIONS ============
create table if not exists cockpit_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,                 -- who gets it
  actor_id uuid,
  actor_name text,
  type text not null check (type in ('like','reply','follow','dm','mention','call','invite')),
  post_id uuid,
  snippet text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists cockpit_notifications_user_idx on cockpit_notifications (user_id, created_at desc);
-- A like or a follow only notifies once per person and post.
create unique index if not exists cockpit_notifications_once_idx
  on cockpit_notifications (user_id, actor_id, type, coalesce(post_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where type in ('like', 'follow');

alter table cockpit_notifications enable row level security;
drop policy if exists "notifs read"   on cockpit_notifications;
drop policy if exists "notifs update" on cockpit_notifications;
drop policy if exists "notifs delete" on cockpit_notifications;
create policy "notifs read"   on cockpit_notifications for select to authenticated using (user_id = auth.uid());
create policy "notifs update" on cockpit_notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifs delete" on cockpit_notifications for delete to authenticated using (user_id = auth.uid());
revoke all on cockpit_notifications from authenticated;
grant select, delete on cockpit_notifications to authenticated;
grant update (read_at) on cockpit_notifications to authenticated;

-- Notify people who are @mentioned. A mention is @ followed by a display name with no spaces.
create or replace function cockpit_notify_mentions(p_body text, p_actor uuid, p_actor_name text, p_post uuid)
returns void language plpgsql security definer set search_path = public as $$
declare tok text; uid uuid; n int := 0;
begin
  if p_body is null or position('@' in p_body) = 0 then return; end if;
  for tok in select lower(m[1]) from regexp_matches(p_body, '@([A-Za-z0-9_]{2,30})', 'g') as m loop
    exit when n >= 3;
    select user_id into uid from cockpit_posts
      where lower(regexp_replace(author_name, '\s+', '', 'g')) = tok and user_id <> p_actor
      order by created_at desc limit 1;
    if uid is null then
      select user_id into uid from cockpit_replies
        where lower(regexp_replace(author_name, '\s+', '', 'g')) = tok and user_id <> p_actor
        order by created_at desc limit 1;
    end if;
    if uid is not null and not cockpit_has_blocked(uid, p_actor) then
      insert into cockpit_notifications (user_id, actor_id, actor_name, type, post_id, snippet)
        values (uid, p_actor, p_actor_name, 'mention', p_post, left(p_body, 90));
      n := n + 1;
    end if;
    uid := null;
  end loop;
end $$;

create or replace function cockpit_notif_like() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid; who text; snip text;
begin
  select user_id, left(body, 90) into owner, snip from cockpit_posts where id = new.post_id;
  if owner is null or owner = new.user_id or cockpit_has_blocked(owner, new.user_id) then return new; end if;
  select author_name into who from (
    select author_name, created_at from cockpit_posts where user_id = new.user_id
    union all select author_name, created_at from cockpit_replies where user_id = new.user_id
    union all select follower_name, created_at from cockpit_follows where follower_id = new.user_id
  ) t order by created_at desc limit 1;
  insert into cockpit_notifications (user_id, actor_id, actor_name, type, post_id, snippet)
    values (owner, new.user_id, coalesce(who, 'Someone'), 'like', new.post_id, snip) on conflict do nothing;
  return new;
end $$;
drop trigger if exists cockpit_likes_notif on cockpit_likes;
create trigger cockpit_likes_notif after insert on cockpit_likes for each row execute function cockpit_notif_like();

create or replace function cockpit_notif_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select user_id into owner from cockpit_posts where id = new.post_id;
  if owner is not null and owner <> new.user_id and not cockpit_has_blocked(owner, new.user_id) then
    insert into cockpit_notifications (user_id, actor_id, actor_name, type, post_id, snippet)
      values (owner, new.user_id, new.author_name, 'reply', new.post_id, left(new.body, 90));
  end if;
  perform cockpit_notify_mentions(new.body, new.user_id, new.author_name, new.post_id);
  return new;
end $$;
drop trigger if exists cockpit_replies_notif on cockpit_replies;
create trigger cockpit_replies_notif after insert on cockpit_replies for each row execute function cockpit_notif_reply();

create or replace function cockpit_notif_post() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform cockpit_notify_mentions(new.body, new.user_id, new.author_name, new.id);
  return new;
end $$;
drop trigger if exists cockpit_posts_notif on cockpit_posts;
create trigger cockpit_posts_notif after insert on cockpit_posts for each row execute function cockpit_notif_post();

create or replace function cockpit_notif_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into cockpit_notifications (user_id, actor_id, actor_name, type)
    values (new.followee_id, new.follower_id, new.follower_name, 'follow') on conflict do nothing;
  return new;
end $$;
drop trigger if exists cockpit_follows_notif on cockpit_follows;
create trigger cockpit_follows_notif after insert on cockpit_follows for each row execute function cockpit_notif_follow();

create or replace function cockpit_notif_invite() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into cockpit_notifications (user_id, actor_id, actor_name, type, snippet)
    values (new.invitee_id, new.inviter_id, new.inviter_name, 'invite', 'invited you to ' || new.group_name);
  return new;
end $$;
drop trigger if exists cockpit_invites_notif on cockpit_group_invites;
create trigger cockpit_invites_notif after insert on cockpit_group_invites for each row execute function cockpit_notif_invite();

-- One unread message alert per sender at a time (messages already have their own badge).
create or replace function cockpit_notif_dm() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from cockpit_notifications where user_id = new.recipient_id and actor_id = new.sender_id and type = 'dm' and read_at is null) then
    insert into cockpit_notifications (user_id, actor_id, actor_name, type, snippet)
      values (new.recipient_id, new.sender_id, new.sender_name, 'dm', left(new.body, 60));
  end if;
  return new;
end $$;
drop trigger if exists cockpit_dms_notif on cockpit_dms;
create trigger cockpit_dms_notif after insert on cockpit_dms for each row execute function cockpit_notif_dm();

-- ============ CALLS (TRACK RECORD) ============
-- Every public post with a bull or bear tag and a $TICKER becomes a call on its first ticker.
-- The server scores it 7 days later against the real price move. Deleting the post does not erase the call.
create table if not exists cockpit_calls (
  post_id uuid primary key,
  user_id uuid not null,
  author_name text not null,
  ticker text not null,
  sentiment text not null check (sentiment in ('bull','bear')),
  made_at timestamptz not null default now(),
  scored boolean not null default false,
  voided boolean not null default false,
  entry_price numeric,
  exit_price numeric,
  ret_pct numeric,
  correct boolean,
  scored_at timestamptz
);
create index if not exists cockpit_calls_user_idx on cockpit_calls (user_id) where scored and not voided;
create index if not exists cockpit_calls_pending_idx on cockpit_calls (made_at) where not scored;

alter table cockpit_calls enable row level security;
drop policy if exists "calls read" on cockpit_calls;
create policy "calls read" on cockpit_calls for select to anon, authenticated using (scored and not voided);
revoke all on cockpit_calls from anon, authenticated;
grant select on cockpit_calls to anon, authenticated;

create or replace function cockpit_make_call() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.sentiment is not null and array_length(new.tickers, 1) >= 1 and new.group_id is null then
    insert into cockpit_calls (post_id, user_id, author_name, ticker, sentiment, made_at)
      values (new.id, new.user_id, new.author_name, new.tickers[1], new.sentiment, new.created_at)
      on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists cockpit_posts_call on cockpit_posts;
create trigger cockpit_posts_call after insert on cockpit_posts for each row execute function cockpit_make_call();
