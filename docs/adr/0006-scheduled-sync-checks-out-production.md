# The scheduled sync workflow lives on development and runs the code of production

GitHub fires `schedule` workflows only from the default branch, which is `development`, so the sync worker of ADR 0004 would otherwise write to the production Supabase store with code no Release has let through. The workflow file therefore stays on `development` and its job checks out `ref: production`, so only released code writes the **Item history**. Making `production` the default branch was rejected: pull requests, Dependabot and the `ai-review` gate, which reviews pull requests into `development` only, would all aim at `production` by default.

This amends ADR 0004.

## Consequences

- The workflow definition itself (cron, secrets, steps) still comes from `development`: a change to the workflow file takes effect as soon as it merges there, before any Release.
