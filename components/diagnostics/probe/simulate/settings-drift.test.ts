// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { STORY_SETTINGS_DEFAULTS, type ProbeCapturePayload, type StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'
import { RANKER_DEFAULTS, TOKENIZER_IDENTITY } from '@/lib/retrieval'
import { rehydrateStories, storiesStore } from '@/lib/stores'

import { settingsDrift } from './settings-drift'
import { storiesDb } from '../../stories/stories-db'
import { buildFixtureCapture, storedCaptureOf } from '../fixtures/build-capture'
import { useStorySettings } from '../use-story-settings'

type Params = ProbeCapturePayload['params']
type Captured = Parameters<typeof settingsDrift>[0]

const CAPTURED: Captured = buildFixtureCapture()
const NOW = STORY_SETTINGS_DEFAULTS

function leafPathsOf(node: object, prefix = ''): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? leafPathsOf(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  )
}

const PATHS = leafPathsOf(CAPTURED.params)

function moved(value: unknown): unknown {
  if (typeof value === 'number') return value + 1
  if (typeof value === 'boolean') return !value
  return value === 'boost' ? 'inject' : 'boost'
}

function withMoved(params: Params, path: string): Params {
  const copy = structuredClone(params)
  const keys = path.split('.')
  const last = keys.pop() as string
  const holder = keys.reduce<Record<string, unknown>>(
    (node, key) => node[key] as Record<string, unknown>,
    copy as Record<string, unknown>,
  )
  holder[last] = moved(holder[last])
  return copy
}

/** What the hook reads off a stored row: null where it can't. */
async function storyOf(settings: unknown): Promise<StorySettings | null> {
  await rehydrateStories(storiesDb([{ id: 'story_tower', title: 'The Tower of Aria', settings }]))
  const read = renderHook(() => useStorySettings('story_tower')).result.current
  if (read.status === 'pending') throw new Error("the story's row isn't in the store")
  return read.status === 'ready' ? read.settings : null
}

afterEach(() => {
  cleanup()
  storiesStore.__reset()
})

