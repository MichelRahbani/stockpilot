-- Per-league weekly move limits (commissioner sets these). Default 2 and 2 keeps every existing league the same.
alter table bullpen_leagues add column if not exists trades_per_week int default 2;
alter table bullpen_leagues add column if not exists fa_per_week int default 2;
