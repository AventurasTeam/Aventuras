import type { RetrievalSnapshot } from '#lib/services/ai/retrieval/retrievalSnapshot.ts'
import type { ImageOutputFormat } from '#lib/utils/imageOutput.ts'
// Core entity types for Aventura
export type StoryMode = 'adventure' | 'creative-writing'
export type POV = 'first' | 'second' | 'third'
export type Tense = 'past' | 'present'

// Visual descriptors for character appearance (used for image generation)
export interface VisualDescriptors {
  face?: string // Skin tone, facial features, expression, age indicators
  hair?: string // Color, length, style, texture
  eyes?: string // Color, shape, notable features
  build?: string // Height, body type, posture
  clothing?: string // Full outfit description
  accessories?: string // Jewelry, weapons, bags, distinctive items
  distinguishing?: string // Scars, tattoos, birthmarks
}

// Time tracking for story progression
export interface TimeTracker {
  years: number
  days: number
  hours: number
  minutes: number
}

/**
 * An in-story time the reader asserts an entry ended at.
 *
 * Every other timestamp is derived from the classifier's time progression; this is the only
 * record of what the reader knows. See docs/architecture/story-time.md.
 */
export interface TimeAnchor {
  id: string
  storyId: string
  entryId: string
  assertedTime: TimeTracker
  note: string | null
  createdAt: number
}

export interface Story {
  id: string
  title: string
  description: string | null
  genre: string | null
  templateId: string | null
  mode: StoryMode
  createdAt: number
  updatedAt: number
  settings: StorySettings | null
  memoryConfig: MemoryConfig | null
  retryState: PersistentRetryState | null
  timeTracker: TimeTracker | null
  currentBranchId: string | null // Active branch (null = main branch for legacy stories)
  currentBgImage: string | null
}

// Persistent retry state - lightweight version saved to database
export type ActionInputType = 'do' | 'say' | 'think' | 'story' | 'free'

export interface PersistentRetryState {
  timestamp: number
  // The next entry position before user action was added (max position + 1)
  // On retry, delete entries from this position onward
  entryCountBeforeAction: number
  // The user's input data
  userActionContent: string
  rawInput: string
  actionType: ActionInputType
  wasRawActionChoice: boolean
  // Entity IDs that existed before the action - on restore, delete any not in these lists
  characterIds: string[]
  locationIds: string[]
  itemIds: string[]
  storyBeatIds: string[]
  embeddedImageIds?: string[] // Added in v1.4.0 for image generation
  characterSnapshots?: PersistentCharacterSnapshot[] // Added in v1.4.1 for retry state restoration
  // Story time snapshot captured before the user action (optional for backwards compatibility)
  timeTracker?: TimeTracker | null
  // Lorebook activation data for stickiness preservation (optional for backwards compatibility)
  activationData?: Record<string, number>
  storyPosition?: number
  // The branch the generation was bound to. Absent in state written before it was recorded;
  // such state cannot be attributed to a branch and is discarded rather than guessed at.
  branchId?: string | null
  // Taken while State Tracking was on: a retry rewinds through the records.
  throughRecords?: boolean
}

export interface PersistentCharacterSnapshot {
  id: string
  /** Left as they are by a restore when the snapshot does not hold them. */
  name?: string
  description?: string | null
  traits: string[]
  status: 'active' | 'inactive' | 'deceased'
  relationship: string | null
  visualDescriptors: VisualDescriptors
  portrait: string | null // Data URL (data:image/...) or legacy base64
  /** The translations of the text above, so a restore can put them back with it. */
  translations?: Partial<
    Pick<
      Character,
      | 'translatedName'
      | 'translatedDescription'
      | 'translatedRelationship'
      | 'translatedTraits'
      | 'translatedVisualDescriptors'
    >
  >
}

export interface PersistentPhraseAnalysis {
  phrase: string
  frequency: number
  /** What is wrong; empty in reviews stored before it was asked for. */
  issue: string
  /** What to write instead; empty in reviews stored before it was asked for. */
  fix: string
  alternatives: string[]
}

/** One Style Reviewer run, stored on the newest narration it read and deleted with it. */
export type StyleReview = {
  id: string
  storyId: string
  entryId: string
  overallAssessment: string
  reviewedEntryCount: number
  createdAt: number
} & ({ phrases: PersistentPhraseAnalysis[]; failure: null } | { phrases: null; failure: string })

/** A review the narrator can be given: one that did not fail. */
export type StyleGuidance = Extract<StyleReview, { failure: null }>

/** The style review a narration was generated with; `unused` when the story's prompts read none. */
export type StyleReviewUsed =
  | { status: 'off' }
  | { status: 'unused' }
  | { status: 'none' }
  | { status: 'applied'; reviewId: string }

/** Level of detail requested for chapter summaries. */
export type SummaryDetail = 'concise' | 'auto' | 'precise'

