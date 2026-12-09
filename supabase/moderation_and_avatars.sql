-- Content filter backstop. The site already blocks hateful language in the browser (moderation.js);
-- this stops it at the database too, so nothing gets around it. Safe to re-run.
create or replace function sp_block_hate() returns trigger language plpgsql as $fn$
declare t text; n text;
begin
  t := lower((to_jsonb(new) - 'avatar')::text);
  n := translate(t, '013457@$!', 'oieastasi');
  if n ~ '(^|[^a-z])(nigger|nigga|niggers|niggas|nigg|niglet|negro|darkie|darky|jigaboo|porch[\s._-]*monkey|sambo|pickaninny|spic|spick|wetback|beaner|chink|chinky|gook|zipperhead|slanteye|slant[\s._-]*eye|chinaman|jap|paki|towelhead|raghead|sandnigger|camel[\s._-]*jockey|redskin|kike|kyke|heeb|faggot|fag|fagot|dyke|tranny|shemale|retard|retarded|tard|mongoloid|spastic|heil[\s._-]*hitler|sieg[\s._-]*heil|white[\s._-]*power|race[\s._-]*traitor|race[\s._-]*mixer|gas[\s._-]*the|14[\s._-]*words|kill[\s._-]*all)(s|es)?($|[^a-z])'
     or n ~ '(^|[^a-z])(n+[\s._-]*i+[\s._-]*g+[\s._-]*g+[\s._-]*(e+[\s._-]*r|a)|f+[\s._-]*a+[\s._-]*g+[\s._-]*g+[\s._-]*o+[\s._-]*t)' then
    raise exception 'That includes language that is not allowed on StockPilot.';
  end if;
  return new;
end $fn$;

do $do$
declare tbl text;
begin
  foreach tbl in array array[
    'bullpen_leagues','bullpen_members','bullpen_league_posts','bullpen_league_comments','bullpen_teams','bullpen_team_members',
    'bullpen_madness_tables','bullpen_madness_table_members','bullpen_showdown_entries','bullpen_madness_entries',
    'cockpit_posts','cockpit_replies','cockpit_groups','cockpit_dms','cockpit_bios',
    'class_stream_posts','class_stream_comments','class_fantasy_posts','sports_fantasy_posts','assignment_comments',
    'classes','class_members','class_fantasy_leagues','sports_fantasy_leagues','leaderboard','profiles','daily_challenge_submissions'
  ] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('drop trigger if exists sp_block_hate_trg on %I', tbl);
      execute format('create trigger sp_block_hate_trg before insert or update on %I for each row execute function sp_block_hate()', tbl);
    end if;
  end loop;
end $do$;

-- Profile photos: one small square image per user, saved as text. Anyone can see them, only you can change yours.
create table if not exists user_avatars (
  user_id uuid primary key default auth.uid(),
  avatar text not null check (char_length(avatar) <= 70000 and avatar like 'data:image/jpeg;base64,%'),
  updated_at timestamptz not null default now()
);
alter table user_avatars enable row level security;
drop policy if exists "avatars read" on user_avatars;
drop policy if exists "avatars insert" on user_avatars;
drop policy if exists "avatars update" on user_avatars;
drop policy if exists "avatars delete" on user_avatars;
create policy "avatars read" on user_avatars for select using (true);
create policy "avatars insert" on user_avatars for insert to authenticated with check (user_id = auth.uid());
create policy "avatars update" on user_avatars for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "avatars delete" on user_avatars for delete to authenticated using (user_id = auth.uid());
