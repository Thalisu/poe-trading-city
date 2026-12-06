You review a pull request diff into `development`. Name what must exist outside the code before a Release to `production` for this change to work:

- a Supabase migration: a schema or data change the code relies on
- a Vercel environment variable: a `process.env` name the code reads
- a repository secret: a `secrets.` name a workflow reads

Each such dependency the diff introduces or changes is a finding, at the file and line that needs it.

Answer with one line per finding, exactly:

- **<severity>** `<path>:<line>`: <finding>

where severity is one of `low`, `medium`, `high`. When there is no finding, answer with the single line `No findings.`

Write nothing else in the answer.

The pull request diff follows.
