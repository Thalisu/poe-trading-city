# Mutation testing mutates every changed source file of a Release and fails below 80

The `mutation-testing` gate on the Release pull request into `production` mutates every `.ts` source file the Release changes, less tests, `.d.ts` files, `.tsx` components and configuration, and fails when the mutation score is below 80, Stryker's own `high` threshold. dashboard-odonto, whose gate this one is adapted from, mutates only changed files under a list of high-risk paths and accepts 60, because Stryker mutates whole files and a stricter floor would block its Releases on test debt older than the gate. Neither reason holds here: the repository starts with no code, so a high-risk list would be empty and the gate green on every Release until someone filled it, and no file carries test debt from before the gate, so every file enters at 80 and a later Release that mutates it whole meets code that already passed. Lowering the floor is one constant; raising it after code has landed below it means backfilling tests across every file mutated since. A high-risk list is the fallback if a Release ever grows too slow to mutate whole.

## Consequences

- The domain logic (**Day 0**, **Change**, **Index**, conversion through the **Pivot currency**) and the sync worker are plain `.ts` and fall under the gate as soon as they land.
- 80 leaves room for equivalent mutants no test can kill; 100 is not reachable.
