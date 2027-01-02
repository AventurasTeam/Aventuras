import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { lightCapturePayload } from '@/components/diagnostics/probe/fixtures/light-capture'
import {
  modelProfileSchema,
  providerInstanceSchema,
  SOURCE_TABLES,
  type AgentId,
  type ModelSettings,
  type ProbeCapturePayload,
  type ProviderInstance,
  type ReasoningLevel,
} from '@/lib/db'
import { ACTION_EXCERPT_LENGTH, buildCaptureSummary, compressPayload } from '@/lib/probe'

import { installEmbedderModel } from './embedder'

const REPO_ROOT = join(__dirname, '..', '..')

// Remove a seeded temp dir; safe to call more than once (launchApp also removes
// it on close). Specs call it in afterAll so a setup failure between seed and
// launch doesn't orphan the dir.
export function removeUserDataDir(dir: string | undefined): void {
  if (dir) rmSync(dir, { recursive: true, force: true })
}

// Every launch refreshes each provider's model list. The dataset's endpoint is the dev mock's port,
// so a fixture left on it would list a running `pnpm mock`'s models; port 9 serves nothing.
export const E2E_CLOSED_ENDPOINT = 'http://127.0.0.1:9/v1'

// Build a throwaway Electron userData dir seeded with the dev fixture. The DB
// lands at <dir>/aventuras.db — exactly where getDbFilePath() resolves under
// --user-data-dir — so a launched app opens it with zero product changes.
// Reuses scripts/seed (migrations + Zod-validated dataset) rather than
// duplicating the seed path. Per-worker isolation comes for free: each call
// mints its own temp dir. See docs/testing.md → Fixture + seed contract.
export function createSeededUserDataDir(): { userDataDir: string; dbPath: string } {
  const userDataDir = mkdtempSync(join(tmpdir(), 'aventuras-e2e-'))
  const dbPath = join(userDataDir, 'aventuras.db')
  try {
    execFileSync('pnpm', ['db:seed', dbPath], { cwd: REPO_ROOT, stdio: 'pipe' })
    setProviderEndpoint(dbPath, E2E_CLOSED_ENDPOINT)
  } catch (err) {
    // Don't orphan the dir if seeding fails after mkdtemp.
    removeUserDataDir(userDataDir)
    throw err
  }
  return { userDataDir, dbPath }
}

/** A temp userData with no database (the app migrates and inserts the singleton, stamp null) and
 *  the fixture embedder installed; removes the dir if the install rejects. */
export async function createFreshUserDataDir(): Promise<{ userDataDir: string; dbPath: string }> {
  const userDataDir = mkdtempSync(join(tmpdir(), 'aventuras-e2e-'))
  try {
    await installEmbedderModel(userDataDir)
  } catch (err) {
    removeUserDataDir(userDataDir)
    throw err
  }
  // Where getDbFilePath() resolves under --user-data-dir; nothing is there until the app starts.
  return { userDataDir, dbPath: join(userDataDir, 'aventuras.db') }
}

// Read, change and write back the providers blob; runs before launch so boot reads the result.
function updateProviders<P>(dbPath: string, change: (providers: P[]) => void): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT providers FROM app_settings WHERE id = 'singleton'`).get() as {
      providers: string
    }
    const providers = JSON.parse(row.providers) as P[]
    change(providers)
    db.prepare(`UPDATE app_settings SET providers = ? WHERE id = 'singleton'`).run(
      JSON.stringify(providers),
    )
  } finally {
    db.close()
  }
}

// Repoint every openai-compatible provider at the mock server.
export function setProviderEndpoint(dbPath: string, url: string): void {
  updateProviders<{ type: string; endpoint?: string }>(dbPath, (providers) => {
    for (const provider of providers) {
      if (provider.type === 'openai-compatible') provider.endpoint = url
    }
  })
}

// A set key goes out as a Bearer header, which makes a cross-origin catalog call preflight first;
// the fixture's key is empty. Runs before launch.
export function setProviderApiKey(dbPath: string, apiKey: string): void {
  updateProviders<{ type: string; apiKey: string }>(dbPath, (providers) => {
    const targets = providers.filter((provider) => provider.type === 'openai-compatible')
    // Unwritten, the catalog call sends no preflight, the one thing a CORS spec exists to exercise.
    if (targets.length === 0) {
      throw new Error('cannot set the API key: the fixture has no openai-compatible provider')
    }
    for (const provider of targets) provider.apiKey = apiKey
  })
}

// Add a custom model id to every openai-compatible provider, so the Models tab offers a second id
// that can't be confused with the one the seeded profile resolves to. The picker's
// `providerSources` (components/compounds/provider-model-picker-sources.ts) merges customModelIds
// into its catalog, so no cachedModels entry is needed. Runs before launch.
export function addProviderCustomModel(dbPath: string, modelId: string): void {
  updateProviders<{ type: string; customModelIds?: string[] }>(dbPath, (providers) => {
    const targets = providers.filter((provider) => provider.type === 'openai-compatible')
    // Untouched write-back would surface later as a picker-option timeout, not a seed gap.
    if (targets.length === 0) {
      throw new Error(`cannot add ${modelId}: the fixture has no openai-compatible provider`)
    }
    for (const provider of targets) {
      provider.customModelIds = [...(provider.customModelIds ?? []), modelId]
    }
  })
}

// An openai-compatible row never reads context_length, the window the opt-in harness catalog
// lists, so a spec makes a model's window known through the user's figure. Runs before launch.
export function setContextWindowOverride(dbPath: string, modelId: string, tokens: number): void {
  updateProviders<{
    type: string
    contextWindowOverrides?: Record<string, number>
  }>(dbPath, (providers) => {
    const targets = providers.filter((provider) => provider.type === 'openai-compatible')
    // An unwritten figure leaves the window unknown, where the check never refuses: the spec
    // would time out waiting for a refusal, reading as a product bug.
    if (targets.length === 0) {
      throw new Error(
        `cannot set ${modelId}'s window: the fixture has no openai-compatible provider`,
      )
    }
    for (const provider of targets) {
      provider.contextWindowOverrides = { ...provider.contextWindowOverrides, [modelId]: tokens }
    }
  })
}

// The seeded provider has no `cachedAt`; a `Clear model cache` spec writes one first (the closed
// endpoint's launch refresh fails and keeps it). Runs before launch.
export function setProviderModelCache(
  dbPath: string,
  cache: { cachedAt: number; models: { id: string; listed?: true }[] },
): void {
  updateProviders<{
    id: string
    cachedAt?: number
    cachedModels?: { id: string; listed?: true }[]
  }>(dbPath, (providers) => {
    const target = providers.find((provider) => provider.id === 'prov_local')
    // Unwritten, the clear would have nothing to remove and its assertion would pass on the seed.
    if (target === undefined) {
      throw new Error('cannot seed a model cache: the fixture has no prov_local')
    }
    target.cachedAt = cache.cachedAt
    target.cachedModels = cache.models
  })
}

