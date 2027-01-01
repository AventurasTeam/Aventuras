import { TEMPLATE_IDS } from './ids'
import type { TemplateId } from './ids'
import { CONTEXT_GROUPS } from './types'
import type { ContextGroup } from './types'

/** One nested field of a variable's items, a dotted path for a nested one. */
export type InfoField = { name: string; type: string; description: string }

/** The editor's sidebar groups, in the order it shows them (architecture.md → Variable registry). */
export const DISPLAY_GROUP_NAMES = [
  'Story',
  'Entities',
  'Plot',
  'Retrieval',
  'Story Config',
  'Generation Results',
] as const
export type DisplayGroupName = (typeof DISPLAY_GROUP_NAMES)[number]

export type VariableDef = {
  name: string
  type: string
  category: DisplayGroupName
  description: string
  /** The nested structure, for the editor's hover docs and autocomplete. */
  infoFields?: readonly InfoField[]
}

const field = (name: string, type: string, description: string): InfoField => ({
  name,
  type,
  description,
})

// architecture.md → Entity state on the template surface.
const ENTITY_STATE_INFO: readonly InfoField[] = [
  field(
    'state',
    'EntityStateView',
    "The entity's state as a view built per kind, never the stored column. A reference is { id, name, status }; a disabled target is left out (null, or absent from a list) unless the scene seats it, and a place counts as disabled by the rule that leaves it out of locationMap.",
  ),
  field(
    'state.visual',
    '{ physique, face, hair, eyes, attire, distinguishing }',
    'Character. Each category a string or null, named as a visual change names it.',
  ),
  field('state.traits', 'string[]', 'Character.'),
  field('state.drives', 'string[]', 'Character.'),
  field('state.voice', 'string | null', 'Character.'),
  field('state.faction', 'EntityRef | null', 'Character: its faction.'),
  field(
    'state.location',
    'EntityRef | null',
    'Character: in scene the current location, out of it the last place it was seen. Item: the place it lies at.',
  ),
  field(
    'state.holdings',
    '{ id, name, status, description, condition, equipped }[]',
    'Character: what it holds, inventory then equipped, an item in both once as equipped. Retired items are left out.',
  ),
  field(
    'state.stackables',
    '{ key, amount }[]',
    'Character: currencies, ammunition and supplies by key, largest amount first, ties by key. Keys are trimmed and lowercased, amounts under one key summed, and a blank key or an amount of zero or less left out.',
  ),
  field('state.condition', 'string | null', 'Location, item.'),
  field('state.parent', 'EntityRef | null', 'Location: the place it is part of.'),
  field(
    'state.unplaced',
    'boolean',
    'Location: known to exist but not where, its `parent` null. A stored parent the branch has no place for counts.',
  ),
  field('state.holder', '{ id, name, status, equipped } | null', 'Item: the character holding it.'),
  field('state.standing', 'string | null', 'Faction.'),
  field('state.agenda', 'string[]', 'Faction.'),
  field(
    'state.members',
    'EntityRef[]',
    'Faction: its members by name, retired ones kept and marked by status.',
  ),
]

const ENTITY_FIELDS_INFO: readonly InfoField[] = [
  field('id', 'string', 'Placeholder id (c1, l1, i1, f1).'),
  field('kind', "'character' | 'location' | 'item' | 'faction'", 'Picks the shape of `state`.'),
  field('name', 'string', 'The display name.'),
  field('description', 'string | null', 'Free prose; null when none.'),
  field(
    'status',
    "'active' | 'staged' | 'retired'",
    'Lifecycle: staged rows are not yet in the story, retired ones gone from it.',
  ),
  field('injectionMode', "'always' | 'auto' | 'disabled'", 'Whether retrieval may inject the row.'),
  ...ENTITY_STATE_INFO,
]

const FLOOR_ENTITY_INFO: readonly InfoField[] = ENTITY_FIELDS_INFO.filter(
  (f) => f.name !== 'injectionMode',
)

const TURN_INFO: readonly InfoField[] = [
  field('position', 'number', "The entry's position on the branch."),
  field(
    'kind',
    "'user_action' | 'ai_reply' | 'opening'",
    "Who wrote the entry; a 'user_action' is the user's turn.",
  ),
  field('content', 'string', "The entry's prose."),
]

// architecture.md → System and user halves: every history marks where the lead changes.
const GENERATION_LEAD_MARK_INFO: readonly InfoField[] = [
  ...TURN_INFO,
  field(
    'leadMark',
    '{ id, name } | { gone: true } | { none: true }',
    "Set only on the first turn of a run written under another lead than the turn before it, the list's first turn compared with `lead`; absent on every other turn. `{ id, name }` is that character, `id` its placeholder as `entities` numbers it and `name` on one line; `{ gone }` a character since deleted, which names no row; `{ none }` a run written with no lead. Each list is walked on its own. macro_story_entry prints it on a line before the turn.",
  ),
]

