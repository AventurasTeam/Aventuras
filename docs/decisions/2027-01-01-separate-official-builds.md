---
summary: 'Separate official builds from dev and homemade builds.'
tags: [build-release]
---

# Official builds are separate from dev and homemade ones

## Context and Problem Statement

Every build had the same identifier, and the data folder follows the identifier. Running a dev build
opened the developer's real database and applied migrations that no release had yet. The installed
app couldn't open that database afterwards, and migrations don't go back down. How do we keep dev
builds away from real stories?

## Considered Options

- Keep one identifier for every build
- Add `.dev` to the identifier in Rust when a debug or dev build starts
- Put the dev identifier in its own config file, passed with `--config`
- Put the dev identifier in `tauri.conf.json`, and the real one in the config official builds use

## Decision Outcome

Chosen option: "Put the dev identifier in `tauri.conf.json`, and the real one in the config official
builds use", because forgetting the config then gives you the dev data, not your real stories.

- `tauri.release.conf.json` has the real name and identifier. Every official build passes it with
  `--config`.
- A plain `tauri build` counts as homemade. It gets the dev name and data, so it stays out of an
  official build's way unless someone asks for the real ones.
- CI builds from `master` are semi-official. They have the real identifier, so they open real
  stories and can apply migrations that no release has yet. We try to keep `master` ready to
  release, but anyone who installs one is on their own and
  [can only go forward](2026-12-04-no-downgrades.md).
- CI builds from any other branch are "Aventuras CI", with their own identifier. They can have
  migrations that never reach `master`, so they must not open real stories. All of them share one
  data folder, so going from one branch to another can mean clearing it.
- The name differs too, because the Windows installer uses it for the install folder and the
  uninstall entry.
- Only official builds and CI builds from `master` look for updates. Installing one over any other
  build would open a different data folder, and the stories would seem to be gone. A `master` build
  isn't offered the release its version starts with, because that release can be older than the
  build.
- Android has the real identifier in `tauri.android.conf.json`, because the CLI needs it to match
  the Kotlin source folder. Gradle adds `.dev` to it, and `build-android.yml` takes that off, or
  makes it `.ci` for a branch. The app itself always sees the real identifier, so the updater goes
  by the name instead.

### Consequences

- Good, because a dev build can't migrate the real database.
- Good, because an iOS dev build has its own bundle id, so it can sit beside the real app.
- Bad, because an official build made without the release settings opens with no stories.
- Bad, because the `.deb` and `.rpm` of a homemade or branch CI build can't sit beside the real
  app's. They all install `/usr/bin/aventura`.
- Bad, because a dev build starts empty. Using real stories in it means copying them over.

## Pros and Cons of the Options

### Add `.dev` in Rust at startup

- Good, because it applies however the app is launched, `tauri dev --release` included.
- Bad, because it only moves the data. An iOS dev build would still replace the installed app, and
  it did nothing for Android's database.
- Bad, because a plain `tauri build` would still open the real stories.

### Put the dev identifier in its own config file

- Bad, because Tauri only loads the per-platform config files by itself. Forgetting `--config` once
  would migrate the real database.