// Add `modelId` to prov_local's Embedding models as a user's add leaves it: a custom id with its
// `embedding` override, so it resolves embedding-capable with no cached entry. Runs before launch.
export function addProviderEmbeddingModel(dbPath: string, modelId: string): void {
  updateProviders<{
    id: string
    customModelIds?: string[]
    capabilityOverrides?: Record<string, Record<string, unknown>>
  }>(dbPath, (providers) => {
    const target = providers.find((provider) => provider.id === 'prov_local')
    // Unwritten, no picker lists the model and the spec times out on an option that never renders.
    if (target === undefined) {
      throw new Error(`cannot add ${modelId}: the fixture has no prov_local`)
    }
    target.customModelIds = [...(target.customModelIds ?? []), modelId]
    target.capabilityOverrides = {
      ...target.capabilityOverrides,
      [modelId]: { ...target.capabilityOverrides?.[modelId], embedding: true },
    }
  })
}

// Put a story on a provider embedder at its native dimension: no `effectiveDim`. Runs before launch.
export function setStoryProviderEmbedder(
  dbPath: string,
  storyId: string,
  providerId: string,
  modelId: string,
): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT settings FROM stories WHERE id = ?`).get(storyId) as
      | { settings: string }
      | undefined
    if (row === undefined) throw new Error(`${storyId} is missing from the fixture`)
    const settings = JSON.parse(row.settings) as Record<string, unknown>
    settings.embeddingBackend = 'provider'
    settings.embedding_provider_id = providerId
    settings.embedding_model_id = modelId
    delete settings.effectiveDim
    db.prepare(`UPDATE stories SET settings = ? WHERE id = ?`).run(
      JSON.stringify(settings),
      storyId,
    )
  } finally {
    db.close()
  }
}

// Moves the app default off the seeded stories' model, all the story-open upgrade prompt asks
// about; null unsets it, which story creation refuses. Runs before launch.
export function setAppEmbeddingModelId(dbPath: string, modelId: string | null): void {
  const db = new DatabaseSync(dbPath)
  try {
    const { changes } = db
      .prepare(`UPDATE app_settings SET embedding_model_id = ? WHERE id = 'singleton'`)
      .run(modelId)
    // A zero-row update leaves the default equal to every seeded story's model,
    // where the prompt correctly never fires — a seed gap that would surface much
    // later as a prompt that never appeared, reading as a broken product gate.
    if (changes !== 1) {
      throw new Error(`cannot set the app embedding default: expected 1 row, updated ${changes}`)
    }
  } finally {
    db.close()
  }
}

// Store a UI language as a removed locale or a hand-edited row would leave it. Runs before launch.
export function setStoredUiLanguage(dbPath: string, code: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    const { changes } = db
      .prepare(`UPDATE app_settings SET ui_language = ? WHERE id = 'singleton'`)
      .run(code)
    // Unwritten, the row keeps its seeded code and the spec boots a language every build bundles.
    if (changes !== 1) {
      throw new Error(`cannot set ui_language: expected 1 row, updated ${changes}`)
    }
  } finally {
    db.close()
  }
}

/** Sets the app-wide cap on lore rows a close creates. Runs before launch. */
export function setCloseLoreCreateCap(dbPath: string, cap: number): void {
  const db = new DatabaseSync(dbPath)
  try {
    const { changes } = db
      .prepare(`UPDATE app_settings SET close_lore_create_cap = ? WHERE id = 'singleton'`)
      .run(cap)
    // Unwritten, the close runs at the default and offers create_lore, reading as a product bug.
    if (changes !== 1) {
      throw new Error(`cannot set close_lore_create_cap: expected 1 row, updated ${changes}`)
    }
  } finally {
    db.close()
  }
}

// Turn the diagnostics gate on. Off in the defaults, and the Actions menu drops
// capability-gated entries rather than disabling them, so the Diagnostics Hub
// row — the only route jump that menu owns — is absent without this.
export function enableDiagnostics(dbPath: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT diagnostics FROM app_settings WHERE id = 'singleton'`).get() as {
      diagnostics: string
    }
    const diagnostics = JSON.parse(row.diagnostics) as Record<string, boolean>
    diagnostics.enabled = true
    db.prepare(`UPDATE app_settings SET diagnostics = ? WHERE id = 'singleton'`).run(
      JSON.stringify(diagnostics),
    )
  } finally {
    db.close()
  }
}

// Set a profile's structuredOutput mode (auto | force-on | force-off). force-on
// routes structured calls through native response_format instead of the
// prompt-injected schema. Runs before launch.
export function setProfileStructuredOutput(
  dbPath: string,
  profileId: string,
  mode: 'auto' | 'force-on' | 'force-off',
): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT profiles FROM app_settings WHERE id = 'singleton'`).get() as {
      profiles: string
    }
    const profiles = JSON.parse(row.profiles) as { id: string; structuredOutput?: string }[]
    for (const profile of profiles) {
      if (profile.id === profileId) profile.structuredOutput = mode
    }
    db.prepare(`UPDATE app_settings SET profiles = ? WHERE id = 'singleton'`).run(
      JSON.stringify(profiles),
    )
  } finally {
    db.close()
  }
}

// Runs before launch so boot reads the change.
function updateProfile(
  dbPath: string,
  profileId: string,
  change: (profile: Record<string, unknown>) => void,
): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT profiles FROM app_settings WHERE id = 'singleton'`).get() as {
      profiles: string
    }
    const profiles = JSON.parse(row.profiles) as Record<string, unknown>[]
    const target = profiles.find((profile) => profile.id === profileId)
    // Unwritten, the call goes out without the setting and the spec's body assertion fails much
    // later, reading as a product bug rather than a seed gap.
    if (target === undefined) {
      throw new Error(`cannot change ${profileId}: the fixture has no such profile`)
    }
    change(target)
    db.prepare(`UPDATE app_settings SET profiles = ? WHERE id = 'singleton'`).run(
      JSON.stringify(profiles),
    )
  } finally {
    db.close()
  }
}

// A profile's custom JSON, merged over the body of every request it makes.
export function setProfileCustomJson(
  dbPath: string,
  profileId: string,
  customJson: Record<string, unknown>,
): void {
  updateProfile(dbPath, profileId, (profile) => {
    profile.customJson = customJson
  })
}

export function setProfileReasoning(
  dbPath: string,
  profileId: string,
  level: ReasoningLevel,
): void {
  updateProfile(dbPath, profileId, (profile) => {
    profile.reasoning = level
  })
}

/** Sets a profile's close switches; an absent key keeps its stored value. Runs before launch. */
export function setProfileCloseShape(
  dbPath: string,
  profileId: string,
  shape: Pick<ModelSettings, 'closeConversation' | 'closeTools'>,
): void {
  updateProfile(dbPath, profileId, (profile) => {
    Object.assign(profile, shape)
  })
}