export interface MemoryConfig {
  tokenThreshold: number // Token count before triggering summarization (default: 16000)
  chapterBuffer: number // Recent messages protected from chapter end (default: 10)
  autoSummarize: boolean // Enable auto-summarization
  enableRetrieval: boolean // Enable memory retrieval
  maxChaptersPerRetrieval: number // Max chapters to retrieve per query
  summaryDetail?: SummaryDetail // Detail level for chapter summaries (default: 'auto')
}

/**
 * Target narration length for a turn. Reaches the templates as `targetResponseLength`; the
 * pack's narrator templates decide what each length asks for.
 */
export type TargetLength = 'short' | 'medium' | 'long' | 'dynamic'

/**
 * How much of the narrator's role and the agency rules the turn message repeats ahead of the
 * story content. The pack's narrator templates decide what each level says.
 */
export type NarratorReinforcement = 'full' | 'minimal' | 'none'

/** How a story generates images: not at all, on the model's initiative, or embedded in the prose. */
export type ImageGenerationMode = 'none' | 'agentic' | 'inline'

export interface StorySettings {
  model?: string
  temperature?: number
  maxTokens?: number
  pov?: POV
  tense?: Tense
  tone?: string
  themes?: string[]
  visualProseMode?: boolean // Enable HTML/CSS visual output mode
  imageGenerationMode?: ImageGenerationMode
  backgroundImagesEnabled?: boolean
  referenceMode?: boolean
  targetLength?: TargetLength
  narratorReinforcement?: NarratorReinforcement
  customSystemPrompt?: string // Per-story Liquid template override; bypasses pack template when set
  genreColor?: string // Library badge colour: a key of GENRE_COLORS; absent = colour by genre name
}

/** The fields a story's library card edits. */
export interface StoryDetails {
  title: string
  genre: string | null
  description: string | null
  genreColor: string | null
  pov: POV
  tense: Tense
}

export interface StoryEntry {
  id: string
  storyId: string
  type: 'user_action' | 'narration' | 'system'
  content: string
  parentId: string | null
  position: number
  createdAt: number
  metadata: EntryMetadata | null
  branchId: string | null // Branch this entry belongs to (null = main branch for legacy)
  reasoning?: string // Chain of thought, persisted (see migration 019_entry_reasoning)
  // Translation fields
  translatedContent?: string | null // Translated text for display
  translationLanguage?: string | null // Language code of translation
  originalInput?: string | null // Original user input before translation (for user_action type)
  // Persisted action suggestions/choices for time-travel restore
  suggestedActions?: string | null // JSON blob: ActionChoice[] or Suggestion[] depending on story mode
}

export interface EntryMetadata {
  tokenCount?: number
  model?: string // Model that generated this entry (narration only)
  profileId?: string // API profile id used for generation
  profileName?: string // API profile name at generation time (for display)
  reasoningEffort?: ReasoningEffort // Thinking effort used for generation
  temperature?: number // Sampling temperature used for generation
  generationTime?: number // Wall-clock generation duration in ms (narration only)
  source?: string
  // Story time tracking - captures in-story time at entry creation and after classification
  timeStart?: TimeTracker // Story time when this entry began
  timeEnd?: TimeTracker // Story time after classification applied time progression
  // Translation fields (for backwards compatibility, also stored in columns)
  originalInput?: string // For translateInput: original user text before translation to English
  /** What retrieval put in the prompt for this turn. Diagnostic only — nothing reads it back. */
  retrievalSnapshot?: RetrievalSnapshot
  /**
   * What the narrator got from the Style Reviewer for this turn. Diagnostic only, recorded because
   * the switch and the expiry settings can change after the turn.
   */
  styleReviewUsed?: StyleReviewUsed
}

export interface Character {
  id: string
  storyId: string
  name: string
  description: string | null
  relationship: string | null
  traits: string[]
  visualDescriptors: VisualDescriptors // Visual appearance details for image generation
  portrait: string | null // Data URL (data:image/...) for reference in image generation
  status: 'active' | 'inactive' | 'deceased'
  metadata: Record<string, unknown> | null
  branchId: string | null // Branch this character belongs to (null = main/inherited)
  overridesId?: string | null // COW: ID of the parent entity this row overrides (null = original)
  deleted?: boolean // COD: tombstone — entity is deleted on this branch (COW only)
  // Translation fields
  translatedName?: string | null
  translatedDescription?: string | null
  translatedRelationship?: string | null
  translatedTraits?: string[] | null
  translatedVisualDescriptors?: VisualDescriptors | null
  translationLanguage?: string | null
}

// ===== Character Vault Types =====

export type VaultCharacterSource = 'manual' | 'import' | 'story'

/**
 * A reusable character template stored in the global vault.
 * Characters are copied to stories, not linked.
 */
export interface VaultCharacter {
  id: string
  name: string
  description: string | null

  // Common fields (same as Character)
  traits: string[]
  visualDescriptors: VisualDescriptors
  portrait: string | null // Data URL

  // Organization
  tags: string[]
  favorite: boolean

  // Provenance
  source: VaultCharacterSource
  originalStoryId: string | null // If saved from a story
  metadata: Record<string, unknown> | null

