import { sql, type SQL } from 'drizzle-orm'

import {
  appSettings,
  appSettingsConfigSchema,
  isStoryMode,
  storySettingsPartialSchema,
  type DbCtx,
  type SqlOp,
  type StoryMode,
  type StorySettings,
  type SuggestionCategory,
} from '@/lib/db'
import type { AppSettingsSnapshot } from '@/lib/stores'

import { jsonArg } from './json-write'
import { appSettingsUpdateOp } from './persist'

/** The story settings App Settings · Story Defaults edits. No other key may reach its patch. */
export type DefaultStorySettingsKey =
  | 'chapterTokenThreshold'
  | 'chapterAutoClose'
  | 'fullChapterInBuffer'
  | 'partialChapterBuffer'
  | 'protectedBuffer'
  | 'classifierContextEntries'
  | 'classifierCadence'
  | 'classifierMentionedPlaces'
  | 'piggybackMode'
  | 'retrievalBudgets'
  | 'keywordRetrieval'
  | 'composerModesEnabled'
  | 'composerWrapPov'
  | 'suggestionsEnabled'
  | 'suggestionCount'

export const DEFAULT_STORY_SETTINGS_KEYS = {
  chapterTokenThreshold: true,
  chapterAutoClose: true,
  fullChapterInBuffer: true,
  partialChapterBuffer: true,
  protectedBuffer: true,
  classifierContextEntries: true,
  classifierCadence: true,
  classifierMentionedPlaces: true,
  piggybackMode: true,
  retrievalBudgets: true,
  keywordRetrieval: true,
  composerModesEnabled: true,
  composerWrapPov: true,
  suggestionsEnabled: true,
  suggestionCount: true,
} satisfies Record<DefaultStorySettingsKey, true>

/** `remove` puts a key back to the code default, which an absent key follows. */
export type DefaultStorySettingsPatch = {
  readonly set?: Readonly<Partial<Pick<StorySettings, DefaultStorySettingsKey>>>
  readonly remove?: readonly DefaultStorySettingsKey[]
}

export type StoryDefaultsOp =
  | { readonly kind: 'patch-default-story-settings'; readonly patch: DefaultStorySettingsPatch }
  | {
      readonly kind: 'set-default-suggestion-categories'
      readonly mode: StoryMode
      /** The mode's whole list; an empty one reads as not configured. */
      readonly categories: readonly SuggestionCategory[]
    }
  | { readonly kind: 'set-lore-create-cap'; readonly value: number }

/** The stored values these ops change. */
export type HeldStoryDefaults = Pick<
  AppSettingsSnapshot,
  'defaultStorySettings' | 'defaultSuggestionCategories' | 'closeLoreCreateCap'
>

type ParsedOp =
  | {
      readonly kind: 'patch-default-story-settings'
      readonly set: Readonly<Partial<Pick<StorySettings, DefaultStorySettingsKey>>>
      readonly remove: readonly DefaultStorySettingsKey[]
    }
  | {
      readonly kind: 'set-default-suggestion-categories'
      readonly mode: StoryMode
      readonly categories: readonly SuggestionCategory[]
    }
  | { readonly kind: 'set-lore-create-cap'; readonly value: number }

declare const planned: unique symbol

/**
 * An op checked and parsed: what its statement writes. Minted by `planStoryDefaultsOp` alone: a raw
 * cap or palette op has the same fields.
 */
export type PlannedStoryDefaultsOp = ParsedOp & { readonly [planned]: true }

const minted = (op: ParsedOp) => op as PlannedStoryDefaultsOp

type Planned = { planned: PlannedStoryDefaultsOp; held: HeldStoryDefaults }

// The patch type is a compile-time claim: a key cast past it could overwrite what the default
// embedder's card owns. `hasOwn`, since `in` would admit an inherited name.
function assertAllowed(key: string): asserts key is DefaultStorySettingsKey {
  if (!Object.hasOwn(DEFAULT_STORY_SETTINGS_KEYS, key)) {
    throw new Error(`A story defaults patch can't touch "${key}"`)
  }
}

