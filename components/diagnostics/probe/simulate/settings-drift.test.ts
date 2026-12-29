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

/** `params` with the one value at `path` changed. */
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

  it('names all forty values apart, each from a locale key', () => {
    const everything: Captured = {
      params: PATHS.reduce(withMoved, CAPTURED.params),
      embedding_model_id: 'another/model',
      tokenizer: { encoding: 'cl100k_base', version: '0' },
    }
    const names = settingsDrift(everything, NOW).rows.map(({ name }) => name)
    expect(names).toHaveLength(40)
    expect(new Set(names).size).toBe(40)
    // i18next hands back the key itself where it finds no string.
    for (const name of names) expect(name).not.toMatch(/probe\.|memory\./)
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