// generation-context.test.ts holds buildGenerationContext to exactly the generationContext names.
// Entity fields follow the drizzle row (camelCase); `state` is a per-kind view, not the column.
const DEFINITIONS = {
  generationContext: [
    {
      name: 'entries',
      type: 'Entry[]',
      category: 'Story',
      description:
        "Prompt buffer, already composed to the two-mode window plus protectedBuffer spillover; system entries excluded. Each item carries `position`, `kind` ('user_action', 'ai_reply' or 'opening') and `content`, and `leadMark` on the first turn of each run written under another lead than the turn before it (the first turn compared with `lead`); a `user_action` is the user's turn, which the bundled templates mark (macro_story_entry), as they print a `leadMark`. Render it whole.",
      infoFields: GENERATION_LEAD_MARK_INFO,
    },
    {
      name: 'lastTurns',
      type: 'Entry[]',
      category: 'Story',
      description:
        'The trailing non-system entries the per-turn classifier reads, `classifierContextEntries` many, floored at the action-plus-reply pair so neither the buffer knobs nor a template can cut below it, shaped like `entries`, its `leadMark`s walked over this list on its own. Which kinds they are depends on when the phase asks. Overlaps `entries` — render one or the other, not both. For per-turn classification, not for narrating.',
      infoFields: GENERATION_LEAD_MARK_INFO,
    },
    {
      name: 'sceneMetadata',
      type: 'SceneMetadata',
      category: 'Entities',
      description:
        "Scene state from the most recent AI-authored entry: `sceneEntities`, `currentLocationId`, `worldTime`, `summary`. One entry's worth on purpose — a per-entry copy would put entities deleted long ago back into the prompt.",
    },
    {
      name: 'worldTimeDeltaBasis',
      type: "'sinceUserAction' | 'sinceLastAiReply'",
      category: 'Entities',
      description:
        "Which end `<world_time_delta>` is measured from. `sinceLastAiReply` when the tail user action inherited the AI entry's worldTime unchanged, so the delta must include the time the action itself took; `sinceUserAction` when the user advanced time on the action, so the delta measures from its end.",
    },
    {
      name: 'entities',
      type: 'Entity[]',
      category: 'Entities',
      description:
        'Branch entities (id/kind/name/description/status/injectionMode/state), whatever their status or mode. `state` is the per-kind view.',
      infoFields: ENTITY_FIELDS_INFO,
    },
    {
      name: 'sceneEntities',
      type: 'string[]',
      category: 'Entities',
      description: 'Entity ids present in the current scene.',
    },
    {
      name: 'currentLocationId',
      type: 'string | null',
      category: 'Entities',
      description: 'Entity id of the current scene location; null when the scene has none.',
    },
    {
      name: 'locationMap',
      type: 'LocationMapRow[]',
      category: 'Entities',
      description:
        "Every place on the branch as { retired, id, name, depth, retiredReason }, in pre-order: a child follows its parent at depth + 1, siblings sorted by name. An active or staged place carries its id. A retired place has retired true, id null and its retiredReason (null when blank): render it by name and reason, since it can't be entered or nested under. A place that is effectively disabled, by its own injection mode or an ancestor's, is left out unless it is structuralLocation (currentLocationId when that is null); while the scene is inside a disabled ancestor, that ancestor stays left out but its disabling doesn't reach the places under it. A left-out place's listed children hang under its nearest listed ancestor. Built from the whole branch, never filtered through retrieval or Layer-A suppression. An unplaced place, and what hangs under it, is in locationMapUnplaced instead. Empty when the branch has no listed place in the tree.",
    },
    {
      name: 'locationMapUnplaced',
      type: 'LocationMapRow[]',
      category: 'Entities',
      description:
        "The places known to exist but not where, in locationMap's row shape and by its rules for ids, retired places and left-out ones: each unplaced place, siblings sorted by name, followed by what hangs under it at depth + 1, depth counted from the group. A place whose stored parent is no place counts as unplaced. Render it after locationMap as a group of its own; the bundled templates head it `Unplaced:`. Empty when no unplaced place is listed.",
    },
    {
      name: 'placesListed',
      type: 'boolean',
      category: 'Entities',
      description:
        'True when locationMap or locationMapUnplaced lists a place with an id, one a move can name. A branch whose only places are retired lists them by name alone, so gate any line telling the model to use an ID from Places on this rather than on the lists being non-empty.',
    },
    {
      name: 'currentLocationChain',
      type: 'string[]',
      category: 'Entities',
      description:
        "Names of structuralLocation's listed ancestors (the places it is part of, retired ones included), nearest first, for a line like `The Rusty Anchor — in Port Vellis › Eldra`. Empty when no ancestor is listed (a top-level or an unplaced place, or one whose ancestors are all left out of the map), and when structuralLocation is null.",
    },
    {
      name: 'heldItems',
      type: '{ holderId: string; items: HeldItemLine[] }[]',
      category: 'Entities',
      description:
        "What each active in-scene character holds: one entry per holder that holds anything, in scene order, `items` as { id, name, equipped } with the inventory before the equipped items: the holder's `state.holdings`, shortened. An id in both inventory and equipped shows once, as equipped. Retired items, and disabled ones the scene doesn't seat, are left out. Match holderId against the in-scene entity ids. The bundled templates read `state.holdings` instead, and skip a held item in the scene list through its `state.holder`.",
    },
    {
      name: 'looseItems',
      type: 'Entity[]',
      category: 'Entities',
      description:
        "Items lying at structuralLocation (their at_location_id), shaped like `entities`, sorted by name; retired items, and disabled ones the scene doesn't seat, left out. Empty when structuralLocation is null.",
      infoFields: ENTITY_FIELDS_INFO,
    },
    {
      name: 'namedCharacters',
      type: 'Entity[]',
      category: 'Entities',
      description:
        'Active and staged characters, not disabled, whose name or a keyword appears in the last two non-system entries, leaving out the ones another section shows with state (active and in scene, pinned, ranked); shaped like `entities`, by name. A character this turn names can be written to by id, so this shows the values a write would replace. Empty unless the template reads it.',
      infoFields: ENTITY_FIELDS_INFO,
    },
    {
      name: 'definition',
      type: 'StoryDefinition',
      category: 'Story Config',
      description: 'mode/narration/genre/tone/setting; genre/tone are { label, promptBody }.',
    },
    {
      name: 'lead',
      type: '{ id, name } | null',
      category: 'Entities',
      description:
        "The branch's lead, the character row flagged as it, as `entities` lists it, its name on one line. Null when the branch has no lead; two flagged rows read as none. A system half reads `lead.name` only: the id is a placeholder allocated per call, so it would change the half every call.",
    },
    {
      name: 'calendarVocabulary',
      type: 'CalendarVocabulary',
      category: 'Story Config',
      description:
        'Vocabulary descriptor (base units, tier names/labels, era names) for the active calendar system; falls back to earth-gregorian for an unresolved id, matching the reader.',
    },
    {
      name: 'currentTime',
      type: 'string | null',
      category: 'Story Config',
      description:
        "The latest entry's world time in the calendar's display format, as the reader's footer shows it. Null when the entry has no world time or the calendar fails to render it; leave the block out then. Per call.",
    },
    {
      name: 'userSettings',
      type: 'object',
      category: 'Story Config',
      description:
        'Buffer knobs the composed `entries` window was built from (fullChapterInBuffer, partialChapterBuffer, protectedBuffer) — informational, not a re-windowing instruction.',
    },
    {
      name: 'retrievedEntities',
      type: 'RetrievedEntityRow[]',
      category: 'Retrieval',
      description:
        "Off-scene entities the ranker seated this turn, as { id, displayName, renderedText, kind, name, description, status, state }, `state` being the view the ranker measured the row with: render from these. `renderedText` is the string the type budget was charged for, the bundled row with a stand-in id (i00) on held items, so it isn't for rendering. Empty when nothing scored or no retrieval ran.",
      infoFields: [
        field('displayName', 'string', 'The name, as the probe shows it.'),
        field('renderedText', 'string', 'The measured string; not for rendering.'),
        ...FLOOR_ENTITY_INFO,
      ],
    },
    {
      name: 'retrievedLore',
      type: 'RetrievedRow[]',
      category: 'Retrieval',
      description:
        'Lore rows the ranker seated this turn, as { id, displayName, renderedText }: `displayName` is the title, and `renderedText` the title, then the body on its own line when there is one: the string the type budget was charged for, and the one to render. Empty when nothing scored or no retrieval ran.',
    },
    {
      name: 'retrievedHappenings',
      type: 'RetrievedRow[]',
      category: 'Retrieval',
      description:
        "Happenings the ranker seated this turn, as { id, displayName, renderedText }: `renderedText` is the title, the description, then who in the scope knows it and how (`Known to: Aria (witnessed firsthand); Jorin (told by Aria)`), or `Common knowledge`. The scope is the scene's characters, and the lead in adventure or first- or second-person narration; a character in the scene the line doesn't name doesn't know it. The string the type budget was charged for, and the one to render. Empty when nothing scored or no retrieval ran.",
    },
    {
      name: 'retrievedThreads',
      type: 'RetrievedRow[]',
      category: 'Retrieval',
      description:
        'Non-active threads the ranker seated this turn; active ones are structural (structuralActiveThreads). Empty when nothing scored or no retrieval ran.',
    },
    {
      name: 'retrievedChapters',
      type: 'RetrievedRow[]',
      category: 'Retrieval',
      description:
        'Closed-chapter summaries the ranker seated this turn. Empty when nothing scored or no retrieval ran.',
    },
    {
      name: 'structuralLocation',
      type: 'FloorEntity | null',
      infoFields: FLOOR_ENTITY_INFO,
      category: 'Retrieval',
      description:
        'The ACTIVE entity for currentLocationId, shaped { id, kind, status, name, description, state }. Null both when the scene names no location and when it names one that is staged, retired, or absent from the branch — so guard the location block on this variable, never on currentLocationId. Null when no retrieval ran.',
    },
    {
      name: 'locationIds',
      type: 'string[]',
      category: 'Retrieval',
      description:
        "The ids of the places retrieval puts in the prompt: the floor scene rows, structuralLocation, the pinned entities and the ranked entities, kind-filtered and de-duplicated, in the order those blocks render. Use it to tell which bracketed IDs in those blocks are places without testing each row's `kind`. Not the set to offer for <current_location>: a move may name any listed place on the branch that isn't retired, so offer locationMap's and locationMapUnplaced's ids for that. Empty when retrieval shows no place, or no retrieval ran.",
    },
    {
      name: 'structuralActiveThreads',
      type: 'FloorThread[]',
      category: 'Retrieval',
      description:
        'Threads at status `active`, seated by the structural floor rather than ranked, as { id, status, title, description }. Empty when the branch has none, or no retrieval ran.',
    },
    {
      name: 'structuralPinnedEntities',
      type: 'FloorEntity[]',
      category: 'Retrieval',
      description:
        'Entities the user pinned with injection mode `always`, minus any already seated elsewhere in the floor, as { id, kind, status, name, description, state }. Empty when nothing is pinned, or no retrieval ran.',
      infoFields: FLOOR_ENTITY_INFO,
    },
    {
      name: 'structuralSceneFactions',
      type: 'FloorEntity[]',
      category: 'Retrieval',
      description:
        'The factions of the active in-scene characters, seated by the structural floor unless retired or disabled; shaped like structuralPinnedEntities, and rendered with them. A faction is never in a scene, but its agenda shapes how its members act in one. Empty when no in-scene character has one, or no retrieval ran.',
      infoFields: FLOOR_ENTITY_INFO,
    },
    {
      name: 'structuralPinnedLore',
      type: 'FloorLore[]',
      category: 'Retrieval',
      description:
        'Lore pinned with injection mode `always`, as { id, title, body } — `title` and `body`, not `name` and `description`. Empty when nothing is pinned, or no retrieval ran.',
    },
    {
      name: 'structuralPinnedThreads',
      type: 'FloorThread[]',
      category: 'Retrieval',
      description:
        'Threads pinned with injection mode `always`, beyond the active ones. Empty when nothing is pinned, or no retrieval ran.',
    },
    {
      name: 'intermediates',
      type: 'object',
      category: 'Generation Results',
      description: 'Per-run phase outputs (narrativeResult, etc.).',
    },
    {
      name: 'piggybackFires',
      type: 'boolean',
      category: 'Generation Results',
      description:
        "True when the story's piggybackMode is on, so the narrative model emits the tagged trailing block. Fixed by the story's settings, not by the turn, so a system half may read it. False means the per-turn fallback classifier extracts the turn's state, so state-emission instructions are omitted.",
    },
    {
      name: 'suggestionsFire',
      type: 'boolean',
      category: 'Generation Results',
      description:
        'True when this call should emit the <suggestions> block (suggestionsEnabled + at least one enabled category, and no suggestions already in hand). False omits the fragment entirely.',
    },
    {
      name: 'suggestionSlots',
      type: 'SuggestionSlot[]',
      category: 'Story Config',
      description:
        'Enabled suggestion categories as { ref, label, promptHint }, ref being the per-emission cat1..catN placeholder.',
    },
    {
      name: 'suggestionCount',
      type: 'number',
      category: 'Story Config',
      description: 'Chips to emit this turn (stories.settings.suggestionCount, 1-6).',
    },
    {
      name: 'composerWrapPov',
      type: "'first' | 'third'",
      category: 'Story Config',
      description:
        "stories.settings.composerWrapPov: the person the user's input is written in, which adventure's next-turn suggestions are written in too.",
    },
    {
      name: 'refreshGuidance',
      type: 'string',
      category: 'Generation Results',
      description:
        'Composer text at the moment the reader hit ⟳, steering a suggestion-refresh re-roll. Blank on every other call and on an empty composer.',
    },
  ],
  classifierContext: [
    {
      name: 'turns',
      type: '{ handle, kind, content, scene, location, leadMark? }[]',
      category: 'Story',
      description:
        "Unclassified prose window. Each turn carries the provenance handle (t1..tN) the model must tag its facts with, its entry's `kind` ('user_action' for the user's turn, 'ai_reply' or 'opening'), its prose (`content`), and the scene saved on its entry: `scene` (entity ids) and `location` (an entity id or null). Ids the branch no longer has are left out. `leadMark` is set only where the lead changes: on the first turn of each run written under another lead than the turn before it, the first turn compared with `lead`. It is `{ id, name }` for a character `entities` lists, by its id; `{ gone: true }` for one no longer on the branch, with no id; or `{ none: true }` for a run written with no lead. Absent on every other turn.",
    },
    {
      name: 'entities',
      type: 'Entity[]',
      category: 'Entities',
      description:
        "Branch entities other than places (id/kind/name/description/status/keywords), any status, each on one line. `keywords` leaves out any equal to the row's own name (trimmed, case-folded); the row keeps them. A character's `faction` is its faction's id when that names a listed faction, else null. A faction's `standing` is its stored standing on one line, null when blank and on every other kind.",
    },
    {
      name: 'places',
      type: '{ id, name, depth, status, retiredReason, description, keywords }[]',
      category: 'Entities',
      description:
        "Every place on the branch, whatever its status or injection mode, in tree order: each nested under its parent (`depth` levels deep), children by name. `retiredReason` is set only on a retired place. Unlike the narrator's `locationMap` it hides nothing. `keywords` leaves out any equal to the place's own name, as on entities. An unplaced place, and what lies inside it, is in placesUnplaced instead.",
    },
    {
      name: 'placesUnplaced',
      type: '{ id, name, depth, status, retiredReason, description, keywords }[]',
      category: 'Entities',
      description:
        "The places known to exist but not where, in places' row shape, whatever their status or mode: each unplaced place, by name, followed by what lies inside it (`depth` counted from the group). A place whose stored parent is no place counts as unplaced. Render it after places as a group of its own, ids kept, so a pass can place one.",
    },
    {
      name: 'mentionedPlaces',
      type: 'boolean',
      category: 'Story Config',
      description:
        'stories.settings.classifierMentionedPlaces, read once per pass: true when the reply may create the places the turns mention but the scene does not enter (newPlaces).',
    },
    {
      name: 'happenings',
      type: '{ id, title }[]',
      category: 'Plot',
      description:
        "Not every happening on the branch: those the window's turns were given (their entries' `injectedHappenings`) and the recent ones: those that occurred from the open region's first entry or from `protectedBuffer` entries before the window, whichever is earlier, and those created from those entries. By id and title (on one line), so the model can reference rather than duplicate them.",
    },
    {
      name: 'threads',
      type: '{ id, title, status }[]',
      category: 'Plot',
      description:
        "Every thread on the branch, the user's included, by id, title (on one line) and status, so the model can change a listed thread's status rather than add it again.",
    },
    {
      name: 'relationships',
      type: '{ subject, subjectName, object, objectName, kind }[]',
      category: 'Entities',
      description:
        "Stored character-to-character views, one per perspective: the subject's view of the object, with both names inlined so the model doesn't have to cross-reference the entity list. The author's edits live here too.",
    },
    {
      name: 'lead',
      type: '{ id, name } | null',
      category: 'Entities',
      description:
        'The story\'s lead as `entities` lists it (id and its name on one line), so the model knows whose "I" and "you" the turns narrate. Null when the branch has no lead, or two rows carry the flag.',
    },
    {
      name: 'mode',
      type: "'adventure' | 'creative'",
      category: 'Story Config',
      description:
        "The story's mode, which decides what a user's turn establishes: an adventure's is the lead's attempt, a creative story's a direction or prose.",
    },
  ],
  wizard: [
    {
      name: 'definition',
      type: 'StoryDefinition',
      category: 'Story Config',
      description: 'In-progress story definition.',
    },
    {
      name: 'leadEntityId',
      type: 'string',
      category: 'Entities',
      description:
        'Lead cast id — a placeholder after id-substitution, so a model can echo it in sceneEntities; blank on lead-less paths.',
    },
    {
      name: 'lead',
      type: '{ id, name } | null',
      category: 'Entities',
      description:
        "The draft's lead when it is an active character in `cast`, its name on one line; null otherwise. `id` is the same placeholder as `leadEntityId`.",
    },
    {
      name: 'startTime',
      type: 'string | null',
      category: 'Story Config',
      description:
        "The story's start moment in the calendar's display format, as the calendar step shows it. Null when the start moment doesn't render.",
    },
    {
      name: 'cast',
      type: 'WizardCastDraft[]',
      category: 'Entities',
      description:
        'Wizard-authored cast rows: id/kind/name/description/status shared by every row, plus per-kind fields — character: voice/traits/drives/visual.{physique,face,hair,eyes,attire,distinguishing}/factionId; location: parentLocationId/condition; item: condition; faction: agenda/standing. `tags` is projected out: it is a user-only search/filter axis, matching the runtime entity rows, which drop it for the same reason. factionId/parentLocationId are ids, not the faction_name/parent_location_name names the cast-suggestion prompt asks the model for — those names resolve to ids at import time. Ids are placeholders after substitution, so the opening can echo them in sceneEntities.',
    },
    {
      name: 'opening',
      type: '{ content: string }',
      category: 'Generation Results',
      description: 'In-progress opening; title/description templates read opening.content.',
    },
    {
      name: 'guidance',
      type: 'string',
      category: 'Generation Results',
      description: 'Optional per-invocation user steer appended to the prompt.',
    },
    {
      name: 'current',
      type: 'GenreAssistValue | ToneAssistValue | SettingAssistValue | DescriptionAssistValue | OpeningAssistValue',
      category: 'Generation Results',
      description:
        'Refine templates only — the preview being revised. Each refine template reads the fields of its own shape (e.g. current.promptBody for genre, current.content for the opening).',
    },
    {
      name: 'instruction',
      type: 'string',
      category: 'Generation Results',
      description:
        "Refine templates only — the user's revision instruction for this pass. Distinct from `guidance`, which steers a generate.",
    },
    {
      name: 'lore',
      type: 'WizardLoreDraft[]',
      category: 'Retrieval',
      description:
        'Wizard-authored initial lore rows, uncapped — every row reaches the opening and lore templates. `tags` is projected out, same as on `cast`.',
    },
    {
      name: 'suggested',
      type: 'string[]',
      category: 'Retrieval',
      description:
        'Titles already on screen from earlier `Generate more` pages but not yet imported. Excluded alongside `lore` so a further page is additive rather than a re-roll of the same prompt.',
    },
  ],
  chapter: [
    {
      name: 'entries',
      type: 'Entry[]',
      category: 'Story',
      description:
        "The chapter being closed, whole: its entries in order from the open region's first through the chosen end, the opening included in a story's first chapter, system entries excluded. A part's summary call of a chapter closed in parts holds that part's entries instead, and the merge after them has none: it reads `partSummaries`. Each item carries `position`, `kind` ('user_action', 'ai_reply' or 'opening') and `content`, the prose with no trailing blocks; a `user_action` is the user's turn, which the bundled templates mark (macro_story_entry). Never cut to a budget. `leadMark` is set only where the lead changes: on the first entry of each run written under another lead than the entry before it, the first entry compared with `lead`. It is `{ name }`, by name with no id since the call has no id map; `{ gone: true }` for a character no longer on the branch; or `{ none: true }` for a run written with no lead. Absent on every other entry. A part's entries are walked on their own.",
      infoFields: [
        ...TURN_INFO,
        field(
          'leadMark',
          '{ name } | { gone: true } | { none: true }',
          'Set only on the first entry of a run written under another lead than the entry before it, the first entry compared with `lead`; absent on every other entry. `{ name }` is that character, by name with no id since the call has no id map; `{ gone }` a character no longer on the branch; `{ none }` a run written with no lead. macro_story_entry prints it on a line before the turn.',
        ),
      ],
    },
    {
      name: 'previousChapterSummary',
      type: 'string | null',
      category: 'Story',
      description:
        "The summary of the branch's latest closed chapter, for continuity; null when this is the branch's first.",
    },
    {
      name: 'threads',
      type: "{ title: string; status: 'pending' | 'active' }[]",
      category: 'Plot',
      description:
        "The branch's open threads, those pending or active, each by title (on one line) and status. No ids, so the call needs no placeholder map.",
    },
    {
      name: 'mode',
      type: "'adventure' | 'creative'",
      category: 'Story Config',
      description:
        "The story's mode, which decides what a user's turn establishes: an adventure's is the lead's attempt, a creative story's a direction or prose. The merge of a chapter closed in parts has none: it reads `partSummaries`, not turns.",
    },
    {
      name: 'lead',
      type: '{ id?, name } | null',
      category: 'Entities',
      description:
        'The branch\'s lead, its name on one line, so the model knows whose "I" and "you" the turns narrate; null when the branch has no lead, or two rows carry the flag. The metadata and part calls carry it by name alone, with no `id`, since they have no id map; a close task\'s render sets `id` to the lead\'s short id (c1, c2…). The merge and boundary selection leave it unset.',
    },
    {
      name: 'narration',
      type: "'first' | 'second' | 'third'",
      category: 'Story Config',
      description:
        "The person the story is narrated in (the story definition's `narration`), which the metadata and part calls state beside the lead. The merge, boundary selection and the close tasks leave it unset.",
    },
    {
      name: 'partSummaries',
      type: 'string[]',
      category: 'Story',
      description:
        "A chapter closed in parts: each part's summary, in the chapter's order, for the last metadata call to name and summarize the whole chapter from. Only that call sets it.",
    },
    {
      name: 'closeTurns',
      type: '{ handle: string; kind: string; content: string; leadMark?: { id: string; name: string } | { gone: true } | { none: true } }[]',
      category: 'Story',
      description:
        "A close task's turns: the chapter, or the part the task runs over, each entry in order under its turn id (`t1`, `t2`…, the ids its writes cite), with its `kind` ('user_action', 'ai_reply' or 'opening') and `content`, the prose with no trailing blocks. A turn written under a different lead from the turn before it (the first turn: from the branch's lead) carries `leadMark`, which the bundled templates print before it: `{ id, name }`, the character's short id (c1, c2…) and name; `{ gone: true }`, a character no longer on the branch, with no id; or `{ none: true }`, a turn written with no lead. It is absent on every other turn, and each part's turns are walked on their own. Only a close task's render sets it; the metadata call leaves it unset.",
    },
    {
      name: 'closeCharacters',
      type: "{ id: string; name: string; status: 'active' | 'staged' | 'retired'; description: string; traits: string[]; drives: string[]; voice: string }[]",
      category: 'Entities',
      description:
        "The Identity task's starting characters: every character in the scene of a turn the task reads, any status, by name. `id` is the short id its writes name it by (c1, c2…); the fields are as stored, a full id in them as its short id, a missing text an empty string and a missing list empty. Only a close task's render sets it.",
    },
    {
      name: 'closeFactions',
      type: "{ id: string; name: string; status: 'active' | 'staged' | 'retired'; description: string; standing: string; agenda: string[] }[]",
      category: 'Entities',
      description:
        "The Identity task's starting factions: those a starting character belongs to, and those whose name or a keyword the task's turns mention, by name. `id` is the short id (f1, f2…); the fields are as stored, a full id in them as its short id, a missing text an empty string and a missing list empty. Only a close task's render sets it.",
    },
    {
      name: 'closeThreads',
      type: "{ id: string; title: string; description: string; status: 'pending' | 'active'; injectionMode: 'always' | 'auto' | 'disabled' }[]",
      category: 'Plot',
      description:
        "The Threads task's starting threads: every pending and active thread on the branch, the user's included, oldest first. `id` is the short id (th1, th2…); a missing description is an empty string; `injectionMode` is as stored. Only a close task's render sets it.",
    },
    {
      name: 'closeWritesSoFar',
      type: 'string',
      category: 'Story',
      description:
        "What this close wrote in its earlier tasks, one line per call that landed: the tool, its rows by name and short id, and the fields that landed or the row a merge kept. Empty before the first. Only a close task's render sets it.",
    },
    {
      name: 'closeSoftCaps',
      type: '{ traits: number; drives: number; agenda: number }',
      category: 'Story Config',
      description:
        "The soft caps a close checks a whole list against: a character's traits and drives, a faction's agenda. Only a close task's render sets it.",
    },
    {
      name: 'closeHappeningClusters',
      type: '{ id: string; title: string; description: string; cast: { id: string; name: string }[]; knownBy: { id: string; name: string }[]; turn: string; commonKnowledge: boolean }[][]',
      category: 'Plot',
      description:
        "The Happenings task's clusters: happenings of the chapter that code found may record one event, at least two to a cluster, each in the order of the turns they occurred at. `id` is the short id its writes name it by (hp1, hp2…); `turn` the turn it occurred at (t1, t2…); `cast` the entities its involvements name, each by short id and name; `knownBy` the characters with an awareness row of it, in the same form, and empty when `commonKnowledge` is true; a missing description is an empty string; `commonKnowledge` is true for one every character knows. Only a close task's render sets it.",
    },
    {
      name: 'closeLore',
      type: '{ id: string; title: string }[]',
      category: 'Retrieval',
      description:
        "The Lore task's starting rows: every lore row on the branch, the user's included, by title in code-unit order. `id` is the short id its writes name it by (lo1, lo2…); the title is as stored, a full id in it as its short id. No body: a write to a row reads it first. Only a close task's render sets it.",
    },
    {
      name: 'closeLoreLimits',
      type: '{ creates: number; left: number; bodyChars: number }',
      category: 'Story Config',
      description:
        "The Lore task's limits: the lore rows one close may create (`creates`), the app's cap, where 0 means the close creates none and the task is offered no create; how many it still may, earlier parts counted (`left`); and the characters a new row's body may hold, which is also the most a close's updates may grow a body by in all (`bodyChars`). Only a close task's render sets it.",
    },
    {
      name: 'closeUpkeepRows',
      type: "{ id: string; kind: 'character' | 'location' | 'item' | 'faction'; name: string; status: 'active' | 'staged'; description: string; keywords: string[]; condition: string; placement: string; inScene: boolean }[]",
      category: 'Entities',
      description:
        "The Upkeep task's starting rows: the entities not retired that the task's turns name by name or keyword while their scene was elsewhere (`inScene` false), then the places and items in those turns' scene with no keywords or a blank description (`inScene` true), each set by name. `id` is the short id (c1, l1, i1, f1…); the fields are as stored, a full id in them as its short id, a missing text an empty string. `description` and `condition` are a place's or an item's, `placement` a place's (`under <name> (<id>)`, `top level` or `unplaced`); another kind leaves them empty. Only a close task's render sets it.",
    },
    {
      name: 'closeUpkeepHappenings',
      type: '{ id: string; title: string }[]',
      category: 'Plot',
      description:
        "The Upkeep task's starting happenings: those set at one of the task's turns or made from one, not yet common knowledge, by title. `id` is the short id (hp1, hp2…). Only a close task's render sets it.",
    },
    {
      name: 'closeLifecycleRows',
      type: "{ id: string; kind: 'character' | 'item' | 'faction'; name: string; status: string; retiredReason: string; collision: string }[]",
      category: 'Entities',
      description:
        "The Lifecycle task's starting rows: the active characters and items in the scene of a turn the task reads, the active characters, items and factions whose name or a keyword those turns mention, and the active factions those characters belong to, less a character a reply after the part's last turn still has in its scene; never a place. Characters, then items, then factions, each by name. `id` is the short id (c1, i1, f1…); `retiredReason` is set only on a retired row, so it is empty on every starting row; `collision` is the row's flag as its partner's short id, quoted name and reason, marked dormant when it no longer holds, and empty when the row holds none. Only a close task's render sets it.",
    },
    {
      name: 'closeAwarenessRows',
      type: "{ happening: { id: string; title: string }; rows: { id: string; character: { id: string; name: string }; decayResistance: number | null; source: string; learnedAt: string; list: 'chapter' | 'frequent' }[] }[]",
      category: 'Plot',
      description:
        "The Awareness task's starting rows, under their happening, by title: the chapter's, each learned at one of its turns (`list` 'chapter'), then the high-frequency set, at most a fixed number of the rows retrieval drew on most since the last close (`list` 'frequent'), each by character name; a row in both is the chapter's, and a common-knowledge happening's row is never listed. `id` is the row's short id (aw1, aw2…), a happening's and a character's theirs (hp1, c1…); `decayResistance` is the row's pin, null when unset; `learnedAt` is the turn id it was learned at, empty when unrecorded; `source` as stored, empty when missing. Never the retrieval count. Only a close task's render sets it.",
    },
    {
      name: 'closeChapterSummary',
      type: 'string',
      category: 'Story',
      description:
        "The summary of the chapter being closed, as its metadata call wrote it; empty when its row holds none. Only a close task's render sets it.",
    },
    {
      name: 'closeChapterTurns',
      type: '{ first: string; last: string }',
      category: 'Story',
      description:
        "The first and last turn ids of the chapter being closed (t1 and its last), so a task that shows no prose can name the turns it may read and cite. Only a close task's render sets it.",
    },
    {
      name: 'boundaryCandidates',
      type: '{ turn: string; position: number; opening: string; closing: string | null }[]',
      category: 'Story',
      description:
        "Boundary selection's candidates, oldest first: the open region's replies where the chapter would hold from half a threshold to one and a half, never the newest. `turn` is its turn id (t1, t2…), numbering the candidates alone, per call; `position` is its entry's; `opening` and `closing` are its first and last sentences on one line each, cut to a cap, `closing` null for a reply of one sentence. Only boundary selection's render sets it.",
    },
    {
      name: 'boundaryLengthFrom',
      type: 'number',
      category: 'Story Config',
      description:
        "The low bound, inclusive, of the length a chapter ending on a listed turn would have: half the story's chapter threshold, rounded up. Only boundary selection's render sets it.",
    },
    {
      name: 'boundaryLengthTo',
      type: 'number',
      category: 'Story Config',
      description:
        "The high bound, inclusive, of the length a chapter ending on a listed turn would have: one and a half times the story's chapter threshold, rounded down. Only boundary selection's render sets it.",
    },
    {
      name: 'boundaryActiveThreads',
      type: '{ title: string }[]',
      category: 'Plot',
      description:
        "The branch's active threads, each by title on one line; pending ones are left out. No ids. Only boundary selection's render sets it.",
    },
  ],
  staticContent: [],
} as const satisfies Record<ContextGroup, readonly VariableDef[]>