function planPatch(held: HeldStoryDefaults, patch: DefaultStorySettingsPatch): Planned {
  // An explicit undefined typechecks under Partial and has no JSON form: it leaves the key as is.
  const set = Object.fromEntries(
    Object.entries(patch.set ?? {}).filter(([, value]) => value !== undefined),
  )
  const remove = patch.remove ?? []
  for (const key of Object.keys(set)) assertAllowed(key)
  for (const key of remove) {
    assertAllowed(key)
    if (Object.hasOwn(set, key)) {
      throw new Error(`A story defaults patch both sets and removes "${key}"`)
    }
  }
  const defaultStorySettings = storySettingsPartialSchema.parse(
    Object.fromEntries(
      Object.entries({ ...held.defaultStorySettings, ...set }).filter(
        ([key]) => !(remove as readonly string[]).includes(key),
      ),
    ),
  )
  const parsed = Object.fromEntries(
    Object.entries(defaultStorySettings).filter(([key]) => Object.hasOwn(set, key)),
  ) as Partial<Pick<StorySettings, DefaultStorySettingsKey>>
  return {
    planned: minted({ kind: 'patch-default-story-settings', set: parsed, remove }),
    held: { ...held, defaultStorySettings },
  }
}

/**
 * `op` applied to `held` and parsed, with the working copy the next op plans against. Throws,
 * before any SQL, on a key the patch may not touch, a mode no story has and a value the schema
 * refuses.
 */
export function planStoryDefaultsOp(held: HeldStoryDefaults, op: StoryDefaultsOp): Planned {
  switch (op.kind) {
    case 'patch-default-story-settings':
      return planPatch(held, op.patch)
    case 'set-default-suggestion-categories': {
      const { mode } = op
      // The config schema strips a mode it has no list for: its parse would let a cast one through.
      if (!isStoryMode(mode)) throw new Error(`No story mode "${String(mode)}"`)
      const palettes = appSettingsConfigSchema.shape.defaultSuggestionCategories.parse({
        ...held.defaultSuggestionCategories,
        [mode]: op.categories,
      })
      return {
        planned: minted({ kind: op.kind, mode, categories: palettes[mode] }),
        held: { ...held, defaultSuggestionCategories: palettes },
      }
    }
    case 'set-lore-create-cap': {
      // The column has no CHECK, so this parse is the only bound on what a save writes.
      const value = appSettingsConfigSchema.shape.closeLoreCreateCap.parse(op.value)
      return {
        planned: minted({ kind: op.kind, value }),
        held: { ...held, closeLoreCreateCap: value },
      }
    }
  }
}

const jsonPath = (key: string): SQL => sql`${`$.${key}`}`

// Key by key over the column, never the column built in JS: a write to another key that landed
// since the store was read survives. json_set, not json_patch, which would merge a group's keys.
function patchExpr({
  set,
  remove,
}: Extract<PlannedStoryDefaultsOp, { kind: 'patch-default-story-settings' }>): SQL {
  let expr: SQL = sql`${appSettings.defaultStorySettings}`
  if (remove.length > 0) {
    const paths = remove.map((key) => jsonPath(key))
    expr = sql`json_remove(${expr}, ${sql.join(paths, sql`, `)})`
  }
  const values = Object.entries(set).map(([key, value]) => sql`${jsonPath(key)}, ${jsonArg(value)}`)
  return values.length === 0 ? expr : sql`json_set(${expr}, ${sql.join(values, sql`, `)})`
}

export function storyDefaultsStatement(db: DbCtx['db'], op: PlannedStoryDefaultsOp): SqlOp {
  switch (op.kind) {
    case 'patch-default-story-settings':
      return appSettingsUpdateOp(db, { defaultStorySettings: patchExpr(op) })
    case 'set-default-suggestion-categories':
      return appSettingsUpdateOp(db, {
        defaultSuggestionCategories: sql`json_set(${appSettings.defaultSuggestionCategories}, ${jsonPath(op.mode)}, ${jsonArg(op.categories)})`,
      })
    case 'set-lore-create-cap':
      return appSettingsUpdateOp(db, { closeLoreCreateCap: op.value })
  }
}