/** Append an agent profile with no model, assigned to `assignTo` when given. Runs before launch. */
export function addAgentProfile(
  dbPath: string,
  profile: { id: string; name: string; assignTo?: AgentId },
): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db
      .prepare(`SELECT profiles, assignments FROM app_settings WHERE id = 'singleton'`)
      .get() as { profiles: string; assignments: string }
    const profiles = JSON.parse(row.profiles) as { id: string }[]
    // A second row under one id would read as the first to every lookup by id.
    if (profiles.some((existing) => existing.id === profile.id)) {
      throw new Error(`cannot add ${profile.id}: the fixture already has it`)
    }
    profiles.push(modelProfileSchema.parse({ id: profile.id, kind: 'agent', name: profile.name }))
    const assignments = JSON.parse(row.assignments) as Record<string, string>
    if (profile.assignTo !== undefined) assignments[profile.assignTo] = profile.id
    db.prepare(`UPDATE app_settings SET profiles = ?, assignments = ? WHERE id = 'singleton'`).run(
      JSON.stringify(profiles),
      JSON.stringify(assignments),
    )
  } finally {
    db.close()
  }
}

/**
 * Append a provider and make it `default_provider_id`. Parsed through the stored schema, since a
 * row it refuses boots into the settings recovery screen. Runs before launch.
 */
export function addDefaultProvider(
  dbPath: string,
  provider: { id: string; type: ProviderInstance['type']; endpoint: string; apiKey?: string },
): void {
  updateProviders<ProviderInstance>(dbPath, (providers) => {
    if (providers.some((existing) => existing.id === provider.id)) {
      throw new Error(`cannot add ${provider.id}: the fixture already has it`)
    }
    providers.push(
      providerInstanceSchema.parse({
        id: provider.id,
        type: provider.type,
        displayName: `E2E ${provider.type}`,
        apiKey: provider.apiKey ?? '',
        endpoint: provider.endpoint,
        favoriteModelIds: [],
      }),
    )
  })
  const db = new DatabaseSync(dbPath)
  try {
    const { changes } = db
      .prepare(`UPDATE app_settings SET default_provider_id = ? WHERE id = 'singleton'`)
      .run(provider.id)
    // Unwritten, a reset reads the seeded openai-compatible default and takes the no-defaults path.
    if (changes !== 1) {
      throw new Error(`cannot set the default provider: expected 1 row, updated ${changes}`)
    }
  } finally {
    db.close()
  }
}

// Before launch: a no-op today (the seed already leaves entities stale), kept
// idempotent for the day it doesn't. After launch it is not: rows an embed pass
// cleared go dirty again with their vectors intact, so the next pass revalidates
// them rather than re-embeds them.
export function markEntitiesEmbeddingStale(dbPath: string, branchId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.prepare(`UPDATE entities SET embedding_stale = 1 WHERE branch_id = ?`).run(branchId)
  } finally {
    db.close()
  }
}

const EMBEDDABLE_TABLES = Object.values(SOURCE_TABLES)

// Every embeddable table at once. A no-op today for the same reason as
// markEntitiesEmbeddingStale above. Runs before launch.
export function markBranchEmbeddingStale(dbPath: string, branchId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    for (const table of EMBEDDABLE_TABLES) {
      db.prepare(`UPDATE "${table}" SET embedding_stale = 1 WHERE branch_id = ?`).run(branchId)
    }
  } finally {
    db.close()
  }
}

/**
 * Marks a branch's embeddable rows clean so a non-open branch, which never drains, stays out of
 * the story's pill count (parked.md → Staleness pill on non-open branches). Runs before launch.
 */
export function markBranchEmbeddingClean(dbPath: string, branchId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    for (const table of EMBEDDABLE_TABLES) {
      db.prepare(`UPDATE "${table}" SET embedding_stale = 0 WHERE branch_id = ?`).run(branchId)
    }
  } finally {
    db.close()
  }
}

/** Prefix on every id `insertEmbeddableLoreRows` writes, so a spec can count the
 *  rows it handed a turn. Hazard: mnemonic lore ids under a substitutable prefix
 *  — the shape docs/testing.md → Fixture + seed contract exists to prevent —
 *  inert only while no prompt renders a lore id and no such turn completes. */
export const LORE_FILLER_ID_PREFIX = 'e2e_embed_filler_'

// ~2400 chars reaches the default model's 512-token truncation; longer buys no time.
const LORE_FILLER_BODY_CHARS = 2400
const LORE_FILLER_WORDS =
  'veilstone courier ledger sealed parcel bridge ward sigil toll coin bearer tally'.split(' ')

// Rotated at a constant token count: identical composites are the one shape a cache
// down the embed path could serve cheaply, and this fixture exists to be slow.
function loreFillerBody(index: number): string {
  const offset = index % LORE_FILLER_WORDS.length
  const phrase = `${[...LORE_FILLER_WORDS.slice(offset), ...LORE_FILLER_WORDS.slice(0, offset)].join(' ')} `
  return `${phrase.repeat(Math.ceil(LORE_FILLER_BODY_CHARS / phrase.length)).slice(0, LORE_FILLER_BODY_CHARS)} entry ${index}.`
}

/**
 * Append `count` stale lore rows to `branchId`, each body long enough that one
 * 16-text embed chunk costs real inference time. Must run AFTER launch, and only
 * once the story-open drain has settled: seeded before launch, that drain embeds
 * these rows itself, and seeded while it runs, the two race for them. Sound
 * because the app rereads lore per retrieval pass over its own connection.
 */
export function insertEmbeddableLoreRows(dbPath: string, branchId: string, count: number): void {
  const db = new DatabaseSync(dbPath)
  try {
    // The app owns the other connection; wait it out rather than fail mid-write.
    db.exec('PRAGMA busy_timeout = 10000')
    const insert = db.prepare(
      `INSERT INTO lore (id, branch_id, title, body, tags, keywords, injection_mode, priority, embedding_stale, created_at, updated_at)
       VALUES (?, ?, ?, ?, '[]', '[]', 'auto', 0, 1, 1, 1)`,
    )
    // IMMEDIATE, not deferred: the write lock is taken at BEGIN, so busy_timeout
    // covers the wait for it. A deferred upgrade mid-transaction does not.
    db.exec('BEGIN IMMEDIATE')
    try {
      for (let i = 0; i < count; i++) {
        insert.run(
          `${LORE_FILLER_ID_PREFIX}${i}`,
          branchId,
          `Filler dossier ${i}`,
          loreFillerBody(i),
        )
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } finally {
    db.close()
  }
}

// Leave a story mid-swap: the marker is exactly what a crash mid-phase-1 leaves
// behind, and the state the swap-paused pill exists to surface. Runs before launch.
export function markSwapPending(dbPath: string, storyId: string, targetModelId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.prepare(`UPDATE stories SET settings = json_patch(settings, json(?)) WHERE id = ?`).run(
      JSON.stringify({ embedding_swap_target: targetModelId }),
      storyId,
    )
  } finally {
    db.close()
  }
}

/** The story's one branch beside its current one; none or several throws. Runs before launch. */
export function otherBranchId(dbPath: string, storyId: string): string {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const story = db
      .prepare(`SELECT current_branch_id AS currentId FROM stories WHERE id = ?`)
      .get(storyId) as { currentId: string } | undefined
    if (story === undefined) throw new Error(`${storyId} is missing from the fixture`)
    const others = db
      .prepare(`SELECT id FROM branches WHERE story_id = ? AND id <> ?`)
      .all(storyId, story.currentId) as { id: string }[]
    if (others.length !== 1) {
      throw new Error(`expected one branch beside ${story.currentId}: ${others.length}`)
    }
    return others[0].id
  } finally {
    db.close()
  }
}