/** The names a group defines, so that an entry naming another one doesn't compile. */
type VariableName<Group extends ContextGroup> = (typeof DEFINITIONS)[Group][number]['name']

export const VARIABLES: Readonly<Record<ContextGroup, readonly VariableDef[]>> = DEFINITIONS

export const TEMPLATE_GROUPS = {
  [TEMPLATE_IDS.perTurnNarrative]: 'generationContext',
  [TEMPLATE_IDS.piggybackFallbackClassifier]: 'generationContext',
  [TEMPLATE_IDS.periodicClassifier]: 'classifierContext',
  [TEMPLATE_IDS.suggestionRefresh]: 'generationContext',
  [TEMPLATE_IDS.chapterBoundary]: 'chapter',
  [TEMPLATE_IDS.chapterMetadata]: 'chapter',
  [TEMPLATE_IDS.chapterMetadataPart]: 'chapter',
  [TEMPLATE_IDS.chapterMetadataMerge]: 'chapter',
  [TEMPLATE_IDS.closeHappenings]: 'chapter',
  [TEMPLATE_IDS.closeAwareness]: 'chapter',
  [TEMPLATE_IDS.closeLore]: 'chapter',
  [TEMPLATE_IDS.closeIdentity]: 'chapter',
  [TEMPLATE_IDS.closeThreads]: 'chapter',
  [TEMPLATE_IDS.closeUpkeep]: 'chapter',
  [TEMPLATE_IDS.closeLifecycle]: 'chapter',
  [TEMPLATE_IDS.wizardOpening]: 'wizard',
  [TEMPLATE_IDS.wizardOpeningRefine]: 'wizard',
  [TEMPLATE_IDS.wizardTitleChips]: 'wizard',
  [TEMPLATE_IDS.wizardDescription]: 'wizard',
  [TEMPLATE_IDS.wizardDescriptionRefine]: 'wizard',
  [TEMPLATE_IDS.wizardLore]: 'wizard',
  [TEMPLATE_IDS.wizardCast]: 'wizard',
  [TEMPLATE_IDS.wizardGenre]: 'wizard',
  [TEMPLATE_IDS.wizardGenreRefine]: 'wizard',
  [TEMPLATE_IDS.wizardTone]: 'wizard',
  [TEMPLATE_IDS.wizardToneRefine]: 'wizard',
  [TEMPLATE_IDS.wizardSetting]: 'wizard',
  [TEMPLATE_IDS.wizardSettingRefine]: 'wizard',
} as const satisfies Record<TemplateId, ContextGroup>