  createdAt: number
  updatedAt: number
}

// ===== Lorebook Vault Types =====

export type VaultLorebookSource = 'import' | 'story' | 'manual'

export interface VaultLorebookMetadata {
  format: 'aventura' | 'sillytavern' | 'unknown'
  totalEntries: number
  entryBreakdown: Record<EntryType, number>
  [key: string]: unknown
}

/**
 * A reusable lorebook stored in the global vault.
 * Contains processed ImportedEntry[] that can be copied to stories.
 */
export interface VaultLorebook {
  id: string
  name: string
  description: string | null

  // Processed entries (from LorebookImportResult)
  entries: VaultLorebookEntry[]

  // Organization
  tags: string[]
  favorite: boolean

  // Provenance
  source: VaultLorebookSource
  originalFilename: string | null
  originalStoryId: string | null

  // Metadata
  metadata: VaultLorebookMetadata | null

  createdAt: number
  updatedAt: number
}

/**
 * A lorebook entry stored in the vault.
 * Similar to ImportedEntry but without originalData for cleaner storage.
 */
export interface VaultLorebookEntry {
  name: string
  type: EntryType
  description: string
  keywords: string[]
  aliases: string[]
  injectionMode: EntryInjectionMode
  priority: number
}

// ===== Scenario Vault Types =====

export type VaultScenarioSource = 'import' | 'wizard' | 'manual'

export interface VaultScenarioNpc {
  name: string
  role: string
  description: string
  relationship: string
  traits: string[]
}

export interface VaultScenarioMetadata {
  cardVersion?: string
  sourceUrl?: string
  importing?: boolean
  hasFirstMessage?: boolean
  alternateGreetingsCount?: number
  npcCount?: number
  linkedLorebookId?: string // ID of auto-imported lorebook from embedded character_book
  [key: string]: unknown
}

/**
 * A reusable scenario stored in the global vault.
 * Contains setting, NPCs, and opening scene data extracted from character cards.
 */
export interface VaultScenario {
  id: string
  name: string
  description: string | null // Summary/preview of the scenario

  // Core content (from CardImportResult)
  settingSeed: string
  npcs: VaultScenarioNpc[]
  primaryCharacterName: string

  // Opening scene data
  firstMessage: string | null
  alternateGreetings: string[]
  /** The in-story time a story created from this scenario starts at. Absent or null: no view. */
  startingTime?: TimeTracker | null

  // Organization
  tags: string[]
  favorite: boolean

  // Provenance
  source: VaultScenarioSource
  originalFilename: string | null

  // Metadata
  metadata: VaultScenarioMetadata | null

  createdAt: number
  updatedAt: number
}

export interface Location {
  id: string
  storyId: string
  name: string
  description: string | null
  visited: boolean
  current: boolean
  connections: string[]
  metadata: Record<string, unknown> | null
  branchId: string | null // Branch this location belongs to (null = main/inherited)
  overridesId?: string | null // COW: ID of the parent entity this row overrides (null = original)
  deleted?: boolean // COD: tombstone — entity is deleted on this branch (COW only)
  // Translation fields
  translatedName?: string | null
  translatedDescription?: string | null
  translationLanguage?: string | null
}

export interface Item {
  id: string
  storyId: string
  name: string
  description: string | null
  quantity: number
  equipped: boolean
  location: string
  metadata: Record<string, unknown> | null
  branchId: string | null // Branch this item belongs to (null = main/inherited)
  overridesId?: string | null // COW: ID of the parent entity this row overrides (null = original)
  deleted?: boolean // COD: tombstone — entity is deleted on this branch (COW only)
  // Translation fields
  translatedName?: string | null
  translatedDescription?: string | null
  translationLanguage?: string | null
}

export interface StoryBeat {
  id: string
  storyId: string
  title: string
  description: string | null
  type: 'milestone' | 'quest' | 'revelation' | 'event' | 'plot_point'
  status: 'pending' | 'active' | 'completed' | 'failed'
  triggeredAt: number | null
  resolvedAt?: number | null
  metadata: Record<string, unknown> | null
  branchId: string | null // Branch this beat belongs to (null = main/inherited)
  overridesId?: string | null // COW: ID of the parent entity this row overrides (null = original)
  deleted?: boolean // COD: tombstone — entity is deleted on this branch (COW only)
  // Translation fields
  translatedTitle?: string | null
  translatedDescription?: string | null
  translationLanguage?: string | null
}

export interface TemplateInitialState {
  protagonist?: Partial<Character>
  startingLocation?: Partial<Location>
  /** The in-story time a story created from it starts at. */
  startingTime?: TimeTracker
}

// Chapter for memory system
export interface Chapter {
  id: string
  storyId: string
  number: number
  title: string | null

  // Boundaries
  startEntryId: string
  endEntryId: string
  entryCount: number

  // Content
  summary: string

  // Story time span covered by this chapter
  startTime: TimeTracker | null
  endTime: TimeTracker | null