/**
 * Point the branch's own story at it, the one story column a switch writes; a missing branch
 * throws. Runs before launch.
 */
export function setCurrentBranch(dbPath: string, branchId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    const { changes } = db
      .prepare(
        `UPDATE stories SET current_branch_id = ?
          WHERE id = (SELECT story_id FROM branches WHERE id = ?)`,
      )
      .run(branchId, branchId)
    if (changes !== 1) throw new Error(`cannot make ${branchId} current: no such branch`)
  } finally {
    db.close()
  }
}

// A story missing from the fixture throws here; markSwapPending's json_patch would match no row.
function setStorySetting(dbPath: string, storyId: string, key: string, value: unknown): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT settings FROM stories WHERE id = ?`).get(storyId) as {
      settings: string
    }
    const settings = JSON.parse(row.settings) as Record<string, unknown>
    settings[key] = value
    db.prepare(`UPDATE stories SET settings = ? WHERE id = ?`).run(
      JSON.stringify(settings),
      storyId,
    )
  } finally {
    db.close()
  }
}

/** Set a story's stored mode or narration, leaving the rest of its definition. Runs before launch. */
export function setStoryDefinition(
  dbPath: string,
  storyId: string,
  patch: { mode?: 'adventure' | 'creative'; narration?: 'first' | 'second' | 'third' },
): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT definition FROM stories WHERE id = ?`).get(storyId) as
      | { definition: string | null }
      | undefined
    // Unwritten, the spec would run on the seeded mode and fail much later, reading as a product bug.
    if (row?.definition == null) throw new Error(`${storyId} has no definition in the fixture`)
    const definition = JSON.parse(row.definition) as Record<string, unknown>
    db.prepare(`UPDATE stories SET definition = ? WHERE id = ?`).run(
      JSON.stringify({ ...definition, ...patch }),
      storyId,
    )
  } finally {
    db.close()
  }
}

// Force the classifier to fire on the next committed turn. Runs before launch.
export function setClassifierCadence(dbPath: string, storyId: string, cadence: number): void {
  setStorySetting(dbPath, storyId, 'classifierCadence', cadence)
}

// Lower the story's chapter threshold so a short E2E turn crosses it. Runs before launch.
export function setChapterTokenThreshold(dbPath: string, storyId: string, tokens: number): void {
  setStorySetting(dbPath, storyId, 'chapterTokenThreshold', tokens)
}

// Story Settings → Chapter close's auto-close switch. Runs before launch.
export function setChapterAutoClose(dbPath: string, storyId: string, on: boolean): void {
  setStorySetting(dbPath, storyId, 'chapterAutoClose', on)
}

// Story Settings → Models: the whole `models` record as a Save writes it. Runs before launch.
export function setStoryModels(
  dbPath: string,
  storyId: string,
  models: Record<string, unknown>,
): void {
  setStorySetting(dbPath, storyId, 'models', models)
}

/**
 * Flag `modelId` as able or unable to call tools on every provider that caches it, as a catalog's
 * detection would (architecture.md → Detection). Throws when none caches it: the flag would stay
 * unknown, which runs, and a spec waiting on a refusal would time out. Runs before launch.
 */
export function setToolCalling(dbPath: string, modelId: string, value: boolean): void {
  updateProviders<{ cachedModels?: { id: string; capabilities?: Record<string, unknown> }[] }>(
    dbPath,
    (providers) => {
      const models = providers.flatMap((provider) =>
        (provider.cachedModels ?? []).filter((model) => model.id === modelId),
      )
      if (models.length === 0) {
        throw new Error(`cannot set ${modelId}'s toolCalling: no provider caches it`)
      }
      for (const model of models) model.capabilities = { ...model.capabilities, toolCalling: value }
    },
  )
}

// Story Settings → Classifier's "Create mentioned places" switch. Runs before launch.
export function setClassifierMentionedPlaces(dbPath: string, storyId: string, on: boolean): void {
  setStorySetting(dbPath, storyId, 'classifierMentionedPlaces', on)
}

// The fixture seeds 'on'; 'off' is what story-settings-defaults.ts gives a real story. Runs
// before launch.
export function setPiggybackMode(dbPath: string, storyId: string, mode: 'on' | 'off'): void {
  setStorySetting(dbPath, storyId, 'piggybackMode', mode)
}

function storyIdsOf(dbPath: string): string[] {
  const db = new DatabaseSync(dbPath)
  try {
    return (db.prepare(`SELECT id FROM stories`).all() as { id: string }[]).map((row) => row.id)
  } finally {
    db.close()
  }
}

/**
 * `setPiggybackMode` on every seeded story: 'off' sends each turn's state to the per-turn fallback
 * classifier (memory/piggyback.md → When piggyback fires). Throws on an empty fixture. Runs before
 * launch.
 */
export function setPiggybackModeForAllStories(dbPath: string, mode: 'on' | 'off'): void {
  const storyIds = storyIdsOf(dbPath)
  if (storyIds.length === 0) throw new Error('cannot set piggybackMode: the fixture has no story')
  for (const storyId of storyIds) setPiggybackMode(dbPath, storyId, mode)
}

// Arm the story half of the probe's two gates (the app half is enableDiagnostics).
// Both must be on before a turn writes a capture. Runs before launch.
export function enableStoryProbeMode(dbPath: string, storyId: string): void {
  setStorySetting(dbPath, storyId, 'probe_mode_active', true)
}

function parkWatermark(db: DatabaseSync, branchId: string, processedThrough: number): void {
  db.prepare(
    `UPDATE branches SET classifier_status = json_set(
       COALESCE(classifier_status, '{}'), '$.state', 'idle',
       '$.lastSuccessAt', NULL, '$.lastError', NULL, '$.processedThrough', ?)
     WHERE id = ?`,
  ).run(processedThrough, branchId)
}

/**
 * Append `count` filler turns (body embeds its position, stamped with the branch's lead)
 * and park the classifier watermark at `processedThrough`, leaving a backlog deeper than
 * the reader's entry window. Runs before launch.
 */
