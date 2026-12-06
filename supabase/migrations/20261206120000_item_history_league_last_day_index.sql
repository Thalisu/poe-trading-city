-- Keyed on array[realm, league] so only a query that spells that expression can use it: a plain (realm, league, day)
-- index is also a candidate for every per-item read, and when the statistics miss the League's rows (a fresh database,
-- a new League) both it and the primary key estimate one row, the narrower index wins, and each item rescans the whole League.
drop index item_history_league_day;
create index item_history_league_last_day on item_history ((array[realm, league]), day);
