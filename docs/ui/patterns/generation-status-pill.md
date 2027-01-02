# GenerationStatusPill

Universal in-story top-bar pill (per
[`principles.md → Universal in-story chrome`](../principles.md#universal-in-story-chrome))
that surfaces two distinct states from one slot: **active pipeline
phase** (with click-to-cancel popover) and **sticky memory error**
(tap-to-route). Hides when idle.

The compound consumes the [`Tag`](./chips.md#tag--pill-labeled-content)
primitive directly — no new visual surface; only behavior, priority,
copy mapping, and tier-aware reshape live here. The error variant is
deliberately the same chrome as the active variant with a warning
tone instead of accent + animation.

Used by: every in-story surface — reader-composer, world, plot,
chapter-timeline, story-settings — as universal chrome per
[`principles.md → Universal in-story chrome`](../principles.md#universal-in-story-chrome).
App-level surfaces (story-list, app-settings, vault, diagnostics)
do not render this pill. App Settings and the Diagnostics Hub can open
above a running story, but Back returns to it in one step, and what
App Settings disables there names the run it waits on
([`app-settings.md → During a run`](../screens/app-settings/app-settings.md#during-a-run)).

## Why a compound, not screen-side composition

The pill renders on every in-story top bar (Reader, World, Plot,
Story Settings, Chapter Timeline). Three concerns travel together
and must stay in lockstep across consumers:

- **Priority machine** — `blocking phase > error > background phase >
hidden` (see [Priority resolution](#priority-resolution)). The
  consumer derives both inputs from different sources (pipeline
  orchestrator + memory health observations); the compound owns the
  resolution.
- **Copy mapping** — phase / error enums → user-visible label
  strings. Centralizing here means principle-published copy lives in
  one place; consumers don't reinvent labels and drift apart.
- **Tier-aware reshape** — phone collapses the active variant to
  icon-only per
  [`mobile/touch.md → Status pill on phone`](../foundations/mobile/touch.md#status-pill-on-phone).
  The error variant keeps a text at every width (the error copy is the
  action prompt itself), the short one under 800 px of window width
  ([Tier-aware render](#tier-aware-render)).

## Compound API

```ts
type GenerationPhase =
  | 'reasoning'
  | 'recalling-memory'
  | 'generating-narrative'
  | 'classifying'
  | 'updating-memory'
  | 'closing-chapter'
  | 'regenerating-summary'
  | 'refreshing-suggestions'

// `memory-incomplete` names the observable state, not a cause: the pill fires
// off a non-zero stale-row count, which an available embedder can produce too.
// `swap-paused` is separate because staging CLEARS embedding_stale as it goes,
// so a half-finished swap drives the count toward zero — the story most in need
// of a signal is the one least likely to raise one.
type ErrorState = { code: 'memory-incomplete'; pendingRows: number } | { code: 'swap-paused' }

type GenerationStatusPillProps = {
  activePhase?: GenerationPhase
  // `updating-memory` or `closing-chapter` running as Send's owed work,
  // before the user's turn; ignored for every other phase.
  beforeTurn?: boolean
  error?: ErrorState
  // Absent, the tag renders bare with no popover: the caller omits it
  // while its run can't be cancelled.
  onCancel?: () => void
  onErrorTap: (code: ErrorState['code']) => void
}
```

Both `activePhase` and `error` are caller-derived. The consumer
collapses simultaneous errors to one — `swap-paused` outranks
`memory-incomplete`, because a paused swap drives the stale count
toward zero and would otherwise be hidden by the very signal it
suppresses — and hands the result in. The compound imports no router;
tap-handling is a consumer concern, surfaced via `onErrorTap`.

The reader derives the phase from its run
(`components/reader/generation-phase.ts`): a close, a pass or a summary
regeneration by its kind, a turn by its phase name, exhaustively over
the per-turn phase names, so a phase added to that pipeline fails the
build until it is labelled. A turn phase that is unmapped or not yet
named keeps a generic label, so the pill never blanks mid-run. Story
Settings, World, Plot and Chapter Timeline derive it from the run's
kind alone.
Every in-story top bar renders the pill through `StoryStatusPill`,
which reads the error from one shared hook,
`hooks/use-memory-health.ts`, in a leaf of its own, so the stale
count's per-batch ticks re-render only the pill. The hook observes
`memory-incomplete` from staleness detection per
[`memory/model-management.md → Staleness UI`](../../memory/model-management.md#staleness-ui)
and `swap-paused` from the swap marker.

## Priority resolution

```
if (activePhase is blocking)          → render active variant
else if (error != null)               → render error variant
else if (activePhase != null)         → render active variant  (background phase)
else                                  → return null            (idle-hide)
```

A **blocking** phase is one the user is waiting on, and it also owns the
cancel affordance — replacing it with a warning would take away the only
way to stop a running generation, so it keeps the slot unconditionally.
A **non-blocking** phase would yield to any error: nothing is lost by
waiting for background work, and the error may be the thing waiting on
the user. No v1 phase is non-blocking: the periodic classifier's pass
holds the gate ([below](#memory-phases)), so the user waits on it as on
a turn, and an error it hides, `swap-paused` included, shows again when
it ends. The rule stays for a future background phase.

Deliberately a blocking/non-blocking split rather than a rank on
`ErrorState`. The two resolve identically in every combination except
one — a self-clearing error (`memory-incomplete`)
during a background phase — and that cell is arguably miscast anyway:
"N rows pending" is a drain reporting progress, not a fault. Revisit as
an error-severity axis only if that cell reads wrong in practice.

Returning `null` when both inputs are absent matches
[`principles.md → Universal in-story chrome`](../principles.md#universal-in-story-chrome)'s
"hides when idle." Parent chrome reserves no space but the slot's own 8 px gap;
adjacent chrome shifts into the rest on transitions.

## Copy mapping

The compound owns phase → copy and error → copy:

| Phase                    | Label                                                                            |
| ------------------------ | -------------------------------------------------------------------------------- |
| `reasoning`              | `reasoning…`                                                                     |
| `recalling-memory`       | `recalling memory…`                                                              |
| `generating-narrative`   | `generating narrative…`                                                          |
| `classifying`            | `classifying…`                                                                   |
| `updating-memory`        | `updating memory…`, or `updating memory before your turn…` for Send's owed pass  |
| `closing-chapter`        | `closing chapter…`, or `closing chapter before your turn…` for Send's owed close |
| `regenerating-summary`   | `regenerating summary…`                                                          |
| `refreshing-suggestions` | `refreshing suggestions…`                                                        |

| Error code          | Label                                          | Under 800 px        |
| ------------------- | ---------------------------------------------- | ------------------- |
| `memory-incomplete` | `Memory incomplete — {{count}} row(s) pending` | `Memory incomplete` |
| `swap-paused`       | `Embedder switch paused — waiting on you`      | `Switch paused`     |

The accessible name is the whole label at every tier.

`memory-incomplete` is pluralised (`_one` / `_other`), so the count is
`{{count}}` rather than a named field.

No error code reports the periodic classifier, a chapter close, or a
chapter summary regeneration. A failed pass, close, or summary
regeneration — a
[config pre-flight failure](../../generation-pipeline.md#config-pre-flight-validation)
included — shows as a toast, and as the reader's system entry when a
pass or close fails a Send
([`memory/classifier.md → Failure policy`](../../memory/classifier.md#failure-policy)).

## Active variant

```tsx
<Tag tone="accent" leading={<Spinner size="sm" />} onPress={openPopover}>
  {phaseCopy[activePhase]}
</Tag>
```

Tap opens a `Popover` anchored to the tag. Body is a single button:

- `Cancel generation` — for `reasoning` / `recalling-memory` /
  `generating-narrative` / `classifying`.
- `Cancel chapter close` — for `closing-chapter`.
- `Cancel summary regeneration` — for `regenerating-summary`.
- `Cancel memory update` — for `updating-memory`.
- `Cancel suggestion refresh` — for `refreshing-suggestions`.

Clicking the button fires `onCancel()` and closes the popover.
Esc / outside-tap closes the popover without firing `onCancel`.

### Memory phases

`updating-memory` is the periodic classifier's pass, `closing-chapter`
a chapter close, and `regenerating-summary` a chapter summary
regeneration. All three are blocking: they hold the gate, keep the
accent fill and own the cancel, and the in-story banner shows beside
them
([`principles.md → Edit restrictions during in-flight generation`](../principles.md#edit-restrictions-during-in-flight-generation)).
Cancelling a pass or a close doesn't drop the work: it runs before the
next turn instead, and a toast says so
([`memory/classifier.md → Pipeline framing`](../../memory/classifier.md#pipeline-framing));
cancelling `regenerating-summary` aborts cleanly and defers nothing
([`memory/chapter-close.md → Regenerating a chapter summary`](../../memory/chapter-close.md#regenerating-a-chapter-summary)).
A pass that runs as Send's owed pass, before the turn, reads
`updating memory before your turn…`, and a close Send owes reads
`closing chapter before your turn…`.

`updating-memory` stays a separate phase from `classifying`, which is
the per-turn piggyback fallback: one is the turn's own work, the other
the pass chained after it.

World, Plot and Story Settings resolve it too, not only the reader:
World and Plot while their branch's periodic-classifier run is in
flight, Story Settings while any of the story's is.

Blocking is tracked per phase rather than inferred from a phase having
a cancel label: a blocking phase that is uncancellable for its own
reasons (a committing transaction, say) would otherwise inherit the
wrong priority.

Pill dimensions stay stable — the popover is an overlay, never an
inline expansion. The active label renders regardless of popover
open state.

## Error variant

```tsx
<Tag tone="warning" accessibilityLabel={full} onPress={() => onErrorTap(error.code)}>
  {width < 800 ? short : full}
</Tag>
```

No popover. Tap fires `onErrorTap(error.code)` directly and the
consumer decides what a code is worth routing to. Per
[`reader-composer.md → Persistent state — top-bar status pill error variant`](../screens/reader-composer/reader-composer.md#persistent-state--top-bar-status-pill-error-variant):

| Error code          | Consumer response                 |
| ------------------- | --------------------------------- |
| `memory-incomplete` | Route to Story Settings · Memory. |
| `swap-paused`       | Route to Story Settings · Memory. |

## Tier-aware render

Uses `useTier()` from `hooks/use-tier.ts`.

- **Desktop / tablet** — full text label + leading spinner on
  active; on error the full sentence from 800 px of window width up,
  the short text below. The reader's chips share this bar, and beside
  the sentence (about 250 px) a narrower one has no room for the title.
- **Phone — active variant** — leading spinner only, no children
  label. Tap opens the same Popover content. Pill width is
  icon-sized; phone chrome can't fit the text label.
- **Phone — error variant** — keeps a text, the short one. Error copy
  is the action prompt itself; collapsing it to an icon loses meaning.
  The whole sentence would leave the title no room on a 360 px phone
  and push Actions off the bar.

The pill's slot is the one part of the top bar's right cluster that
shrinks. On phone, an error label the bar has no room for, in a longer
language or at a large font scale, stays on one line and ends in an
ellipsis; the icon actions beside it keep their size and place. On
tablet and desktop the title and the time chip shorten first. The
chapter and branch chips never do, so a label longer still would lie on
them.

Same Popover primitive on every tier — `touch.md` mandates "Popover,
not Sheet" because the content is tiny (single Cancel button) and
fits the ≤ 200 px tiny-popover threshold.

## Local state

None. The active variant's Popover is uncontrolled — the compound
holds a `triggerRef` and calls `triggerRef.current?.close()` after a
cancel rather than mirroring open/closed into React state. The error
variant has no popover at all, and `activePhase` / `error` come from
props on every render.

## Open items

None open.
