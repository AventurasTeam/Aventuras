/**
 * The `.avt` file format.
 *
 * This lives here rather than next to the exporter because both the exporter and the importer
 * depend on it, and the importer must not depend on the exporter. `export.ts` re-exports
 * `AventuraExport` so existing importers of the type keep working.
 */

import type {
  Story,
  StoryEntry,
  Character,
  Location,
  Item,
  StoryBeat,
  Chapter,
  Entry,
  CheckpointRecord,
  Branch,
  TimeAnchor,
  WorldStateDelta,
  WorldStateMark,
  WorldStateRecord,
  StyleReview,
  EmbeddedImage,
} from '#lib/types/index.ts'
import type {
  CustomVariableType,
  EnumOption,
  RuntimeEntityType,
  RuntimeVariableType,
} from '#lib/services/packs/types.ts'

/**
 * A pack variable definition as it travels in a `.avt`.
 *
 * Deliberately id-less: `CustomVariable.id` and `packId` are assigned per device, so carrying
 * them off-device would only invite someone to match on them later. Matching is by name.
 */
export interface PackVariableExport {
  variableName: string
  displayName: string
  description?: string
  variableType: CustomVariableType
  isRequired: boolean
  sortOrder: number
  defaultValue?: string
  enumOptions?: EnumOption[]
}

/** A pack runtime-variable definition as it travels in a `.avt`. Id-less, for the same reason. */
export interface PackRuntimeVariableExport {
  entityType: RuntimeEntityType
  variableName: string
  displayName: string
  description?: string
  variableType: RuntimeVariableType
  defaultValue?: string
  minValue?: number
  maxValue?: number
  enumOptions?: EnumOption[]
}

/**
 * What a story file records about the prompt pack it was written with.
 *
 * Enough for a recipient to re-establish the binding — identity, the story's own answers, and
 * the shape of the variables those answers belong to — and deliberately *not* the pack's
 * template content. Templates stay owned by the pack as installed on the device that generates,
 * so receiving a story can never fork the recipient's packs behind their back.
 */
export interface PackBindingExport {
  pack: { name: string; author: string | null }
  /** Written by sync only. */
  packSyncId?: string
  customVariableValues?: Record<string, string>
  variables?: PackVariableExport[]
  runtimeVariables?: PackRuntimeVariableExport[]
}

/** An entry as a file carries it. Files written before v1.11.0 hold its world-state delta. */
export type ExportedStoryEntry = StoryEntry & { worldStateDelta?: WorldStateDelta | null }

export type ExportedCheckpoint = Omit<CheckpointRecord, 'entriesSnapshot'> & {
  entriesSnapshot: ExportedStoryEntry[]
}

export interface AventuraExport {
  version: string
  exportedAt: number
  story: Story
  entries: ExportedStoryEntry[]
  characters: Character[]
  locations: Location[]
  items: Item[]
  storyBeats: StoryBeat[]
  lorebookEntries?: Entry[] // Added in v1.1.0
  // v1.2.0 to v1.11.0 carried a single `styleReviewState`, which import ignores.
  // Note: story.timeTracker added in v1.3.0
  embeddedImages?: EmbeddedImage[] // Added in v1.4.0
  checkpoints?: ExportedCheckpoint[] // Added in v1.6.0
  branches?: Branch[] // Added in v1.6.0
  chapters?: Chapter[] // Added in v1.7.0
  currentBgImage?: string | null // Added in v1.8.0
  packBinding?: PackBindingExport // Added in v1.9.0
  timeAnchors?: TimeAnchor[] // Added in v1.10.0
  worldStateRecords?: WorldStateRecord[] // Added in v1.11.0
  worldStateMarks?: WorldStateMark[] // Added in v1.11.0
  styleReviews?: StyleReview[] // Added in v1.12.0
}

/**
 * Versions the .avt FILE FORMAT. Unrelated to the application version in package.json — the two
 * have always advanced independently.
 *
 * Bump it whenever a field is added to AventuraExport, and add the matching check to
 * `logVersionCompatibilityWarnings`, or files this app writes will be stamped as older than their
 * own contents and warn spuriously on re-import.
 *
 * Version history:
 * - v1.0.0 Initial release
 * - v1.1.0 Added lorebookEntries
 * - v1.2.0 Added styleReviewState
 * - v1.3.0 Added timeTracker to story, entry metadata (timeStart/timeEnd)
 * - v1.4.0 Added embeddedImages (generated images embedded in story entries)
 * - v1.5.0 Added character portraits
 * - v1.6.0 Added checkpoints and branches
 * - v1.7.0 Added chapters (memory system)
 * - v1.8.0 Added currentBgImage (carried on the story record)
 * - v1.9.0 Added packBinding (prompt pack identity, the story's variable answers, and the
 *          pack's variable definitions — never its template content)
 * - v1.10.0 Added timeAnchors (the in-story times the reader asserts entries ended at).
 *          Deliberately absent from `FEATURE_HISTORY`: a story that carries no anchors is the
 *          normal state, not a feature the file lost, so an older file has nothing to warn about.
 * - v1.11.0 Added worldStateRecords (State Tracking's change records, headers and breaks) and
 *          worldStateMarks (where each chapter and checkpoint falls among them).
 *          Absent from `FEATURE_HISTORY` for the same reason: only Labs stories have any.
 * - v1.12.0 Added styleReviews (one per reviewed narration) and dropped styleReviewState.
 *          Absent from `FEATURE_HISTORY`: a story without reviews is normal.
 */
export const EXPORT_FORMAT_VERSION = '1.12.0'

export interface ImportResult {
  success: boolean
  storyId?: string
  error?: string
}

/** The id translation tables built once up front and used by the whole import. */
export interface IdMaps {
  newStoryId: string
  /** Old id -> new id, for entries, world-state entities and chapters. */
  oldToNewId: Map<string, string>
  branchIdMap: Map<string, string>
  checkpointIdMap: Map<string, string>
}