const namesDefinedIn = <Group extends ContextGroup>(group: Group): VariableName<Group>[] =>
  DEFINITIONS[group].map((v) => v.name as VariableName<Group>)

const WIZARD_STATE = [
  'definition',
  'leadEntityId',
  'lead',
  'startTime',
  'cast',
  'opening',
  'lore',
] as const
const CLOSE_TASK = ['mode', 'lead', 'closeWritesSoFar'] as const
const CLOSE_PROSE_TASK = [...CLOSE_TASK, 'closeTurns'] as const

/** The exact variables each template's render supplies, in `variablesForTemplate`'s order. */
export const TEMPLATE_VARIABLES: {
  readonly [Id in TemplateId]: readonly VariableName<(typeof TEMPLATE_GROUPS)[Id]>[]
} = {
  [TEMPLATE_IDS.perTurnNarrative]: namesDefinedIn('generationContext'),
  [TEMPLATE_IDS.piggybackFallbackClassifier]: namesDefinedIn('generationContext'),
  [TEMPLATE_IDS.periodicClassifier]: namesDefinedIn('classifierContext'),
  [TEMPLATE_IDS.suggestionRefresh]: namesDefinedIn('generationContext'),
  [TEMPLATE_IDS.chapterBoundary]: [
    'boundaryCandidates',
    'boundaryLengthFrom',
    'boundaryLengthTo',
    'boundaryActiveThreads',
  ],
  [TEMPLATE_IDS.chapterMetadata]: [
    'entries',
    'previousChapterSummary',
    'threads',
    'mode',
    'lead',
    'narration',
  ],
  [TEMPLATE_IDS.chapterMetadataPart]: [
    'entries',
    'previousChapterSummary',
    'threads',
    'mode',
    'lead',
    'narration',
  ],
  [TEMPLATE_IDS.chapterMetadataMerge]: ['partSummaries', 'previousChapterSummary', 'threads'],
  [TEMPLATE_IDS.closeHappenings]: [...CLOSE_TASK, 'closeHappeningClusters'],
  [TEMPLATE_IDS.closeAwareness]: [
    ...CLOSE_TASK,
    'closeAwarenessRows',
    'closeChapterSummary',
    'closeChapterTurns',
  ],
  [TEMPLATE_IDS.closeLore]: [...CLOSE_PROSE_TASK, 'closeLore', 'closeLoreLimits'],
  [TEMPLATE_IDS.closeIdentity]: [
    ...CLOSE_PROSE_TASK,
    'closeCharacters',
    'closeFactions',
    'closeSoftCaps',
  ],
  [TEMPLATE_IDS.closeThreads]: [...CLOSE_PROSE_TASK, 'closeThreads'],
  [TEMPLATE_IDS.closeUpkeep]: [...CLOSE_PROSE_TASK, 'closeUpkeepRows', 'closeUpkeepHappenings'],
  [TEMPLATE_IDS.closeLifecycle]: [...CLOSE_PROSE_TASK, 'closeLifecycleRows'],
  [TEMPLATE_IDS.wizardOpening]: [...WIZARD_STATE, 'guidance'],
  [TEMPLATE_IDS.wizardOpeningRefine]: [...WIZARD_STATE, 'current', 'instruction'],
  [TEMPLATE_IDS.wizardTitleChips]: [...WIZARD_STATE, 'guidance'],
  [TEMPLATE_IDS.wizardDescription]: [...WIZARD_STATE, 'guidance'],
  [TEMPLATE_IDS.wizardDescriptionRefine]: [...WIZARD_STATE, 'current', 'instruction'],
  [TEMPLATE_IDS.wizardLore]: [...WIZARD_STATE, 'guidance', 'suggested'],
  [TEMPLATE_IDS.wizardCast]: [...WIZARD_STATE, 'guidance', 'suggested'],
  [TEMPLATE_IDS.wizardGenre]: [...WIZARD_STATE, 'guidance'],
  [TEMPLATE_IDS.wizardGenreRefine]: [...WIZARD_STATE, 'current', 'instruction'],
  [TEMPLATE_IDS.wizardTone]: [...WIZARD_STATE, 'guidance'],
  [TEMPLATE_IDS.wizardToneRefine]: [...WIZARD_STATE, 'current', 'instruction'],
  [TEMPLATE_IDS.wizardSetting]: [...WIZARD_STATE, 'guidance'],
  [TEMPLATE_IDS.wizardSettingRefine]: [...WIZARD_STATE, 'current', 'instruction'],
}