  // Retrieval optimization metadata
  keywords: string[]
  characters: string[] // Character names mentioned
  locations: string[] // Location names mentioned
  plotThreads: string[]
  emotionalTone: string | null

  branchId: string | null // Branch this chapter belongs to (null = main branch for legacy)

  createdAt: number
}

// Everything a checkpoint carries in both shapes below: identity, snapshot boundaries, and the
// world state a branch created from it is seeded with.
interface CheckpointBase {
  id: string
  storyId: string
  name: string

  // Snapshot boundaries
  lastEntryId: string
  lastEntryPreview: string | null
  entryCount: number

  // Deep copy of state
  charactersSnapshot: Character[]
  locationsSnapshot: Location[]
  itemsSnapshot: Item[]
  storyBeatsSnapshot: StoryBeat[]
  chaptersSnapshot: Chapter[]
  // Optional: undefined means "preserve current time" on restore (for backward compatibility)
  timeTrackerSnapshot?: TimeTracker | null
  // Optional: undefined means "preserve current lorebook" on restore (for backward compatibility)
  lorebookEntriesSnapshot?: Entry[]

  createdAt: number
}

// The whole persisted row: what is written, exported, synced and imported.
export interface CheckpointRecord extends CheckpointBase {
  entriesSnapshot: StoryEntry[]
}

/**
 * A checkpoint as the store holds it, which is every checkpoint in the open story for the whole
 * session. `entriesSnapshot` is left on disk: it copies the story up to that point, so the
 * checkpoints of one story outweigh the story itself several times over, and the only thing read
 * from it is the anchoring entry's branch — which `branchId` now carries instead.
 */
export interface Checkpoint extends CheckpointBase {
  /** Branch of the anchoring entry; null means main. Meaningless while `anchored` is false. */
  branchId: string | null
  /** Whether `lastEntryId` still resolves to an entry. False makes the checkpoint orphaned. */
  anchored: boolean
}

// Branch for story branching/alternate timeline support
export interface Branch {
  id: string
  storyId: string
  name: string
  parentBranchId: string | null // NULL for main branch
  forkEntryId: string // Entry where this branch diverges from parent
  checkpointId: string | null // Checkpoint for world state restoration
  createdAt: number
  snapshotComplete?: boolean // When true, branch has its own complete entity set (no lineage resolution needed)
}

// ===== Entry/Lorebook System (per design doc section 3.2) =====

export type EntryType = 'character' | 'location' | 'item' | 'faction' | 'concept' | 'event'
export type EntryInjectionMode = 'always' | 'keyword' | 'never'
export type EntryCreator = 'user' | 'ai' | 'import'

/**
 * Entry - Unified lorebook and tracker system.
 * Combines static descriptions with dynamic state tracking.
 * Per design doc section 3.2.1
 */
export interface Entry {
  id: string
  storyId: string
  name: string
  type: EntryType

  // Static content
  description: string
  hiddenInfo: string | null // Info protagonist doesn't know yet
  aliases: string[]

  // Dynamic state (type-specific)
  state: EntryState

  // Mode-specific state (optional)
  adventureState: AdventureEntryState | null
  creativeState: CreativeEntryState | null

  // Injection rules
  injection: EntryInjection

  // Metadata
  createdBy: EntryCreator
  createdAt: number
  updatedAt: number

  // Lore management settings
  loreManagementBlacklisted: boolean // If true, hidden from AI lore management

  // Branch support
  branchId: string | null // Branch this entry belongs to (null = main/inherited)
  overridesId?: string | null // COW: ID of the parent entity this row overrides (null = original)
  deleted?: boolean // COD: tombstone — entity is deleted on this branch (COW only)
}

export interface EntryInjection {
  mode: EntryInjectionMode
  keywords: string[]
  priority: number // Higher = inject first
}

// Base entry state (common fields)
export interface BaseEntryState {
  type: EntryType
}

// Character-specific state (per design doc section 3.2.2)
export interface CharacterEntryState extends BaseEntryState {
  type: 'character'
  isPresent: boolean
  lastSeenLocation: string | null
  currentDisposition: string | null
  relationship: {
    level: number // -100 to 100
    status: string
    history: RelationshipChange[]
  }
  knownFacts: string[]
  revealedSecrets: string[]
}

export interface RelationshipChange {
  description: string
  entryId: string
  timestamp: number
}

// Location-specific state
export interface LocationEntryState extends BaseEntryState {
  type: 'location'
  isCurrentLocation: boolean
  visitCount: number
  changes: { description: string; entryId: string }[]
  presentCharacters: string[] // Entry IDs
  presentItems: string[] // Entry IDs
}

// Item-specific state
export interface ItemEntryState extends BaseEntryState {
  type: 'item'
  inInventory: boolean
  currentLocation: string | null // Entry ID or 'inventory'
  condition: string | null
  uses: { action: string; result: string; entryId: string }[]
}

// Faction-specific state
export interface FactionEntryState extends BaseEntryState {
  type: 'faction'
  playerStanding: number // -100 to 100
  status: 'allied' | 'neutral' | 'hostile' | 'unknown'
  knownMembers: string[] // Entry IDs of known members
}