export function seedClassifierBacklog(
  dbPath: string,
  branchId: string,
  count: number,
  processedThrough: number,
): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db
      .prepare(`SELECT COALESCE(MAX(position), 0) AS p FROM story_entries WHERE branch_id = ?`)
      .get(branchId) as { p: number }
    // Two flagged rows read as no lead (data-model.md → The lead), so only one stamps.
    const leads = db
      .prepare(`SELECT id FROM entities WHERE branch_id = ? AND is_lead = 1`)
      .all(branchId) as { id: string }[]
    const metadata = leads.length === 1 ? JSON.stringify({ leadId: leads[0].id }) : '{}'
    const insert = db.prepare(
      `INSERT INTO story_entries (id, branch_id, position, kind, content, chapter_id, metadata, created_at)
       VALUES (?, ?, ?, 'ai_reply', ?, NULL, ?, 1)`,
    )
    for (let i = 1; i <= count; i++) {
      const position = row.p + i
      insert.run(
        `e2e_filler_${position}`,
        branchId,
        position,
        `FILLER-${position} nothing happens.`,
        metadata,
      )
    }
    parkWatermark(db, branchId, processedThrough)
  } finally {
    db.close()
  }
}

/**
 * Park the classifier watermark at the last `ai_reply` and return it, so a pass covers only turns
 * committed after launch. Not MAX(position): the first Send's user_action takes a trailing
 * `system` row's position. Runs before launch.
 */
export function parkClassifierWatermarkAtLastReply(dbPath: string, branchId: string): number {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db
      .prepare(
        `SELECT MAX(position) AS p FROM story_entries WHERE branch_id = ? AND kind = 'ai_reply'`,
      )
      .get(branchId) as { p: number | null }
    if (row.p === null) {
      throw new Error(`No ai_reply on branch ${branchId}: the watermark would floor at 0.`)
    }
    parkWatermark(db, branchId, row.p)
    return row.p
  } finally {
    db.close()
  }
}

// Any fixed UUID works: it only keeps a seeded id stable from run to run.
const SEED_ID_NAMESPACE = Buffer.from('6f1c2d9e5b7a4c3e8d2f1a0b9c8e7d6f', 'hex')

// RFC 9562 UUIDv5 of `mnemonic`.
function seedUuid(mnemonic: string): string {
  const bytes = createHash('sha1').update(SEED_ID_NAMESPACE).update(mnemonic).digest()
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.subarray(0, 16).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Insert an unplaced location (data-model.md → LocationState shape) with a real `loc_<uuid>` id,
 * since prompts substitute it (docs/testing.md → Fixture + seed contract). Runs before launch.
 */
export function seedUnplacedPlace(dbPath: string, branchId: string, name: string): string {
  // The raw name, not a slug: two names that slug alike must not share an id.
  const id = `loc_${seedUuid(`loc:${name}`)}`
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    db.prepare(
      `INSERT INTO entities (id, branch_id, kind, name, description, status, injection_mode, state, tags, keywords, priority, embedding_stale, created_at, updated_at)
       VALUES (?, ?, 'location', ?, NULL, 'active', 'auto', ?, '[]', '[]', 0, 1, 1, 1)`,
    ).run(id, branchId, name, JSON.stringify({ parent_location_id: null, unplaced: true }))
  } finally {
    db.close()
  }
  return id
}

/**
 * A finished pipeline_runs row on a branch, under the branch's own story; a missing branch throws.
 * Runs before launch (boot recovery takes unfinished ones).
 */
export function insertFinishedRun(dbPath: string, branchId: string): string {
  const runId = `run_${seedUuid(`run:finished:${branchId}`)}`
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    // Nothing reads a finished row's kind; a turn's is the commonest finished row.
    const { changes } = db
      .prepare(
        `INSERT INTO pipeline_runs (run_id, kind, action_id, story_id, branch_id, started_at, finished_at, outcome)
         SELECT ?, 'per-turn', ?, story_id, id, 1, 2, 'completed' FROM branches WHERE id = ?`,
      )
      .run(runId, `act_${seedUuid(`act:finished:${branchId}`)}`, branchId)
    if (changes !== 1) throw new Error(`cannot seed a run: no branch ${branchId}`)
  } finally {
    db.close()
  }
  return runId
}

// In the past, so a capture the spec's own turn writes is the newest.
const SEEDED_CAPTURE_AT = 1_767_312_000_000

/**
 * Writes one light capture for the turn `replyId` closes, as its run would have: under the action
 * id of the reply's own create, against the newest user action below the reply. The payload is the
 * probe's fixture, so the row follows CAPTURE_VERSION. Runs before launch.
 */
