---
summary:
  "Create releases only with the Create Release workflow, and let nothing else bypass the
  repository's rulesets."
tags: [build-release]
---

# Releases run in GitHub Actions, and everything else follows the rulesets

## Context and Problem Statement

A release bumps the version in several files, and the commit that does it should be on `master` and
carry the release tag. Every other change should follow the repository's rulesets, however strict or
loose they are. Anyone with write access should be able to do both without waiting for someone else.

`scripts/release.js` already makes that commit and tag, but it pushed them from the releaser's own
machine, so `master` had to accept direct pushes from people. GitHub can't tell a release push from
any other push by the same person. How do we keep the release commit and block the other pushes?

## Considered Options

- Leave `master` open to direct pushes
- Let a team of releasers bypass the rules, with a pre-push hook to catch accidents
- Release from a workflow, and let only its GitHub App bypass the rules
- Bump the version in a PR, then tag the squashed commit

## Decision Outcome

Chosen option: "Release from a workflow, and let only its GitHub App bypass the rules", because then
no person needs to push to `master`, and a release is still one step for anyone with write access.

These are the repository settings that enforce it today. They can get stricter or looser, as long as
only the release app can bypass them:

- Merge commits and rebase merges are turned off, so a PR can only be squashed.
- A ruleset with no bypass blocks force pushes to `master` and its deletion, and requires linear
  history.
- A second `master` ruleset requires a PR with passing checks and allows only squash merges. It
  needs no approvals, so people merge their own PRs. Only the release app bypasses it.
- A tag ruleset restricts creating, updating and deleting the tags of versions released from
  `master`, currently `v0.7.*`, `v0.8.*` and `v0.9.*`. Only the release app bypasses it.
- The release app is installed on this repository only, with write access to its contents and
  nothing else.
- The `release` environment only runs from `master` and has no required reviewers. It holds the
  app's client ID in the variable `RELEASE_APP_CLIENT_ID` and its private key in the secret
  `RELEASE_APP_PRIVATE_KEY`.

Rules for changing any of this:

- Don't add people, teams or roles to a bypass list. In an emergency, such as a release that has to
  go out while Actions is down, an admin turns off the rulesets in the way and turns them back on
  afterwards.
- Don't push the release with `GITHUB_TOKEN`. GitHub starts no workflow for a tag pushed with it, so
  nothing would build.
- Keep the app's key in the `release` environment, not in the repository's secrets. A workflow on
  any branch can read those.

### Consequences

- Good, because an accidental push to `master` is rejected, whoever makes it.
- Good, because a release no longer depends on the state of someone's checkout.
- Bad, because there is an app and a private key to look after.
- Bad, because `scripts/release.js` can't push from a local checkout anymore. It fails and undoes
  its own commit and tag. `--dry-run` still works.
- Bad, because an owner or admin can still change the settings. That's an accepted risk: the rules
  are there to prevent mistakes.

## Pros and Cons of the Options

### Let a team of releasers bypass the rules

- Bad, because everyone on the team could still push anything to `master`, and `--no-verify` skips
  the hook.

### Bump the version in a PR, then tag the squashed commit

- Good, because nothing has to bypass the `master` rules.
- Bad, because a release takes two steps, and the tag has to land on the bump commit even if another
  PR merges first.

## More Information

GitHub's documentation on
[rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets),
[environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
and
[what `GITHUB_TOKEN` can trigger](https://docs.github.com/en/actions/concepts/security/github_token).