// Concept-specific state (lore concepts, magic systems, etc.)
export interface ConceptEntryState extends BaseEntryState {
  type: 'concept'
  revealed: boolean
  comprehensionLevel: 'unknown' | 'basic' | 'intermediate' | 'advanced'
  relatedEntries: string[] // Entry IDs
}

// Event-specific state
export interface EventEntryState extends BaseEntryState {
  type: 'event'
  occurred: boolean
  occurredAt: number | null
  witnesses: string[] // Entry IDs
  consequences: string[]
}

export type EntryState =
  | CharacterEntryState
  | LocationEntryState
  | ItemEntryState
  | FactionEntryState
  | ConceptEntryState
  | EventEntryState

// Adventure mode specific state
export interface AdventureEntryState {
  discovered: boolean
  interactedWith: boolean
  notes: string[] // Player notes
}

// Creative writing mode specific state
export interface CreativeEntryState {
  arc: {
    want: string | null // External goal (for characters)
    need: string | null // Internal growth
    flaw: string | null // What holds them back
    currentState: string | null
  } | null
  thematicRole: string | null
  symbolism: string | null
}

// Entry preview for listings (lighter than full Entry)
export interface EntryPreview {
  id: string
  name: string
  type: EntryType
  description: string
  aliases: string[]
}

// ===== Lore Management System (per design doc section 3.4) =====

export type LoreChangeType = 'create' | 'update' | 'merge' | 'delete'

export interface LoreChange {
  type: LoreChangeType
  entry?: Entry
  previous?: Partial<Entry>
  mergedFrom?: string[]
  summary?: string
}

export interface LoreManagementResult {
  changes: LoreChange[]
  summary: string
  sessionId: string
}

/** The chapter that triggered a lore run and the entries it was summarized from. */
export interface LoreNewChapterInput {
  chapter: Chapter
  entries: StoryEntry[]
}

// UI State types
export type ActivePanel =
  'story' | 'library' | 'settings' | 'templates' | 'lorebook' | 'memory' | 'vault' | 'gallery'
export type SidebarTab = 'characters' | 'locations' | 'inventory' | 'quests' | 'time' | 'branches'

/** Left to right on screen, so the last of them is the one nearest the story. */
export type NavPanelTab = 'timeline' | 'navigation'

// Provider types matching Vercel AI SDK providers
export type ProviderType =
  | 'openrouter' // @openrouter/ai-sdk-provider
  | 'nanogpt' // @ai-sdk/openai-compatible at nano-gpt.com
  | 'chutes' // @chutes-ai/ai-sdk-provider
  | 'edenai' // @ai-sdk/openai-compatible at api.edenai.run
  | 'pollinations' // ai-sdk-pollinations
  | 'ollama' // @ai-sdk/openai-compatible (local)
  | 'lmstudio' // @ai-sdk/openai (local, default localhost:1234)
  | 'llamacpp' // @ai-sdk/openai (local, default localhost:8080)
  | 'nvidia-nim' // @ai-sdk/openai (NVIDIA NIM)
  | 'openai-compatible' // @ai-sdk/openai-compatible (requires custom baseUrl)
  | 'openai' // @ai-sdk/openai
  | 'anthropic' // @ai-sdk/anthropic
  | 'google' // @ai-sdk/google
  | 'xai' // @ai-sdk/xai (Grok)
  | 'groq' // @ai-sdk/groq
  | 'zhipu' // @ai-sdk/openai-compatible cuz the proper provider package SUCKS (Z.AI/GLM)
  | 'deepseek' // @ai-sdk/deepseek
  | 'mistral' // @ai-sdk/mistral

/** Result from fetching models, including which ones support reasoning */
export interface TextModel {
  id: string
  reasoning?: boolean
  structuredOutput?: boolean
}

// API Profile for saving OpenAI-compatible endpoint configurations
export interface APIProfile {
  id: string // UUID
  name: string // User-friendly name (e.g., "Local LLM", "OpenRouter")
  providerType: ProviderType // Explicit provider selection (determines SDK provider)
  baseUrl?: string // Optional custom base URL (works for all providers)
  apiKey: string // API key for this endpoint
  customModels: string[] // Manually added models
  fetchedModels: TextModel[] // Auto-fetched from /models endpoint
  hiddenModels: string[] // Models hidden from selection lists
  favoriteModels: string[] // Models shown at the top of selection lists
  pingEnabled?: boolean // Opt-in: enable pings to show model availability status (OR free / NIM only)
  createdAt: number // Timestamp
}

// API Settings
export interface APISettings {
  // Legacy fields - kept for backwards compatibility during migration
  openaiApiURL: string
  openaiApiKey: string | null
  // Saved profiles
  profiles: APIProfile[]
  activeProfileId: string | null // ID of profile being edited in API tab (UI state only)
  // Main narrative generation settings
  mainNarrativeProfileId: string // Profile used for main story generation
  defaultProfileId?: string // Global default profile used as fallback
  defaultModel: string
  temperature: number
  maxTokens: number
  reasoningEffort: ReasoningEffort // Reasoning effort for the main narrative model
  manualBody: string // Manual request body JSON for the main narrative model
  llmTimeoutMs: number // Request timeout in milliseconds (default: 360000 = 6 minutes)
}

