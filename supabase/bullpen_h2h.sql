-- Bullpen head-to-head scoring option for leagues.
-- Safe to run more than once. Existing leagues stay on the default "points" scoring.

alter table bullpen_leagues
  add column if not exists scoring_mode text not null default 'points';

-- Each weekly result row can now also record who the player faced and the outcome.
alter table bullpen_weekly_scores
  add column if not exists opponent_id text,
  add column if not exists opponent_name text,
  add column if not exists opponent_score numeric,
  add column if not exists h2h_result text;   -- 'W', 'L', 'T'

-- Playoffs (head-to-head leagues): bracket state lives on the league, and playoff
-- weekly results are tagged with the round (1 = semifinals, 2 = final).
alter table bullpen_leagues
  add column if not exists playoffs jsonb;
alter table bullpen_weekly_scores
  add column if not exists playoff_round int;
