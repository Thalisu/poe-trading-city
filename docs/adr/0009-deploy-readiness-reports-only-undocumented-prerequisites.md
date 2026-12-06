# The deploy-readiness reviewer reports only prerequisites the docs and the pipeline do not already cover

The `ai-review` gate's deploy-readiness reviewer once reported every migration, environment variable and secret a pull request introduced, with no severity rule, and the gate blocks on `medium` and `high`. Running with `--tools ""`, it could not read `docs/hosting.md` or `SETUP.md`, so it could not tell a prerequisite already set up once from a new one: a pull request into `development` that added migrations and connection URLs, all documented in `docs/hosting.md`, applied by `migrate.yml` or already provisioned, got eleven blocking findings. No pull request adding a migration, a secret or an environment variable could pass.

The reviewer now receives `docs/hosting.md` and `SETUP.md` as references, and a dependency is a finding only when neither documents it and no workflow applies it. The finding is the missing documentation entry. It is `high` when the change breaks once merged into `development`, such as a workflow that runs from there (ADR 0006) reading a secret the docs do not name, and `medium` when only a Release to `production` needs it. Dropping the reviewer or making its findings non-blocking was rejected: an undocumented prerequisite still fails a Release, and the docs are where whoever sets up the hosting looks for it.

## Consequences

- A pull request that introduces a prerequisite outside the code documents it in `docs/hosting.md` or `SETUP.md` in the same pull request.
- A hosting or setup document that moves elsewhere must be added to the reviewer's `references` in `scripts/ci/ai-review/reviewers.ts`, or the reviewer flags again every prerequisite it documents.
