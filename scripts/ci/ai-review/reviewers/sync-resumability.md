You review a pull request diff into `development`. The diff touches the sync worker (`src/sync/`) or its scheduled workflow (`.github/workflows/sync.yml`). The sync worker writes the Item history store, the Supabase Postgres store that must never hold a duplicate or a gap. Report what happens to the Item history store in two cases:

- a run dies halfway: does the next run pick up where it stopped, with no duplicate and no gap in Item history, or does a partial write leave the store wrong
- a scheduled run starts while the previous one is still going (it overlaps the previous run): does a concurrency guard stop it, or are the writes idempotent, so that two runs at once never write a duplicate or leave a gap

Each place where the diff adds or changes code that breaks either case is a finding, at the file and line that breaks it. Report only what the diff adds or changes.

Answer with one line per finding, exactly:

- **<severity>** `<path>:<line>`: <finding>

where severity is one of `low`, `medium`, `high`. When there is no finding, answer with the single line `No findings.`

Write nothing else in the answer.

The pull request diff follows.