import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
export type ReasoningEffort = Exclude<
  NonNullable<LanguageModelV4CallOptions['reasoning']>,
  'provider-default'
>

import type { ThemeId as ThemeIdImport } from '../../themes/themes'
export type ThemeId = ThemeIdImport

import type { ActivityReporting } from '#lib/services/activity/index.ts'

export type FontSource = 'default' | 'system' | 'google'

export type FontSizeOption = 'small' | 'medium' | 'large' | 'xlarge' | 'xxlarge'

export interface UISettings {
  theme: ThemeId
  /** The Custom theme's stylesheet as the user wrote it; scoped when applied. */
  customThemeCss: string
  fontSize: FontSizeOption
  fontFamily: string
  fontSource: FontSource
  showWordCount: boolean
  autoSave: boolean
  spellcheckEnabled: boolean
  debugMode: boolean
  disableSuggestions: boolean
  disableActionPrefixes: boolean
  showReasoning: boolean
  sidebarWidth: number
  navPanelWidth: number
  autoScroll: boolean
  showScrollToTop: boolean
  showScrollToBottom: boolean
  storyMaxWidth: '2xl' | '3xl' | '4xl' | '5xl' | '7xl' | '9xl'
  /** Show each entry's number and in-story time in the story view. */
  showEntryNumberAndTime: boolean
  /** Mark where each chapter begins in the story view, with its title and summary. */
  showChapterBanners: boolean
  /** Colour quoted speech in story text. Has no effect on Visual Prose stories. */
  highlightDialogue: boolean
  /**
   * Hex colour for quoted speech. Empty means "the current theme's accent" — with 26
   * themes a fixed hex clashes somewhere, so the default defers to the theme via a
   * CSS fallback rather than picking a colour on the user's behalf.
   */
  dialogueColor: string
  /** Android-only: ask the keyboard not to learn from what is typed. */
  incognitoKeyboard: boolean
  /**
   * How much of a turn's own progress the story view reports while generating.
   * `line` is the collapsed status line, `tree` opens the full timeline. Independent of
   * `debugMode`: that captures request payloads, this captures what ran and for how long.
   */
  activityReporting: ActivityReporting
}

/**
 * Note: an `autoDownload` flag lived here and is gone. It installed the update
 * unattended, which on Windows launches the NSIS installer mid-session, and it could
 * never do anything at all on Android, where the app cannot install its own APK. The
 * dialog covers the same ground in one click, with the user present. A stored value for
 * it is simply ignored, as with any other legacy settings key.
 */
export interface UpdateSettings {
  autoCheck: boolean // Check for updates on startup
  checkInterval: number // Hours between update checks (0 = only on startup)
  lastChecked: number | null // Timestamp of last check
}

// ===== Image Provider & Profile System =====

export type ImageProviderType =
  | 'nanogpt'
  | 'openai'
  | 'openai-compatible'
  | 'openrouter'
  | 'pollinations'
  | 'google'
  | 'zhipu'
  | 'comfyui'
  | 'a1111'

export interface ReferenceImageConstraints {
  maxBytes?: number
  /** Pixels, applied to each side. */
  minSide?: number
  maxSide?: number
  mimeTypes?: string[]
}

export interface ImageModelCapabilities {
  /** Absent means unknown. */
  supportsImg2Img?: boolean
  /** How many reference images one request takes; absent means no known limit. */
  maxReferenceImages?: number
  /** The model edits only: a request without a reference fails. */
  requiresReferenceImage?: boolean
  referenceConstraints?: ReferenceImageConstraints
  /**
   * The exact values this model accepts for its size parameter, verbatim.
   *
   * Not normalised: NanoGPT's catalogue mixes `1024x1024` with `square_hd`, `auto` and
   * `1k`/`2k`/`4k`, and a model offering only the latter has no dimensions to normalise to.
   */
  supportedResolutions?: string[]
  /** The `w:h` ratios this model accepts, verbatim; options like `auto` are left out. */
  supportedAspectRatios?: string[]
  /** The fewest pixels a request may ask for. Set only by a profile's override, never listed. */
  minPixels?: number
  /** Formats the model returns on request; absent means unknown, and no format is sent. */
  outputFormats?: ImageOutputFormat[]
  /** Formats that take a compression level; absent means none do. */
  compressionFormats?: ImageOutputFormat[]
}

/** What a profile says about its model where the provider publishes nothing usable. A blank field defers to the provider. */
export interface ImageCapabilityOverride {
  minPixels?: number
  /** Sizes to send, as `WxH`. */
  sizes?: string[]
  references?: boolean
  /** Formats the host returns on request. */
  outputFormats?: ImageOutputFormat[]
  /** The host takes a compression level for its lossy formats. */
  outputCompression?: boolean
}

