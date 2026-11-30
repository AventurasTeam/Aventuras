# Memory Probe `structural_floor` source field, `display_name`, and `CAPTURE_VERSION` bump

- **Date:** 2026-11-30
- **Status:** Integrated (2026-11-30)
- **Addresses:**
  [`followups.md → Memory Probe structural_floor source field and CAPTURE_VERSION bump (M7.5)`](../followups.md#data-model),
  [`roadmap.md → M7.5 floor rows can't be grouped by source`](../implementation/roadmap.md#m7--app-settings--diagnostics--onboarding)

## Problem

Today, `StructuralFloorRow` (`lib/db/probe-capture-types.ts:76-80`) stores only
`{ target_kind, target_id, tokens }`. `floorRowsOf`
(`lib/probe/payload.ts:196-247`) flattens all nine distinct arrays on
`StructuralFloor` into that bare triple:

- Six distinct entity floor sources (`sceneEntities`, `currentLocation`,
  `sceneFactions`, `heldItems`, `looseItems`, `alwaysEntities`) all emit
  `target_kind: 'entity'`.
- Two thread floor sources (`activeThreads`, `alwaysThreads`) both emit
  `target_kind: 'thread'`.
- Rows carry no `display_name`, even though `CaptureCandidate` and
  `CaptureKeywordInjection` both snapshot `display_name` at capture time so
  renamed, deleted, or cross-branch rows stay legible without live DB joins.

As a result, [`memory-probe.md → Selected tab`](../ui/screens/memory-probe/memory-probe.md#selected-tab)
cannot split "Active+in-scene entities", "Their factions", "Current location",
"Held and loose items", "Active threads", and `injection_mode='always'` rows
from a stored capture, nor render capture-time names reliably once the branch
mutates.

In addition, `assertCaptureShape` (`lib/probe/validate.ts`) does not currently
validate `structural_floor`, and both M7.3
([`2026-11-28-retrieval-failure-capture-taxonomy.md`](./2026-11-28-retrieval-failure-capture-taxonomy.md))
and M7.5 add required fields to `ProbeCapturePayload` against the current
`CAPTURE_VERSION = 7`.

## Approach chosen

**Probe-side render-aligned tagging in `floorRowsOf` + `assertCaptureShape`
validation + order-independent `CAPTURE_VERSION` bump rule.**

- Keep `buildStructuralFloor` (`lib/retrieval/pools.ts`) untouched so Q2
  digest (`sceneEntityNames`), `generation-context.ts`, and `per-turn.ts` see
  zero churn.
- `floorRowsOf` already receives all nine typed `StructuralFloor` fields plus
  `views` and already runs the `heldLines` / `hereLines` render-parity check
  for in-scene items (`lib/probe/payload.ts:223-227`), so it stamps
  `display_name` and render-aligned `source` directly.
- Owned in `lib/db/probe-capture-types.ts` alongside `DropReason`,
  `CaptureFailureReason`, and `CaptureFailureStage`, keeping `lib/db` as the
  single source of truth for the persisted payload contract.

## 1. Payload schema, tagging, validation, and `CAPTURE_VERSION`

### Types (`lib/db/probe-capture-types.ts`, re-exported from `lib/db/index.ts`)

```ts
export const STRUCTURAL_FLOOR_SOURCES = [
  'scene_entity',
  'current_location',
  'scene_faction',
  'held_item',
  'loose_item',
  'active_thread',
  'always',
] as const
export type StructuralFloorSource = (typeof STRUCTURAL_FLOOR_SOURCES)[number]

export type StructuralFloorRow = {
  target_kind: VecTargetKind
  target_id: string
  display_name: string
  source: StructuralFloorSource
  tokens: number
}
```

- `target_kind` stays `VecTargetKind` for consistency with `CaptureCandidate`
  and `CaptureKeywordInjection`; in production `buildStructuralFloor` seats
  only `'entity' | 'lore' | 'thread'` (`'entity'` for the first five sources,
  `'thread'` for `active_thread`, and `'entity' | 'lore' | 'thread'` for
  `always`).
- `display_name` snapshots `e.name` / `l.title` / `t.title` at capture time
  (matching `CaptureCandidate.display_name` and
  `CaptureKeywordInjection.display_name`), so Selected tab needs no live DB
  lookup to display names and survives renames, deletions, and cross-branch
  inspection.

### Render-aligned tagging in `floorRowsOf` (`lib/probe/payload.ts`)

| `StructuralFloor` field | `target_kind` | `display_name` | `source`                                                                                                                                                               | Notes                                                                                                                                                                                                                                                                  |
| ----------------------- | ------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sceneEntities`         | `'entity'`    | `e.name`       | `'held_item'` if `e.kind === 'item'` and `heldLines(e.id).length > 0`; else `'loose_item'` if `e.kind === 'item'` and `hereLines(e).length > 0`; else `'scene_entity'` | Matches `per-turn.ts:46-49` (which omits held/loose in-scene items from `# In scene`) and `floorRowsOf`'s existing token pricing. Legacy dual held+loose anomaly classifies as `'held_item'` (`heldItems` > `looseItems` precedence) while summing both lines' tokens. |
| `currentLocation`       | `'entity'`    | `e.name`       | `'current_location'`                                                                                                                                                   | Singleton (at most one row).                                                                                                                                                                                                                                           |
| `sceneFactions`         | `'entity'`    | `e.name`       | `'scene_faction'`                                                                                                                                                      | Non-retired factions of active in-scene characters.                                                                                                                                                                                                                    |
| `heldItems`             | `'entity'`    | `e.name`       | `'held_item'`                                                                                                                                                          | Retains existing throw when `heldLines(e.id).length === 0`.                                                                                                                                                                                                            |
| `looseItems`            | `'entity'`    | `e.name`       | `'loose_item'`                                                                                                                                                         | Items lying at `currentLocation` not already seated.                                                                                                                                                                                                                   |
| `activeThreads`         | `'thread'`    | `t.title`      | `'active_thread'`                                                                                                                                                      | `threads.status === 'active'`.                                                                                                                                                                                                                                         |
| `alwaysEntities`        | `'entity'`    | `e.name`       | `'always'`                                                                                                                                                             | `injection_mode === 'always'`, not already seated or ancestor-disabled.                                                                                                                                                                                                |
| `alwaysLore`            | `'lore'`      | `l.title`      | `'always'`                                                                                                                                                             | `injection_mode === 'always'`.                                                                                                                                                                                                                                         |
| `alwaysThreads`         | `'thread'`    | `t.title`      | `'always'`                                                                                                                                                             | `injection_mode === 'always'`, not already seated as active.                                                                                                                                                                                                           |

- Deduplication stays guaranteed by `buildStructuralFloor`'s `seatedIds`: each
  `(target_kind, target_id)` appears at most once in `structural_floor`.
- Failed captures that stop before `floor_queries` (`floor === null`) keep
  `structural_floor: []`.

### Validation (`lib/probe/validate.ts`)

Extend `assertCaptureShape` to validate `payload.structural_floor`:

- `payload.structural_floor` must be an array.
- Each `structural_floor[i]` must be a plain object with:
  - `target_kind`: string
  - `target_id`: string
  - `display_name`: string (empty string allowed, matching `CaptureCandidate`)
  - `source`: string present in `STRUCTURAL_FLOOR_SOURCES`
  - `tokens`: finite number `>= 0`
- Violations throw `CaptureShapeError`, isolating the row into
  `decodeCaptures`'s `corrupt` lane (listed and deletable) instead of silently
  dropping rows from Selected tab totals or producing `NaN`.

### `CAPTURE_VERSION` bump coordination

- `CAPTURE_VERSION` in `lib/db/probe-capture-types.ts` is currently `7`.
- Both M7.3 (failure capture taxonomy: `failure_stage`, `failure_detail`) and
  M7.5 (`structural_floor`: `source`, `display_name`) add required fields to
  `ProbeCapturePayload`. Per
  [`probe.md → There is one capture format`](../memory/probe.md#two-traps-in-re-walking-the-threshold),
  older payloads are refused by `assertCaptureVersion` ahead of
  `assertCaptureShape` and routed to `decodeCaptures`'s `corrupt` lane.
- Because M7.3 and M7.5 can land in either order: **each merged payload-format
  change increments `CAPTURE_VERSION` by 1** (first merged slice bumps
  `7 → 8`, second bumps `8 → 9`; if both land in one PR, they share `7 → 8`).
- Each bump updates the `CAPTURE_VERSION` docblock in
  `lib/db/probe-capture-types.ts`, test fixtures (`lib/probe/compress.test.ts`,
  `lib/probe/payload.test.ts`, `lib/pipeline/definitions/per-turn-retrieval.test.ts`),
  and the hardcoded version check in `e2e/tests/retrieval-q4.spec.ts:130`.
- No SQLite DDL migration is needed (`probe_captures.payload` is a gzipped JSON
  blob), and `replayType` (`lib/probe/replay.ts`) is untouched because it never
  reads `structural_floor`.

## 2. Memory Probe Selected tab & wireframe alignment

### Structural floor groups (`memory-probe.md → Selected tab`)

The Selected tab groups `prompt_buffer_tokens` and `structural_floor` rows in
this fixed order (omitting any `structural_floor` group with zero rows; section
total is `prompt_buffer_tokens + sum(structural_floor[*].tokens)`):

1. **Recent buffer** — sourced from top-level scalar `prompt_buffer_tokens`.
   Single non-expandable row with no deep link; drops `(12 entries)` because
   buffer entry count is deliberately not stored
   ([`probe.md → Prompt buffer cost`](../memory/probe.md#what-gets-captured--light-mode-default)).
2. **Active+in-scene entities** (`source === 'scene_entity'`) — collapsed
   summary shows `display_name` preview + token sum; expanding lists each row
   (`display_name`, `tokens`, deep link to World).
3. **Their factions** (`source === 'scene_faction'`) — collapsed summary shows
   faction names + token sum; expanding lists each row with deep link to World.
4. **Current location** (`source === 'current_location'`) — singleton row
   (`display_name`, `tokens`, deep link to World).
5. **Held and loose items** (`source === 'held_item'` followed by
   `source === 'loose_item'`, preserving capture order within each) — one
   combined group. Collapsed summary shows count with breakdown (e.g.
   `2 held · 1 loose`) + token sum; expanding lists each item with
   `display_name`, a `held` / `loose` tag, `tokens`, and deep link to World.
6. **Active threads** (`source === 'active_thread'`) — collapsed summary shows
   count + titles preview + token sum; expanding lists each thread with deep
   link to Plot.
7. **Always-injected** (`source === 'always'`) — omitted when empty. Collapsed
   summary shows count + token sum; expanding lists each row with
   `display_name`, a kind tag (`entity` / `lore` / `thread` from
   `target_kind`), `tokens`, and deep link to World (`entity` / `lore`) or Plot
   (`thread`).

### Display resilience, keyword injections, and wireframe updates

- **Capture-time names:** Floor rows render `row.display_name` straight from
  the payload; deep links resolve `(branch_id, target_kind, target_id)` at
  click time (flagging/disabling rows deleted since capture).
- **Keyword-injected subsection:** When `keyword_injections` holds seated rows
  (`keywordRetrieval.mode === 'inject'`), Selected tab renders a
  `Keyword-injected` subsection between Structural floor and Retrieved (omitted
  when empty) and includes its tokens in the top total line, matching
  [`probe.md → Keyword injections`](../memory/probe.md#what-gets-captured--light-mode-default).
- **Lower-bound pricing:** Keeps the cross-ref to
  [`entry-card.md → Token panel`](../ui/patterns/entry-card.md#token-panel)
  noting that captured floor tokens exclude piggyback `[id]` affixes and the
  `Places` tree.
- **Wireframe (`memory-probe.html`):** Update the Selected tab's Structural
  floor rows to drop `(12 entries)` and the dead `→` on `Buffer`, show the
  `held · loose` breakdown on `Items`, and add an `Always` row so all seven
  `StructuralFloorSource` values are illustrated with consistent totals.

## Adversarial pass

- **Template-parity check (`lib/prompts/bundled/per-turn.ts:45-50` vs
  `lib/probe/payload.ts:208-227`):** Verified that an in-scene item held by an
  active in-scene character is in `sceneHoldings` (`heldLines.length > 0` →
  `'held_item'`), an unheld in-scene item lying at `currentLocation` hits
  `hereLines` (`hereLines.length > 0` → `'loose_item'`), and an in-scene item
  held by an off-scene character hits neither (`'scene_entity'`, matching
  `payload.test.ts:985`). Non-item entities in `floor.sceneEntities` always
  tag `'scene_entity'`.
- **Corrupt-lane safety (`lib/probe/read.ts:98-117`,
  `lib/probe/validate.ts:71-142`):** Verified `decodeCaptures` isolates every
  `CaptureShapeError` into `corrupt: CorruptCapture[]`, which remains listed
  and deletable. Validating `structural_floor` in `assertCaptureShape` cannot
  trap undeletable rows.
- **Consumer & test impact audit:** Verified every consumer of
  `structural_floor` and `CAPTURE_VERSION`:
  `lib/db/probe-capture-types.ts`, `lib/db/index.ts`, `lib/probe/payload.ts`,
  `lib/probe/validate.ts`, `lib/probe/read.ts`, `lib/probe/compress.test.ts`,
  `lib/probe/payload.test.ts`, `lib/probe/read.test.ts`,
  `lib/pipeline/definitions/per-turn-retrieval.test.ts`, and
  `e2e/tests/retrieval-q4.spec.ts:130`. `lib/probe/replay.ts` and
  `app/dev/probe-captures.tsx` do not read `structural_floor` fields directly.
- **Cross-doc harmonization:** Verified `docs/memory/probe.md:632-635`
  currently pins the M7.3 failure taxonomy bump to literal `7 → 8`. Updating
  both sections of `probe.md` to state the monotonic `+1` bump rule prevents a
  contradiction if M7.5 lands ahead of M7.3 (or if both land sequentially).
  Verified `docs/data-model.md:261` mentions `structural floor` generically and
  requires no edit.