/** The definitions of the variables `id`'s render supplies, in its entry's order. */
export function variablesForTemplate(id: TemplateId): readonly VariableDef[] {
  const defined = VARIABLES[TEMPLATE_GROUPS[id]]
  // Always found: an entry's type admits only the names its group defines.
  return TEMPLATE_VARIABLES[id].flatMap((name) => defined.find((v) => v.name === name) ?? [])
}

export function variableNamesForTemplate(id: TemplateId): ReadonlySet<string> {
  return new Set(TEMPLATE_VARIABLES[id])
}

const variablesFiledUnder = (displayGroup: DisplayGroupName): readonly string[] => [
  ...new Set(
    CONTEXT_GROUPS.flatMap((group) => VARIABLES[group])
      .filter((v) => v.category === displayGroup)
      .map((v) => v.name),
  ),
]

/** The variables each display group shows, by `category`; a name several context groups define, once. */
export const DISPLAY_GROUPS: Readonly<Record<DisplayGroupName, readonly string[]>> =
  Object.fromEntries(
    DISPLAY_GROUP_NAMES.map((name) => [name, variablesFiledUnder(name)]),
  ) as Record<DisplayGroupName, readonly string[]>

/** What the validators check against; a test passes a fixture in place of the shipped one. */
export type PromptRegistry = {
  readonly templateGroups: Readonly<Record<string, ContextGroup>>
  readonly variables: Readonly<Record<ContextGroup, readonly VariableDef[]>>
  readonly templateVariables: Readonly<Record<string, readonly string[]>>
  readonly displayGroups: Readonly<Partial<Record<DisplayGroupName, readonly string[]>>>
}

