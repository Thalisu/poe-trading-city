# Features squash into development, and production only takes merge commits from development

Every change reaches `production` the same way: a feature branch opens a pull request into `development`, merged by squash, and a Release pull request from `development` into `production`, merged by a merge commit. Both rules are rulesets with `allowed_merge_methods`, rebase is allowed on neither, and a required `production-source-guard` check fails any pull request into `production` whose head is not `development`, since a ruleset cannot filter the source branch. Squash keeps one commit per feature on `development`, titled by the pull request; the merge commit keeps every `development` commit an ancestor of `production`, so the two branches never diverge and each Release is one commit. There is no hotfix route: a fix goes through `development` and the next Release, because a `hotfix/*` branch into `production` would need a back-merge into `development`, which only accepts squash and would rewrite the fix as a new commit. Squash on both branches was rejected because every Release would leave `production` with a commit `development` lacks.

## Consequences

- The owner is a bypass actor on both rulesets with `bypass_mode: "always"`, so a direct push to `production` is possible and is the one way the branches can diverge; a `pull_request` bypass mode, which keeps the flow intact, was offered and declined.
- An urgent fix waits for the full Release gate, mutation testing included.
