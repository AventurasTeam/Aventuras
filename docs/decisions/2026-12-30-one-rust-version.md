---
summary: 'Pin one Rust version for the whole repository, used by every developer, build and check.'
tags: [build-release]
---

# One pinned Rust version for the whole repository

## Context and Problem Statement

Clippy ran on a pinned version, written in a workflow and twice in `package.json`, while builds and
rustfmt followed the latest stable. The copies had to be bumped by hand together, and Dependabot
couldn't do it: it read the branches of `dtolnay/rust-toolchain` as releases and offered a Rust that
doesn't exist. How do we keep one version everywhere and still move it soon after a release?

## Considered Options

- Keep Clippy's pin in three places, and let the rest follow the latest stable
- Follow the latest stable everywhere
- Pin every Cargo call in `rust-toolchain.toml`

## Decision Outcome

Chosen option: "Pin every Cargo call in `rust-toolchain.toml`", because rustup applies it to every
Cargo call in the repository, on every machine, and Dependabot can read it.

- The file names a full version. `stable` means whatever a machine last updated to, so the same
  commit could pass locally and fail in CI.
- Workflows install Rust with `.github/actions/setup-rust`. `dtolnay/rust-toolchain` ignores the
  file.
- The file lists no targets, because every developer would download all of them. A workflow passes
  the ones it needs to the action.
- Dependabot looks for a new version weekly, on Mondays. It skips one until 3 days after its
  release, and Rust releases on Thursdays. Changing the version by hand is fine too, for a fix that
  can't wait or along with other dependency updates.
- Run `ci.yml` by hand on a bump's branch before merging it, because no PR check builds the app for
  release.

### Consequences

- Good, because an old commit builds with the compiler it shipped with.
- Good, because a new stable's lints show up on the bump's PR and not on an unrelated one.
- Bad, because every bump starts all the Rust caches cold. A point release that fixes nothing we use
  can be skipped by closing its PR.
