# Aventuras — internal documentation

How the app is put together and why it is put together that way. The user-facing page is
the [repository README](../README.md); this is for whoever is changing the code.

These documents carry the reasoning that does not fit in a comment: the measured numbers,
the failure a design exists to prevent, the two things that must stay in step. Code
comments stay short and say only what the next reader cannot infer — see
[CLAUDE.md](../CLAUDE.md).

## Architecture

| Document                                                    | Read it before touching                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [overview.md](architecture/overview.md)                     | the repository layout, `StoryEntry`/branches/chapters/world state, the generation pipeline, or the side panels and their swipe gestures |
| [context-injection.md](architecture/context-injection.md)   | `services/ai/retrieval/`, `WorldStateInjector`, the three tiers, stickiness, agentic or static memory retrieval                         |
| [lore-management.md](architecture/lore-management.md)       | `services/ai/lorebook/`, `services/duplicates/`, `LoreManagementCoordinator`, the duplicates window                                     |
| [prompts.md](architecture/prompts.md)                       | anything under `services/prompts/templates/`, prompt packs, or the order blocks are assembled in                                        |
| [ai-services.md](architecture/ai-services.md)               | adding a `ServiceId`, agent profiles, reasoning effort, or a default in `ai/core/defaults.ts`                                           |
| [persistence.md](architecture/persistence.md)               | SQLite, a new migration, `src-tauri/src/`, or the shape of the settings blob                                                            |
| [dialogue-and-tts.md](architecture/dialogue-and-tts.md)     | `utils/dialogue.ts`, dialogue highlighting, or the TTS pipeline                                                                         |
| [story-time.md](architecture/story-time.md)                 | `services/storyTime/`, time anchors, timeline anomalies, reconciliation, or a new story's starting time                                 |
| [exchange-format.md](architecture/exchange-format.md)       | `services/exchange/`, exporting or importing a vault character, scenario or lorebook, the Aventura JSON format                          |
| [state-tracking.md](architecture/state-tracking.md)         | `services/stateTracking/`, `rollbackService`, the store's write methods, checkpoints at past entries, the Labs State Tracking switch    |
| [narration-cleaning.md](architecture/narration-cleaning.md) | `utils/narrationClean.ts`, or sending story entries to a model that should not read `<pic>` tags, HTML or layout markup                 |
| [dnd-mode.md](architecture/dnd-mode.md)                     | `services/rules/`, a rules module, the adjudicator, or DnD stats on a character                                                         |

## Development

| Document                                                                 | Read it before                                                                                              |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| [testing.md](development/testing.md)                                     | writing a test — the suite has real constraints on what it can import                                       |
| [release.md](development/release.md)                                     | cutting a release, or changing the updater, CI or the build scripts                                         |
| [ci-caching.md](development/ci-caching.md)                               | changing a CI cache key, what a cache stores, or the Android targets                                        |
| [ios-build-target.md](development/ios-build-target.md)                   | the iOS build target, the unsigned `.ipa` pipeline, or `gen/apple`                                          |
| [ios-background-generation.md](development/ios-background-generation.md) | keeping a generation running while the app is in the background on iOS, or the `generation` plugin          |
| [platform-support.md](development/platform-support.md)                   | using a new JS, CSS or Web API, or changing the bundle targets or minimum OS versions                       |
| [shadcn-svelte.md](development/shadcn-svelte.md)                         | regenerating `components/ui/` or bringing back the shadcn-svelte generator                                  |
| [ui-components.md](development/ui-components.md)                         | building a modal, a confirmation, or a control in a feature colour — the catalog of components to reach for |

## Keeping them true

If a change alters behaviour a document describes, update the document in the same commit.
A document nobody trusts costs more than no document: the numbers in these files were
measured, and a stale one is read as a measurement.