export const PROMPT_REGISTRY: PromptRegistry = {
  templateGroups: TEMPLATE_GROUPS,
  variables: VARIABLES,
  templateVariables: TEMPLATE_VARIABLES,
  displayGroups: DISPLAY_GROUPS,
}

export type RegistryIssue =
  | { kind: 'unmapped-template'; id: string }
  | { kind: 'missing-template-variables'; id: string }
  | { kind: 'unknown-template-variable'; id: string; name: string }
  | { kind: 'duplicate-template-variable'; id: string; name: string }
  | { kind: 'duplicate-group-variable'; group: ContextGroup; name: string }
  | { kind: 'orphan-group-variable'; group: ContextGroup; name: string }
  | { kind: 'dangling-display-variable'; displayGroup: string; name: string }
  | { kind: 'ungrouped-variable'; name: string }

// A plain lookup of an id like `constructor` would find Object.prototype's.
function ownValue<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined
}

function repeated(names: readonly string[]): Set<string> {
  return new Set(names.filter((name, index) => names.indexOf(name) !== index))
}

/**
 * The registry against itself: `templateIds` in the order given, then its groups, then its display
 * groups. Orphans are judged over the registry's own templates, whichever ids are given.
 */
export function validateRegistry(
  templateIds: readonly string[],
  registry: PromptRegistry = PROMPT_REGISTRY,
): RegistryIssue[] {
  const { templateGroups, variables, templateVariables, displayGroups } = registry
  const issues: RegistryIssue[] = []

  for (const id of templateIds) {
    const group = ownValue(templateGroups, id)
    const entry = ownValue(templateVariables, id)
    if (group === undefined) issues.push({ kind: 'unmapped-template', id })
    if (entry === undefined) {
      issues.push({ kind: 'missing-template-variables', id })
      continue
    }
    if (group !== undefined) {
      const known = new Set(variables[group].map((v) => v.name))
      for (const name of new Set(entry)) {
        if (!known.has(name)) issues.push({ kind: 'unknown-template-variable', id, name })
      }
    }
    for (const name of repeated(entry)) {
      issues.push({ kind: 'duplicate-template-variable', id, name })
    }
  }

  for (const group of CONTEXT_GROUPS) {
    const names = variables[group].map((v) => v.name)
    for (const name of repeated(names)) {
      issues.push({ kind: 'duplicate-group-variable', group, name })
    }
    const members = Object.keys(templateGroups).filter((id) => templateGroups[id] === group)
    if (members.length === 0) continue
    const listed = new Set(members.flatMap((id) => ownValue(templateVariables, id) ?? []))
    for (const name of new Set(names)) {
      if (!listed.has(name)) issues.push({ kind: 'orphan-group-variable', group, name })
    }
  }

  const defined = new Set(Object.values(variables).flatMap((defs) => defs.map((v) => v.name)))
  for (const [displayGroup, names] of Object.entries(displayGroups)) {
    for (const name of names) {
      if (!defined.has(name)) issues.push({ kind: 'dangling-display-variable', displayGroup, name })
    }
  }
  const displayed = new Set(Object.values(displayGroups).flat())
  for (const name of defined) {
    if (!displayed.has(name)) issues.push({ kind: 'ungrouped-variable', name })
  }
  return issues
}