export function seedLightCapture(
  dbPath: string,
  branchId: string,
  replyId: string,
): { captureId: string; targetEntryId: string; entryNumber: number; actionId: string } {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const reply = db
      .prepare(`SELECT kind, position FROM story_entries WHERE branch_id = ? AND id = ?`)
      .get(branchId, replyId) as { kind: string; position: number } | undefined
    if (reply?.kind !== 'ai_reply') {
      throw new Error(`cannot seed a capture: ${replyId} is no ai_reply on ${branchId}`)
    }
    const create = db
      .prepare(
        `SELECT action_id AS actionId FROM deltas
          WHERE branch_id = ? AND target_table = 'story_entries' AND target_id = ? AND op = 'create'`,
      )
      .get(branchId, replyId) as { actionId: string } | undefined
    if (create === undefined) {
      throw new Error(`cannot seed a capture: ${replyId} has no create on ${branchId}`)
    }
    const action = db
      .prepare(
        `SELECT id, position, content FROM story_entries
          WHERE branch_id = ? AND kind = 'user_action' AND position < ?
          ORDER BY position DESC LIMIT 1`,
      )
      .get(branchId, reply.position) as
      | { id: string; position: number; content: string }
      | undefined
    if (action === undefined) {
      throw new Error(`cannot seed a capture: no user action below ${replyId} on ${branchId}`)
    }
    const payload: ProbeCapturePayload = {
      ...lightCapturePayload(),
      branch_id: branchId,
      target_entry_id: action.id,
      action_id: create.actionId,
      entry_number: action.position,
      action_excerpt: Array.from(action.content).slice(0, ACTION_EXCERPT_LENGTH).join(''),
      captured_at: SEEDED_CAPTURE_AT,
    }
    const captureId = `pc_${seedUuid(`pc:light:${branchId}:${replyId}`)}`
    db.prepare(
      `INSERT INTO probe_captures (branch_id, id, target_entry_id, action_id, captured_at, capture_mode, embedding_model_id, failure_reason, summary, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      branchId,
      captureId,
      action.id,
      create.actionId,
      payload.captured_at,
      payload.capture_mode,
      payload.embedding_model_id,
      payload.failure_reason,
      JSON.stringify(buildCaptureSummary(payload)),
      compressPayload(payload),
    )
    return {
      captureId,
      targetEntryId: action.id,
      entryNumber: action.position,
      actionId: create.actionId,
    }
  } finally {
    db.close()
  }
}

export type SeededCloseWrites = {
  closeActionId: string
  endEntryId: string
  loreId: string
  entityId: string
  /** The entity column the close wrote and the later pass overwrote. */
  column: typeof CLOSE_WRITES_COLUMN
  laterValue: string
}

// The character whose description both the seeded close and the later pass write.
const CLOSE_WRITES_CHARACTER = 'Kael'
const CLOSE_WRITES_COLUMN = 'description'
const CLOSE_WRITES_CLOSE_VALUE = 'E2E-CLOSE-WRITE A courier the Keep has marked as its own.'
const CLOSE_WRITES_LATER_VALUE = 'E2E-LATER-WRITE A courier who stopped running from the Keep.'

/**
 * Seeds the latest chapter's close with a lore create and a character-description update (close
 * action, anchored on its end entry), then a later classifier update of that description (own
 * action, anchored on the last reply). Logged above every existing delta; runs before launch.
 */
export function seedCloseWrites(dbPath: string, branchId: string): SeededCloseWrites {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const chapter = db
      .prepare(
        `SELECT id, end_entry_id AS endEntryId FROM chapters
          WHERE branch_id = ? ORDER BY sequence_number DESC LIMIT 1`,
      )
      .get(branchId) as { id: string; endEntryId: string } | undefined
    if (!chapter) throw new Error(`cannot seed close writes: ${branchId} has no closed chapter`)
    const creates = db
      .prepare(
        `SELECT action_id AS actionId, entry_id AS entryId, created_at AS createdAt FROM deltas
          WHERE branch_id = ? AND source = 'chapter_close' AND target_table = 'chapters'
            AND target_id = ? AND op = 'create'`,
      )
      .all(branchId, chapter.id) as {
      actionId: string
      entryId: string | null
      createdAt: number
    }[]
    // C1: one close group creates the chapter, anchored on its end entry.
    if (creates.length !== 1 || creates[0].entryId !== chapter.endEntryId) {
      throw new Error(`cannot seed close writes: ${chapter.id} has no close anchored on its end`)
    }
    const { actionId: closeActionId, createdAt: closedAt } = creates[0]
    const lastReply = db
      .prepare(
        `SELECT id, position FROM story_entries WHERE branch_id = ? AND kind = 'ai_reply'
          ORDER BY position DESC LIMIT 1`,
      )
      .get(branchId) as { id: string; position: number } | undefined
    if (!lastReply) throw new Error(`cannot seed close writes: ${branchId} has no ai_reply`)
    const characters = db
      .prepare(
        `SELECT id, description FROM entities WHERE branch_id = ? AND kind = 'character' AND name = ?`,
      )
      .all(branchId, CLOSE_WRITES_CHARACTER) as { id: string; description: string | null }[]
    if (characters.length !== 1) {
      throw new Error(`expected one ${CLOSE_WRITES_CHARACTER} on ${branchId}: ${characters.length}`)
    }
    const entity = characters[0]
    const head = db
      .prepare(
        `SELECT COALESCE(MAX(log_position), 0) AS p, COALESCE(MAX(created_at), 0) AS t
           FROM deltas WHERE branch_id = ?`,
      )
      .get(branchId) as { p: number; t: number }

    const loreId = `lore_${seedUuid('lore:close-writes')}`
    const entityDeltaId = `delta_${seedUuid('delta:close-writes:entity')}`
    const laterDeltaId = `delta_${seedUuid('delta:close-writes:later')}`
    const insertDelta = db.prepare(
      `INSERT INTO deltas (id, branch_id, entry_id, action_id, log_position, source, target_table, target_id, op, undo_payload, encoding_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        `INSERT INTO lore (id, branch_id, title, body, tags, keywords, injection_mode, priority, embedding_stale, created_at, updated_at)
         VALUES (?, ?, ?, ?, '[]', '[]', 'auto', 0, 1, ?, ?)`,
      ).run(
        loreId,
        branchId,
        'The Keep’s Night Ledger',
        'Every courier the Keep lets through the gate is written down here.',
        closedAt,
        closedAt,
      )
      insertDelta.run(
        `delta_${seedUuid('delta:close-writes:lore')}`,
        branchId,
        chapter.endEntryId,
        closeActionId,
        Number(head.p) + 1,
        'chapter_close',
        'lore',
        loreId,
        'create',
        null,
        closedAt,
      )
      insertDelta.run(
        entityDeltaId,
        branchId,
        chapter.endEntryId,
        closeActionId,
        Number(head.p) + 2,
        'chapter_close',
        'entities',
        entity.id,
        'update',
        JSON.stringify({ [CLOSE_WRITES_COLUMN]: entity.description }),
        closedAt,
      )
      insertDelta.run(
        laterDeltaId,
        branchId,
        lastReply.id,
        `act_${seedUuid('act:close-writes:later')}`,
        Number(head.p) + 3,
        'periodic_classifier',
        'entities',
        entity.id,
        'update',
        JSON.stringify({ [CLOSE_WRITES_COLUMN]: CLOSE_WRITES_CLOSE_VALUE }),
        Number(head.t) + 1,
      )
      db.prepare(`UPDATE entities SET description = ? WHERE branch_id = ? AND id = ?`).run(
        CLOSE_WRITES_LATER_VALUE,
        branchId,
        entity.id,
      )
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }

    // A rollback to the entry after the chapter's end sweeps the later write only when its anchor
    // (the last reply) sits past the end.
    const endPosition = (
      db
        .prepare(`SELECT position FROM story_entries WHERE branch_id = ? AND id = ?`)
        .get(branchId, chapter.endEntryId) as { position: number } | undefined
    )?.position
    if (endPosition === undefined || Number(lastReply.position) <= Number(endPosition)) {
      throw new Error(
        `the last ai_reply (${lastReply.position}) must sit after chapter end ${chapter.endEntryId} (${endPosition})`,
      )
    }
    const stray = db
      .prepare(
        `SELECT count(*) AS n FROM deltas
          WHERE branch_id = ? AND action_id = ? AND (entry_id IS NULL OR entry_id <> ?)`,
      )
      .get(branchId, closeActionId, chapter.endEntryId) as { n: number }
    if (Number(stray.n) !== 0) {
      throw new Error(`${stray.n} deltas of ${closeActionId} anchor off its end entry`)
    }
    return {
      closeActionId,
      endEntryId: chapter.endEntryId,
      loreId,
      entityId: entity.id,
      column: CLOSE_WRITES_COLUMN,
      laterValue: CLOSE_WRITES_LATER_VALUE,
    }
  } finally {
    db.close()
  }
}

/**
 * Retire a seeded character before launch, as a fixture row rather than a user edit: no delta
 * records it, so no write a pass makes later is weighed against it. The fixture retires nobody.
 */
export function retireSeededCharacter(
  dbPath: string,
  branchId: string,
  name: string,
  reason: string,
): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const { changes } = db
      .prepare(
        `UPDATE entities SET status = 'retired', retired_reason = ?
         WHERE branch_id = ? AND kind = 'character' AND name = ?`,
      )
      .run(reason, branchId, name)
    if (Number(changes) !== 1)
      throw new Error(`expected one character named ${name} on ${branchId}, retired ${changes}`)
  } finally {
    db.close()
  }
}

/** Before launch: unflags every row on `branchId`, then flags the one named `pick.name` (the
 * newest by `created_at` when `pick.newest`, else asserts exactly one match). */