declare const imageConnectionBrand: unique symbol

/** The provider, key and URL a provider is built from. Only `imageConnectionFor` makes one. */
export interface ImageProviderConnection {
  readonly [imageConnectionBrand]: true
  providerType: ImageProviderType
  apiKey: string
  baseUrl: string | undefined
}

/** An `ImageProfile` as parsed from the settings blob, before its provider is checked. */
export type StoredImageProfile = Omit<ImageProfile, keyof ImageProviderConnection> & {
  providerType: string
  apiKey: string
  baseUrl?: string
}

export interface ImageProfile extends ImageProviderConnection {
  id: string
  name: string
  model: string
  /** Saved only for providers that take one. */
  capabilityOverride?: ImageCapabilityOverride
  providerOptions: Record<string, unknown>
  createdAt: number
}

// ===== Image Generation System =====

export type EmbeddedImageStatus = 'pending' | 'generating' | 'complete' | 'failed'

export interface EmbeddedImage {
  id: string
  storyId: string
  entryId: string
  sourceText: string // Text matched in narrative (case-insensitive)
  prompt: string // Full generation prompt
  styleId: string // Image style template used
  model: string // Image model used
  imageData: string // Base64 encoded image
  width?: number
  height?: number
  status: EmbeddedImageStatus
  errorMessage?: string
  createdAt: number
  generationMode?: 'analyzed' | 'inline' // How image was triggered (analyzed = LLM scene analysis, inline = <pic> tag)
}

/**
 * EmbeddedImage without the heavy base64 `imageData` payload.
 *
 * Used on hot paths (message send, retry backup) that only need metadata and never
 * read the pixels. Loading the full base64 of every story image in one shot pushed a
 * huge buffer through the Tauri IPC/SQL bridge and caused Android OOM crashes
 * (RustWebViewClient.shouldInterceptRequest). Keep these paths metadata-only.
 */
export type EmbeddedImageMeta = Omit<EmbeddedImage, 'imageData'>

export interface GenerationPreset {
  id: string
  name: string
  description: string | null
  profileId: string | null // API profile to use (null = use main narrative profile)
  model: string
  temperature: number
  maxTokens: number
  reasoningEffort: ReasoningEffort
  manualBody: string
  /** Override structured output capability detection. 'auto' = use provider default, 'on' = force enable, 'off' = force disable */
  structuredOutputOverride?: 'auto' | 'on' | 'off'
  /** Inject a prompt nudge to encourage the model to use thinking tags properly */
  thinkingNudgePrompt?: boolean
}

// ===== Translation System Types =====

/**
 * Translation settings for multi-language support.
 * English prompts for LLM quality, translated display for user experience.
 */
export interface TranslationSettings {
  enabled: boolean
  sourceLanguage: string // 'auto' or ISO code (user's language)
  targetLanguage: string // ISO code (display language)
  translateNarration: boolean // Translate AI responses after generation
  translateUserInput: boolean // Translate user input to English for prompts
  translateWorldState: boolean // Translate world state UI elements
}

// ===== Experimental Features =====

export interface ExperimentalFeatures {
  /** Phase 1: Record world state deltas on story entries after classification */
  stateTracking: boolean
  /** Phase 2: Undo world state changes when deleting entries (cascade rollback) */
  rollbackOnDelete: boolean
  /** Phase 3: Copy-on-write branches instead of full entity duplication */
  lightweightBranches: boolean
  /** Number of entries between automatic world state snapshots (for fast rollback) */
  autoSnapshotInterval: number
  /** When State Tracking was last turned on; a header written before it cannot vouch for a run. */
  trackingEnabledSince: number | null
  /** Android: Keep generation alive when app is backgrounded or screen is locked */
  backgroundGeneration: boolean
  /** Android: Send OS notification when generation completes while app is backgrounded */
  generationNotifications: boolean
  /** Android: Include preview of generated text in the completion notification */
  notificationPreview: boolean
}

// ===== World State Delta Tracking (Phase 1) =====

/** Snapshot of a character's mutable fields before a classification update */
export interface CharacterBeforeState {
  id: string
  name: string
  status: string
  relationship: string | null
  traits: string[]
  visualDescriptors: VisualDescriptors
  /** Metadata snapshot for rollback (includes runtimeVars from pack runtime variables) */
  metadata?: Record<string, unknown> | null
}

/** Snapshot of a location's mutable fields before a classification update */
export interface LocationBeforeState {
  id: string
  name: string
  visited: boolean
  current: boolean
  description: string | null
  /** Metadata snapshot for rollback (includes runtimeVars from pack runtime variables) */
  metadata?: Record<string, unknown> | null
}

/** Snapshot of an item's mutable fields before a classification update */
export interface ItemBeforeState {
  id: string
  name: string
  quantity: number
  equipped: boolean
  location: string
  /** Metadata snapshot for rollback (includes runtimeVars from pack runtime variables) */
  metadata?: Record<string, unknown> | null
}

