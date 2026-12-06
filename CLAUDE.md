@AGENTS.md

<!-- testing-policy:start v=3.0 surface=native -->
## Testing Policy (Definition of Done)

<!-- testing-policy:core-start -->
A feature or fix is DONE only when its own tests pass, the unit tests and the E2E coverage of the
change, and then the post-feature gate passes. "Tests didn't run" is never "tests passed".

The rules below are fixed and hold in every session. They are the short form: the read triggers
after them name the section that carries each rule in full. The project's commands, paths, tool
names and the post-feature gate it picked live in **Project facts** at the end of this section.

- **Gate**: per change, the change's own tests are green: the unit tests it added and the ones
  covering the code it touches, and the E2E flows it added or affects. Per feature, the
  post-feature gate in Project facts runs on the integrated result. E2E that cannot run means
  BLOCKED, never done, and only the user can waive the E2E gate.
- **Red-first, one test at a time**: write the failing unit test before the implementation; for a
  bugfix, the test reproduces the bug before the fix turns it green. One test per cycle (red →
  green → next), never a batch of tests ahead of the code, and green is only the code the current
  test needs.
- **E2E is proven after**: the E2E flow is authored or extended together with the feature and
  passes before the work is declared done.
- **Behavior, not implementation**: a test exercises the target through its public interface,
  asserts only what a caller can observe, and mocks at system boundaries only. A change with no
  observable effect ships with no new test.
- **Every new test goes through the test author**: a new test file or a new test case is written
  under the test-author checklist, whose single source is the agent file:
  `.claude/agents/unit-test-author.md` for unit tests and `.claude/agents/e2e-test-author.md` for
  E2E flows.
  With the `Agent` tool, dispatch the agent, one dispatch per cycle. Without it, invoke
  `/test-author`. Editing an existing case stays with the caller, unless it needs a new shared
  asset.
- **A failing test is presumed to expose a product bug, not a test bug**: never skip, narrow or
  mark optional a failing test or assertion, and never adjust a unit expectation to match buggy
  behavior. Changing a test to make it pass requires demonstrating that the flow itself changed,
  or that a pure refactor exposed it asserting implementation, stated in the commit or report.
- **The agents run in place**, never in a worktree (reason in Project facts).

- Read `.claude/testing-policy/policy.md` before declaring a change or a feature done, reporting
  E2E as blocked, or waiving a gate, section **Success gate (tiered)**.
- Read `.claude/testing-policy/policy.md` before choosing the tests of a change, writing one,
  mocking a dependency, or refactoring on green, sections **TDD** and **Tests describe behavior,
  not implementation**.
- Read `.claude/testing-policy/policy.md` before dispatching a test author, or acting on what it
  returned (the dispatch input, a test still red after implementation, a `HANDBACK` verdict, a
  promoted shared asset, authors that ran in parallel), section **Test authoring: delegation and
  reuse**.
- Read `.claude/testing-policy/policy.md` before deciding whether a change needs an E2E flow, a
  new flow file or an extended one, section **E2E mapping**.
- Read `.claude/testing-policy/policy.md` before changing, weakening or removing an existing test,
  section **Tests represent the real flow**.
<!-- testing-policy:core-end -->

### Project facts

<!-- Filled at install from the project's real setup; PRESERVED on refresh (the skill only reports
     when a fresh discovery disagrees). Every command here has been run once and returned output. -->

- **Unit**: full suite `pnpm test` · single file `pnpm test <path>.test.ts` · mandatory flags / known phantom failures: never put `--` before the path: pnpm passes the `--` through to Vitest, which then drops the filter and runs the whole suite; `pnpm test` is `vitest run --passWithNoTests`, so a path that matches no file exits 0 with "No test files found": check the run lists your file; bare `pnpm exec vitest` starts watch mode. Always run from the root of the checkout you are editing (inside a worktree, its own root): Vitest excludes `.claude/**` relative to its root, so a run from the primary checkout skips every worktree under `.claude/worktrees/`, while a run from inside a worktree tests that worktree's code normally. Vitest does not support `async` Server Components (Next.js guide): cover those with E2E · skip mechanisms: Vitest `.skip` / `.only` / `.todo` / `.skipIf` / `.runIf` / `.fails`
- **Post-feature gate**: full unit suite, `pnpm test`
- **E2E**: Playwright 1.65 (chromium project only) · single flow `pnpm test:e2e e2e/<journey>.spec.ts` (no `--` before the path: pnpm passes it through and Playwright then drops the filter and runs every flow) · full suite `pnpm test:e2e` · flow naming `e2e/<journey>.spec.ts` (e.g. none yet: no flow exists at install) · skip mechanisms: Playwright `test.skip` / `.only` / `.fixme` / `.fail` (`forbidOnly` is on under `CI`)
- **Real test stack**: `next dev` on port 3000, started by Playwright's `webServer` from this checkout; outside `CI` an already-running server on 3000 is reused · **known infra failures**: the webServer readiness check is a port check (`port: 3000`), not an HTTP one, because `/` answers 404 while `app/` has no pages; another app already on port 3000 is reused silently and the flows run against it; Playwright warns the OS is unsupported and uses its ubuntu24.04 fallback chromium build (`pnpm exec playwright install chromium` if the browser is missing)
- **Duplication scan**: `bash .claude/testing-policy/scan-test-assets.sh --root . --shared test; bash .claude/testing-policy/scan-test-assets.sh --root e2e --flows e2e --shared e2e/pages --shared e2e/data --shared e2e/backend --shared e2e/fixtures` · shared homes per role: the agents' Project map
- **Why the agents run in place**: Playwright's `webServer` serves `next dev` from the primary checkout on port 3000 and reuses it, so flows authored in a worktree would run against the primary checkout's code; a worktree also has no `node_modules` of its own
<!-- testing-policy:end -->
