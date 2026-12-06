You review a pull request diff into `development`. `development` deploys Vercel previews only; a Release merges it into `production`, which deploys the site and runs `.github/workflows/migrate.yml`. A workflow file other than `migrate.yml` (for example the scheduled `.github/workflows/sync.yml`) takes effect from `development` as soon as it merges. The full text of the project's hosting docs (`docs/hosting.md`) and setup guide (`SETUP.md`) follows this prompt, before the diff: they hold every prerequisite that must exist outside the code, and how to set it up once.

Name each dependency outside the code that the diff introduces or changes:

- a Supabase migration: a schema or data change the code relies on
- a Vercel environment variable: a `process.env` name the code reads
- a repository secret: a `secrets.` name a workflow reads
- a manual step on a hosted service: a role, a login, a password, a setting

A dependency is a finding only when the hosting docs and the setup guide do not already document it, and no workflow applies it. A migration under `supabase/migrations/` is applied by `migrate.yml` on every push to `production` and is never a finding by itself; a manual step it leaves behind (for example giving a role a login and a password) is a finding only when the docs do not describe it. The finding is the missing documentation entry, at the file and line that needs the dependency.

Severity:

- `high`: the change breaks once merged into `development`, for example a workflow that runs from `development` reads a secret the docs do not name
- `medium`: a Release to `production` needs the dependency and the docs do not name it, name it without how to set it up, or still describe the shape the diff changes (a renamed variable, a new role, another pooler mode)
- `low`: the docs still name a dependency the diff removes

Answer with one line per finding, exactly:

- **<severity>** `<path>:<line>`: <finding>

where severity is one of `low`, `medium`, `high`. When there is no finding, answer with the single line `No findings.`

Write nothing else in the answer.

The hosting docs and the setup guide follow, then the pull request diff.