export function flagSeededLead(
  dbPath: string,
  branchId: string,
  pick: { name: string; newest?: boolean },
): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const named = db
      .prepare(
        `SELECT id FROM entities WHERE branch_id = ? AND kind = 'character' AND name = ?
         ORDER BY created_at DESC`,
      )
      .all(branchId, pick.name) as { id: string }[]
    const target = pick.newest === true || named.length === 1 ? named[0] : undefined
    if (target == null)
      throw new Error(
        `expected one character named ${pick.name} on ${branchId}, found ${named.length}`,
      )
    db.prepare(`UPDATE entities SET is_lead = 0 WHERE branch_id = ? AND is_lead = 1`).run(branchId)
    db.prepare(`UPDATE entities SET is_lead = 1 WHERE branch_id = ? AND id = ?`).run(
      branchId,
      target.id,
    )
  } finally {
    db.close()
  }
}

/** Before launch: unflags every row on `branchId`; a branch that has no lead already throws. */
export function clearSeededLead(dbPath: string, branchId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const { changes } = db
      .prepare(`UPDATE entities SET is_lead = 0 WHERE branch_id = ? AND is_lead = 1`)
      .run(branchId)
    if (Number(changes) === 0) throw new Error(`${branchId} has no flagged lead to clear`)
  } finally {
    db.close()
  }
}

/** Strip the `classifier` agent assignment so the pass fails pre-flight. Runs before launch. */
export function unassignClassifierAgent(dbPath: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(`SELECT assignments FROM app_settings WHERE id = 'singleton'`).get() as {
      assignments: string
    }
    const assignments = JSON.parse(row.assignments) as Record<string, unknown>
    delete assignments.classifier
    db.prepare(`UPDATE app_settings SET assignments = ? WHERE id = 'singleton'`).run(
      JSON.stringify(assignments),
    )
  } finally {
    db.close()
  }
}

export const CORRUPT_DRAFT_ID = 'e2e_corrupt_draft'

export const LOSSY_DRAFT_ID = 'story_lossy_draft'

// Both draft seeders borrow a definition from whichever story the seed wrote first:
// only the wizard_sessions blob is meant to be unreadable, so the story row itself
// must stay valid. An empty stories table is a broken fixture, not a draft case.
function insertDraftStory(db: DatabaseSync, id: string, title: string): void {
  const donor = db.prepare(`SELECT definition FROM stories LIMIT 1`).get() as
    | { definition: string }
    | undefined
  if (!donor) throw new Error(`cannot seed draft ${id}: the fixture has no story to borrow from`)
  db.prepare(
    `INSERT INTO stories (id, title, description, status, definition, created_at, updated_at)
     VALUES (?, ?, NULL, 'draft', ?, 1, 1)`,
  ).run(id, title, donor.definition)
}

/**
 * A draft whose shell parses but whose lore array holds one unreadable row —
 * unlike `seedCorruptDraft`, this branch keeps its draft pointer, so Save
 * replaces the row those rows are still sitting in. `priority: 150` breaks the
 * schema's 0-100 bound while every other field is fine, the realistic shape.
 */
export function seedLossyDraft(dbPath: string, title: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    insertDraftStory(db, LOSSY_DRAFT_ID, title)
    const state = {
      lore: [
        { id: 'lore_readable', title: 'The Tin Almanac', body: 'Kept.' },
        { id: 'lore_unreadable', title: 'Out of range', priority: 150 },
      ],
    }
    db.prepare(
      `INSERT INTO wizard_sessions (id, story_id, state, updated_at) VALUES (?, ?, ?, 1)`,
    ).run(LOSSY_DRAFT_ID, LOSSY_DRAFT_ID, JSON.stringify(state))
  } finally {
    db.close()
  }
}

// A draft whose wizard_sessions blob fails the shell schema; the definition is
// borrowed so only the blob is unreadable. No app route produces this state.
export function seedCorruptDraft(dbPath: string, title: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    insertDraftStory(db, CORRUPT_DRAFT_ID, title)
    db.prepare(
      `INSERT INTO wizard_sessions (id, story_id, state, updated_at) VALUES (?, ?, ?, 1)`,
    ).run(CORRUPT_DRAFT_ID, CORRUPT_DRAFT_ID, JSON.stringify({ step: 99 }))
  } finally {
    db.close()
  }
}

export const OPENING_ONLY_STORY_ID = 'story_e2e_opening_only'
export const OPENING_ONLY_BRANCH_ID = 'br_e2e_opening_only_main'
export const OPENING_ONLY_TITLE = 'E2E Opening Only'

// Only-opening branch — no seeded fixture has one (every fixture branch has ≥ 2 entries).
// Borrows creative's leadless definition/settings, so no entity rows are needed; the opening
// carries create-story's minimal metadata.
export function seedOpeningOnlyStory(dbPath: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const donor = db
      .prepare(`SELECT definition, settings FROM stories WHERE id = 'story_creative'`)
      .get() as { definition: string; settings: string } | undefined
    if (!donor) {
      throw new Error(
        'cannot seed the opening-only story: story_creative is missing from the fixture',
      )
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        `INSERT INTO stories (id, title, description, status, definition, settings, created_at, updated_at, current_branch_id)
         VALUES (?, ?, NULL, 'active', ?, ?, 1, 1, ?)`,
      ).run(
        OPENING_ONLY_STORY_ID,
        OPENING_ONLY_TITLE,
        donor.definition,
        donor.settings,
        OPENING_ONLY_BRANCH_ID,
      )
      db.prepare(
        `INSERT INTO branches (id, story_id, name, created_at) VALUES (?, ?, 'main', 1)`,
      ).run(OPENING_ONLY_BRANCH_ID, OPENING_ONLY_STORY_ID)
      db.prepare(
        `INSERT INTO story_entries (id, branch_id, position, kind, content, metadata, created_at)
         VALUES ('entry_e2e_opening', ?, 1, 'opening', ?, ?, 1)`,
      ).run(
        OPENING_ONLY_BRANCH_ID,
        'The tide has gone out and left the parish standing. Nobody has written back yet.',
        JSON.stringify({ sceneEntities: [], currentLocationId: null, worldTime: 0 }),
      )
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  } finally {
    db.close()
  }
}

// `providers` must be an array — an object hits hydrateAppSettings' parse-failure arm, gating
// app/_layout on SettingsRecoveryScreen. Missing rows / bad `diagnostics` blobs don't reach it,
// and no app route writes this state.
export function corruptAppSettings(dbPath: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const { changes } = db
      .prepare(`UPDATE app_settings SET providers = ? WHERE id = 'singleton'`)
      .run(JSON.stringify({ not: 'an array' }))
    // A zero-row UPDATE would leave the fixture healthy, and the spec that
    // depends on this would boot fine and assert nothing.
    if (changes !== 1) {
      throw new Error(`cannot corrupt app_settings: expected 1 row, updated ${changes}`)
    }
  } finally {
    db.close()
  }
}

