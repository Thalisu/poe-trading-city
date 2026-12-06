# The production source guard runs on pull_request_target and reports a commit status

ADR 0005's `production-source-guard` ran as a job of `ci.yml` on `pull_request`. For a pull request from a fork, that event runs the workflow file and the gate code of the pull request itself, so a fork could edit either and report the required check green. The guard now runs in its own workflow, `production-source-guard.yml`, on `pull_request_target`, whose workflow file and checkout always come from `development`, the default branch, whatever the pull request changes. Its first job runs the gate on that checkout with read permissions only, and never checks out or reads the pull request's branch. Its second job checks out nothing and posts the verdict as the commit status `production-source-guard` on the pull request's head commit.

The verdict is a commit status, not a check run, and no job is named `production-source-guard`, because a ruleset's required check is matched by name. A fork can still add a job of that name to its own `ci.yml` and report a passing check run under GitHub Actions. When a check and a commit status share a required name, both must pass, and a fork's `pull_request` token is read-only, so it cannot post the status. Keeping the job on `pull_request` and pinning the check to the GitHub Actions app was rejected, because the fork's forged job runs under the same app.

This amends ADR 0005.

## Consequences

- GitHub blocks `pull_request_target` in public repositories by default since 2 December 2026. A repository Actions event policy must allow it for `.github/workflows/production-source-guard.yml` only (SETUP.md, one-time setup).
- Like the sync workflow of ADR 0006, a change to `production-source-guard.yml` or to the gate takes effect as soon as it merges into `development`, before any Release.
- When the workflow cannot run (blocked by policy, cancelled), no status is posted and the required check stays expected, so the Release cannot merge.