/** Snapshot of a story beat's mutable fields before a classification update */
export interface StoryBeatBeforeState {
  id: string
  title: string
  status: string
  description: string | null
  resolvedAt: number | null
  /** Metadata snapshot for rollback (includes runtimeVars from pack runtime variables) */
  metadata?: Record<string, unknown> | null
}

/**
 * The world state change one classification made, as story files written before change records
 * carry it on each entry. Import turns it into records (`fromWorldStateDelta`).
 */
export interface WorldStateDelta {
  /** The raw classification result that was applied (stored as-is for debugging/audit) */
  classificationResult: Record<string, unknown>

  /** Before-state of each entity that was UPDATED (for undo) */
  previousState: {
    characters: CharacterBeforeState[]
    locations: LocationBeforeState[]
    items: ItemBeforeState[]
    storyBeats: StoryBeatBeforeState[]
    /** ID of the location that was 'current' before this classification */
    currentLocationId: string | null
    /** Time tracker state before time progression was applied */
    timeTracker: TimeTracker | null
  }

  /** IDs of entities CREATED by this classification (undo = delete these) */
  createdEntities: {
    characterIds: string[]
    locationIds: string[]
    itemIds: string[]
    storyBeatIds: string[]
  }
}

export type TrackedEntityType = 'character' | 'location' | 'item' | 'story_beat' | 'lorebook_entry'

/**
 * Who made a change: the classifier, the story-image generator's portraits (`image`), lore
 * management after a chapter (`chapter`), a lore management run the reader started (`tidy`), or
 * the reader (`manual`).
 */
export type ChangeOrigin = 'classifier' | 'image' | 'chapter' | 'tidy' | 'manual'

/** `softDelete` sets the row's tombstone flag; `delete` removes the row. */
export type ChangeOp = 'create' | 'update' | 'delete' | 'softDelete'

interface WorldStateRecordBase {
  id: string
  storyId: string
  branchId: string | null
  entryId: string
  /** Write order within the story. */
  seq: number
  createdAt: number
}

/**
 * One write to one entity. `entityId` is the row written, which on a lightweight branch can be
 * an override or a tombstone.
 * - create: `before` is the row this one shadows (null for a new entity); `after` is the full row.
 * - update: `before`/`after` hold only the changed fields.
 * `after` is absent on the classifier's records: they are written with the snapshot that follows
 * them, so none is ever applied late.
 * - delete / softDelete: `before` is the full row; `after` is `{ mergedInto }` when a lore
 *   session merged the row into the entry it names, and null otherwise.
 */
export interface WorldStateChangeRecord extends WorldStateRecordBase {
  kind: 'change'
  origin: ChangeOrigin
  entityType: TrackedEntityType
  entityId: string
  op: ChangeOp
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

/** Written for every narration classified while tracking is on, even when nothing changed. */
export interface WorldStateHeaderRecord extends WorldStateRecordBase {
  kind: 'header'
  continuous: boolean
  /** `classifier` marks history recorded before lorebook and manual changes were tracked. */
  coverage: 'full' | 'classifier'
}

export interface WorldStateBreakRecord extends WorldStateRecordBase {
  kind: 'break'
}

export type WorldStateRecord =
  WorldStateChangeRecord | WorldStateHeaderRecord | WorldStateBreakRecord

/**
 * Where a snapshot, a checkpoint or a chapter was made in the write order, stored with the
 * records as kind `mark`. A snapshot or checkpoint holds every record before its mark; a
 * chapter's lore sessions are recorded after its own. Lives as long as what it marks.
 */
export interface WorldStateMark {
  id: string
  storyId: string
  branchId: string | null
  /** The snapshot's entry, the checkpoint's last entry, the chapter's end entry. */
  entryId: string
  seq: number
  entityType: WorldStateMarkType
  entityId: string
  createdAt: number
}

export type WorldStateMarkType = 'snapshot' | 'checkpoint' | 'chapter'

/**
 * A full world state saved at an entry: every few entries while State Tracking is on, and on
 * each written branch when it is turned off. A past state is rebuilt from the nearest one after it.
 */
export interface WorldStateSnapshot {
  id: string
  storyId: string
  branchId: string | null
  entryId: string
  entryPosition: number
  charactersSnapshot: Character[]
  locationsSnapshot: Location[]
  itemsSnapshot: Item[]
  storyBeatsSnapshot: StoryBeat[]
  lorebookEntriesSnapshot?: Entry[]
  timeTrackerSnapshot: TimeTracker | null
  createdAt: number
}

export type VaultType = 'character' | 'lorebook' | 'scenario'

export interface VaultTag {
  id: string
  name: string
  type: VaultType
  color: string
  createdAt: number
}

export interface VaultConversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  messages: string // JSON blob — AI SDK ModelMessage[]
  chatMessages: string // JSON blob — ChatMessage[] (UI display state with diff cards, images, reasoning)
  pendingChanges: string // JSON blob — VaultPendingChange[] (full list including status)
  entryVersions?: string // JSON blob — [lorebookId, version][] for change detection across sessions
}