// Break ONE story's settings so `openStory` fails its schema parse and the landing screen
// raises StoryConfigRecoveryDialog. Valid JSON with a wrong-typed key, never malformed text:
// `stories.settings` is a drizzle `mode: 'json'` column, so unparseable text throws inside
// rehydrateStories, which swallows the error and leaves the whole story list empty — the card
// this drives would never render. The embedder keys are left intact so the repair carries the
// story's embedder forward instead of relabelling it and flagging every branch stale.
export function corruptStorySettings(dbPath: string, storyId: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const row = db.prepare(`SELECT settings FROM stories WHERE id = ?`).get(storyId) as
      | { settings: string }
      | undefined
    // Without this the UPDATE below would touch no rows, the fixture would stay healthy, and
    // the spec depending on it would open the story fine and assert nothing.
    if (!row) {
      throw new Error(`cannot corrupt story settings: ${storyId} is missing from the fixture`)
    }
    const settings = JSON.parse(row.settings) as Record<string, unknown>
    settings.classifierCadence = 'not a number'
    db.prepare(`UPDATE stories SET settings = ? WHERE id = ?`).run(
      JSON.stringify(settings),
      storyId,
    )
  } finally {
    db.close()
  }
}

export type SeededCloseStarts = {
  character: { id: string; name: string }
  item: { id: string; name: string }
  /** Anchored on the open region's first two replies, in that order: one cluster. */
  happenings: readonly [{ id: string; title: string }, { id: string; title: string }]
  /** The character's awareness of the first happening, learned at the first reply. */
  awareness: { id: string; pin: number }
  /** The first open reply: the character is in its scene and in no later reply's. */
  sceneEntryId: string
  /** The second open reply, whose prose names the item. */
  itemEntryId: string
}

const CLOSE_STARTS = {
  character: 'Odile Varrance',
  item: 'Bell',
  happenings: [
    'Odile hides the ledger in the bell tower',
    'Odile stows the ledger in the bell tower',
  ],
  description: 'Odile Varrance slips the Syndicate ledger behind a loose stone in the bell tower.',
  pin: 0.5,
} as const

// close-clusters.ts: every pair of a cluster sits at most this many non-system entries apart.
const CLUSTER_ENTRY_SPAN_MAX = 3

/**
 * A start for each close task on `branchId`'s open region beyond what the seed gives (memory/
 * chapter-close.md → Run order), on rows no delta protects: a character in the first open reply's
 * scene (Identity, Lifecycle), an item the second names (Upkeep), two near-identical happenings on
 * those replies with her as cast (Happenings' one cluster) and her awareness of the first
 * (Awareness). Ids are UUIDv5, as prompts substitute them. Runs before launch.
 */
export function seedCloseTaskStarts(dbPath: string, branchId: string): SeededCloseStarts {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    const replies = db
      .prepare(
        `SELECT id, position, content FROM story_entries
          WHERE branch_id = ? AND chapter_id IS NULL AND kind = 'ai_reply'
          ORDER BY position LIMIT 2`,
      )
      .all(branchId) as { id: string; position: number; content: string }[]
    if (replies.length < 2) {
      throw new Error(
        `${branchId}'s open region holds ${replies.length} replies; a cluster needs two`,
      )
    }
    const [scene, named] = replies
    const apart = db
      .prepare(
        `SELECT COUNT(*) AS n FROM story_entries
          WHERE branch_id = ? AND kind <> 'system' AND position > ? AND position <= ?`,
      )
      .get(branchId, scene.position, named.position) as { n: number }
    if (Number(apart.n) > CLUSTER_ENTRY_SPAN_MAX) {
      throw new Error(`the first two open replies sit ${apart.n} entries apart: no cluster forms`)
    }
    // Upkeep's start matches whole words, as retrieval does (close-agent/name-match.ts).
    if (!new RegExp(`\\b${CLOSE_STARTS.item}\\b`, 'i').test(named.content)) {
      throw new Error(`reply ${named.id} no longer names a ${CLOSE_STARTS.item}`)
    }

    const characterId = `char_${seedUuid(`char:${CLOSE_STARTS.character}`)}`
    const itemId = `item_${seedUuid(`item:${CLOSE_STARTS.item}`)}`
    const happenings: SeededCloseStarts['happenings'] = [
      { id: `hap_${seedUuid('hap:close-starts:0')}`, title: CLOSE_STARTS.happenings[0] },
      { id: `hap_${seedUuid('hap:close-starts:1')}`, title: CLOSE_STARTS.happenings[1] },
    ]
    const awarenessId = `haw_${seedUuid('haw:close-starts')}`
    const characterState = {
      visual: {},
      traits: [],
      drives: [],
      current_location_id: null,
      equipped_items: [],
      inventory: [],
      faction_id: null,
      lastSeenAt: null,
    }
    const insertEntity = db.prepare(
      `INSERT INTO entities (id, branch_id, kind, name, description, status, injection_mode, state, tags, keywords, priority, embedding_stale, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', 'auto', ?, '[]', '[]', 0, 1, 1, 1)`,
    )
    const insertHappening = db.prepare(
      `INSERT INTO happenings (id, branch_id, title, description, category, icon, temporal, occurred_at_entry_id, common_knowledge, embedding_stale, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, 0, 1, 1, 1)`,
    )
    const insertInvolvement = db.prepare(
      `INSERT INTO happening_involvements (id, branch_id, happening_id, entity_id, role)
       VALUES (?, ?, ?, ?, NULL)`,
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      insertEntity.run(
        characterId,
        branchId,
        'character',
        CLOSE_STARTS.character,
        'A courier who keeps the Syndicate’s ledgers.',
        JSON.stringify(characterState),
      )
      insertEntity.run(
        itemId,
        branchId,
        'item',
        CLOSE_STARTS.item,
        'A cracked bronze bell in the old tower.',
        JSON.stringify({ at_location_id: null }),
      )
      happenings.forEach(({ id, title }, i) => {
        insertHappening.run(id, branchId, title, CLOSE_STARTS.description, replies[i].id)
        insertInvolvement.run(
          `hinv_${seedUuid(`hinv:close-starts:${i}`)}`,
          branchId,
          id,
          characterId,
        )
      })
      db.prepare(
        `INSERT INTO happening_awareness (id, branch_id, happening_id, character_id, learned_at_entry_id, decay_resistance, retrieval_count, source)
         VALUES (?, ?, ?, ?, ?, ?, 0, 'saw it hidden')`,
      ).run(awarenessId, branchId, happenings[0].id, characterId, scene.id, CLOSE_STARTS.pin)
      const { changes } = db
        .prepare(
          `UPDATE story_entries SET metadata = json_insert(metadata, '$.sceneEntities[#]', ?)
            WHERE branch_id = ? AND id = ? AND metadata IS NOT NULL`,
        )
        .run(characterId, branchId, scene.id)
      if (Number(changes) !== 1) throw new Error(`reply ${scene.id} carries no scene to join`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
    return {
      character: { id: characterId, name: CLOSE_STARTS.character },
      item: { id: itemId, name: CLOSE_STARTS.item },
      happenings,
      awareness: { id: awarenessId, pin: CLOSE_STARTS.pin },
      sceneEntryId: scene.id,
      itemEntryId: named.id,
    }
  } finally {
    db.close()
  }
}