describe('settingsDrift', () => {
  it('has no row for a capture under the current settings', () => {
    expect(settingsDrift(CAPTURED, NOW)).toEqual({ rows: [], storyUnreadable: false })
  })

  it('gives a row per difference, with both values as text', () => {
    const captured: Captured = {
      ...CAPTURED,
      params: {
        ...CAPTURED.params,
        ranker: {
          ...CAPTURED.params.ranker,
          lambda: { ...CAPTURED.params.ranker.lambda, chapters: 0.01 },
          tauRevive: 0.8,
        },
      },
      tokenizer: { encoding: 'cl100k_base', version: '0' },
    }
    const now: StorySettings = {
      ...NOW,
      retrievalBudgets: { ...NOW.retrievalBudgets, lore: 1600 },
      fullChapterInBuffer: true,
      keywordRetrieval: { ...NOW.keywordRetrieval, mode: 'inject' },
      embedding_model_id: 'text-embedding-3-small',
    }
    expect(settingsDrift(captured, now)).toEqual({
      storyUnreadable: false,
      rows: [
        {
          key: 'retrievalBudgets.lore',
          name: 'Retrieval budgets · Lore',
          captured: '1800',
          current: '1600',
        },
        {
          key: 'fullChapterInBuffer',
          name: 'Full chapter in buffer',
          captured: 'Off',
          current: 'On',
        },
        {
          key: 'keywordRetrieval.mode',
          name: 'Keyword retrieval · Mode',
          captured: 'Boost',
          current: 'Inject',
        },
        {
          key: 'model',
          name: 'Embedding model',
          captured: NOW.embedding_model_id,
          current: 'text-embedding-3-small',
        },
        {
          key: 'tokenizer',
          name: 'Tokenizer',
          captured: 'cl100k_base@0',
          current: `${TOKENIZER_IDENTITY.encoding}@${TOKENIZER_IDENTITY.version}`,
        },
        {
          key: 'ranker.lambda.chapters',
          name: `App's ranker · ${t('diagnostics:probe.simulate.panel.groups.decay')} · Chapter summaries`,
          captured: '0.01',
          current: '0',
        },
        {
          key: 'ranker.tauRevive',
          name: `App's ranker · ${t('diagnostics:probe.simulate.panel.labels.ranker.tauRevive')}`,
          captured: '0.8',
          current: String(RANKER_DEFAULTS.tauRevive),
        },
      ],
    })
  })

  // Each alone, a setting the current mode doesn't use included: the budget share under `boost`.
  it.each(PATHS)('reports %s when it alone differs', (path) => {
    const { rows } = settingsDrift({ ...CAPTURED, params: withMoved(CAPTURED.params, path) }, NOW)
    expect(rows.map(({ key }) => key)).toEqual([path])
    expect(rows[0].captured).not.toBe(rows[0].current)
  })

  // Literal, and each beside its key: a name under the wrong setting misleads as much as a false row.
  it('gives each of the forty values its own name', () => {
    const everything: Captured = {
      params: PATHS.reduce(withMoved, CAPTURED.params),
      embedding_model_id: 'another/model',
      tokenizer: { encoding: 'cl100k_base', version: '0' },
    }
    const { rows } = settingsDrift(everything, NOW)
    expect(rows.map(({ key, name }) => [key, name])).toEqual([
      ['retrievalBudgets.entities', 'Retrieval budgets · Entities'],
      ['retrievalBudgets.lore', 'Retrieval budgets · Lore'],
      ['retrievalBudgets.happenings', 'Retrieval budgets · Happenings'],
      ['retrievalBudgets.threads', 'Retrieval budgets · Threads'],
      ['retrievalBudgets.chapters', 'Retrieval budgets · Chapter summaries'],
      ['fullChapterInBuffer', 'Full chapter in buffer'],
      ['partialChapterBuffer', 'Partial chapter buffer'],
      ['protectedBuffer', 'Protected buffer'],
      ['keywordRetrieval.mode', 'Keyword retrieval · Mode'],
      ['keywordRetrieval.budgetShare', 'Keyword retrieval · Budget share'],
      ['keywordRetrieval.scanEntries', 'Keyword retrieval · Scan depth'],
      ['keywordRetrieval.cascade', 'Keyword retrieval · Cascade'],
      ['keywordRetrieval.cascadeMaxDepth', 'Keyword retrieval · Max cascade depth'],
      ['model', 'Embedding model'],
      ['tokenizer', 'Tokenizer'],
      ['ranker.minScoreThreshold', "App's ranker · Lowest score"],
      ['ranker.weights.action', "App's ranker · Query weights · User action"],
      ['ranker.weights.digest', "App's ranker · Query weights · Scene digest"],
      ['ranker.weights.summary', "App's ranker · Query weights · Last summary"],
      ['ranker.weights.direct', "App's ranker · Query weights · Asked-for queries"],
      ['ranker.lambda.entities', "App's ranker · Decay per chapter · Entities"],
      ['ranker.lambda.lore', "App's ranker · Decay per chapter · Lore"],
      ['ranker.lambda.happenings', "App's ranker · Decay per chapter · Happenings"],
      ['ranker.lambda.threads', "App's ranker · Decay per chapter · Threads"],
      ['ranker.lambda.chapters', "App's ranker · Decay per chapter · Chapter summaries"],
      ['ranker.kwBoost', "App's ranker · Boosts · Keyword match"],
      ['ranker.chapterBoost', "App's ranker · Boosts · Matched chapter"],
      ['ranker.pinBoost.lore', "App's ranker · Boosts · Lore priority"],
      ['ranker.pinBoost.entities', "App's ranker · pin boost · Entities"],
      ['ranker.pinBoost.happenings', "App's ranker · pin boost · Happenings"],
      ['ranker.pinBoost.threads', "App's ranker · pin boost · Threads"],
      ['ranker.pinBoost.chapters', "App's ranker · pin boost · Chapter summaries"],
      ['ranker.tauRevive', "App's ranker · Revive from"],
      ['ranker.lambdaDiv', "App's ranker · Diversity (1 = none)"],
      ['ranker.preFilterTopN', "App's ranker · rows ranked per type, at most"],
      ['ranker.typeOverhead.entities', "App's ranker · tokens a row's markup adds · Entities"],
      ['ranker.typeOverhead.lore', "App's ranker · tokens a row's markup adds · Lore"],
      ['ranker.typeOverhead.happenings', "App's ranker · tokens a row's markup adds · Happenings"],
      ['ranker.typeOverhead.threads', "App's ranker · tokens a row's markup adds · Threads"],
      [
        'ranker.typeOverhead.chapters',
        "App's ranker · tokens a row's markup adds · Chapter summaries",
      ],
    ])
  })

  it.each([
    ['version', { ...TOKENIZER_IDENTITY, version: '0' }],
    ['encoding', { ...TOKENIZER_IDENTITY, encoding: 'cl100k_base' }],
  ])('reports a tokenizer whose %s alone differs', (_half, tokenizer) => {
    const { rows } = settingsDrift({ ...CAPTURED, tokenizer }, NOW)
    expect(rows.map(({ key }) => key)).toEqual(['tokenizer'])
  })

  it('reads an older row without the buffer keys as their defaults, not as changes', async () => {
    const older: Partial<StorySettings> = { ...NOW }
    delete older.fullChapterInBuffer
    delete older.partialChapterBuffer
    delete older.protectedBuffer
    const story = await storyOf(older)
    expect(story).not.toBeNull()
    expect(settingsDrift(CAPTURED, story).rows).toEqual([])
  })

  it.each([
    ['never written', null],
    ['written and not parseable', { probe_mode_active: true }],
  ])("says so of a story's settings %s, and compares the rest", async (_case, settings) => {
    const captured: Captured = {
      ...CAPTURED,
      params: {
        ...CAPTURED.params,
        retrievalBudgets: { ...CAPTURED.params.retrievalBudgets, lore: 1 },
        protectedBuffer: 3,
        ranker: { ...CAPTURED.params.ranker, kwBoost: 0.2 },
      },
      embedding_model_id: 'another/model',
      tokenizer: { encoding: 'cl100k_base', version: '0' },
    }
    const drift = settingsDrift(captured, await storyOf(settings))
    expect(drift.storyUnreadable).toBe(true)
    expect(drift.rows.map(({ key }) => key)).toEqual(['tokenizer', 'ranker.kwBoost'])
  })

  it("draws a captured budget that isn't a number as a dash", () => {
    const { payload } = storedCaptureOf(buildFixtureCapture({ budgets: { lore: Number.NaN } }))
    expect(settingsDrift(payload, NOW).rows).toEqual([
      {
        key: 'retrievalBudgets.lore',
        name: 'Retrieval budgets · Lore',
        captured: '–',
        current: '1800',
      },
    ])
  })

  // Neither side has words of its own, so the two must still tell apart.
  it('shows a text it has no words for as it is', () => {
    const modeOf = (mode: string) => ({
      ...NOW.keywordRetrieval,
      mode: mode as StorySettings['keywordRetrieval']['mode'],
    })
    const captured: Captured = {
      ...CAPTURED,
      params: { ...CAPTURED.params, keywordRetrieval: modeOf('stemmed') },
    }
    const now: StorySettings = { ...NOW, keywordRetrieval: modeOf('fuzzy') }
    expect(settingsDrift(captured, now).rows).toEqual([
      {
        key: 'keywordRetrieval.mode',
        name: 'Keyword retrieval · Mode',
        captured: 'stemmed',
        current: 'fuzzy',
      },
    ])
  })

  it('reads a capture without a model as the empty one, not as a change', () => {
    const captured: Captured = { ...CAPTURED, embedding_model_id: null }
    expect(settingsDrift(captured, { ...NOW, embedding_model_id: '' }).rows).toEqual([])
  })

  it('has a word for no model', () => {
    const { rows } = settingsDrift(CAPTURED, { ...NOW, embedding_model_id: '' })
    expect(rows).toEqual([
      {
        key: 'model',
        name: 'Embedding model',
        captured: NOW.embedding_model_id,
        current: 'No model',
      },
    ])
  })
})
