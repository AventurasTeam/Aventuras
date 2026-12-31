---
summary: 'PR checks must be independent of each other. GitHub counts a skipped job as passed.'
tags: [build-release]
---

# PR checks are independent of each other

## Context and Problem Statement

A PR should only merge when the checks for docs, migrations, TypeScript and Rust all pass, and one
run should find every failure. How do we arrange the checks so that none of them goes unnoticed
because of how another one went, without setting up the same tools for each?

## Considered Options

- One workflow per kind of check, as before
- One job per check, chained with `needs`
- One job per area, all starting at once, with the checks as steps

## Decision Outcome

Chosen option: "One job per area, all starting at once, with the checks as steps", because steps
share one machine and its setup, and a check that runs whatever happened to the others can't be
skipped by accident.

- **Don't chain checks with `needs`.** Every job sets its tools up again, and a job skipped because
  an earlier one failed reports success, so a required check could pass without running.
- **Every required job runs on every PR.** A workflow skipped by a path filter never reports, and
  the PR waits for it forever. A job that may have nothing to do decides that in a step, and runs
  its checks when it can't tell.
- **A failed check doesn't stop the ones after it.** Nobody should need several rounds of CI to find
  everything that's wrong. A check's `if` asks that the run wasn't cancelled and that its setup step
  worked, and never whether an earlier check passed.
- **The order is only for speed.** Checks run side by side in `parallel` groups, with the quick ones
  first so their results show early. Change it freely.
- **`checks.yml` is the only list of checks.** `npm run preflight` reads it to run the same checks
  locally, so each check is one plain command. `scripts/preflight.test.ts` fails when a step isn't
  one and isn't known to be setup. The actions lockfile check is the exception: it's about code from
  outside this repository, so only CI runs it. Preflight skips the tests for `scripts/` when the
  branch changes nothing they cover. CI always runs them.
- The Rust job also runs on `master`, on every push and weekly, because only a cache saved there can
  be restored by every PR.

### Consequences

- Good, because the quick checks report first, and `--no-verify` can't get past a required check.
- Good, because one run, in CI or locally, shows every failure.
- Bad, because a job only turns red on the PR once all its checks are done. Until then a failure
  shows on the job's own page.
- Bad, because one mistake can fail several checks. Code that doesn't compile fails Clippy and the
  tests.
