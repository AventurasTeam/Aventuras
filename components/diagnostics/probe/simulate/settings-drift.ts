import type { ProbeCapturePayload, StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'
import { RANKER_DEFAULTS, TOKENIZER_IDENTITY, type RetrievalType } from '@/lib/retrieval'

import { valueAt, type PanelLeaf } from './simulate-edit'
import { typeLabel } from '../sections/type-label'

export type DriftRow = {
  /** The leaf's path, `model` or `tokenizer`: stable, for keys and tests. */
  key: string
  name: string
  captured: string
  current: string
}
export type SettingsDrift = {
  rows: readonly DriftRow[]
  /** The story's thirteen settings and its model weren't compared. */
  storyUnreadable: boolean
}

type Params = ProbeCapturePayload['params']

// Every value under `T`, as its dotted path. The recursion stays bare: `& string` on it gives TS2589.
type LeafPath<T> = {
  [K in keyof T & string]-?: T[K] extends object ? `${K}.${LeafPath<T[K]>}` : K
}[keyof T & string]

/** Stands for a captured budget that isn't a number: one taken under a bad setting. */
const MISSING = '–'

const joined = (...parts: string[]): string => parts.join(' · ')

const budget = (type: RetrievalType) => (): string =>
  joined(t('storySettings:memory.knobs.budgets'), t(`storySettings:memory.knobs.budget.${type}`))

const keyword =
  (setting: 'keywordMode' | 'budgetShare' | 'scanEntries' | 'cascade' | 'cascadeMaxDepth') =>
  (): string =>
    joined(t('storySettings:memory.knobs.keyword'), t(`storySettings:memory.knobs.${setting}`))

const ranker = (...parts: string[]): string =>
  joined(t('diagnostics:probe.simulate.settings.names.ranker'), ...parts)

const input = (leaf: Extract<PanelLeaf, `ranker.${string}`>) => (): string =>
  ranker(t(`diagnostics:probe.simulate.panel.labels.${leaf}`))

// "User action" alone doesn't say it is a weight, nor "Lore priority" that it is a boost.
const weight = (leaf: Extract<PanelLeaf, `ranker.weights.${string}`>) => (): string =>
  ranker(
    t('diagnostics:probe.simulate.panel.groups.weights'),
    t(`diagnostics:probe.simulate.panel.labels.${leaf}`),
  )

const boost =
  (leaf: Extract<PanelLeaf, 'ranker.kwBoost' | 'ranker.chapterBoost' | 'ranker.pinBoost.lore'>) =>
  (): string =>
    ranker(
      t('diagnostics:probe.simulate.panel.groups.boosts'),
      t(`diagnostics:probe.simulate.panel.labels.${leaf}`),
    )

const decay = (type: RetrievalType) => (): string =>
  ranker(t('diagnostics:probe.simulate.panel.groups.decay'), typeLabel(type))

const pinBoost = (type: RetrievalType) => (): string =>
  ranker(t('diagnostics:probe.simulate.settings.names.pinBoost'), typeLabel(type))

const typeOverhead = (type: RetrievalType) => (): string =>
  ranker(t('diagnostics:probe.simulate.settings.names.typeOverhead'), typeLabel(type))

// Keyed by the snapshot's own type, so a value added to it fails here instead of going uncompared.
const LEAF_NAMES = {
  'retrievalBudgets.entities': budget('entities'),
  'retrievalBudgets.lore': budget('lore'),
  'retrievalBudgets.happenings': budget('happenings'),
  'retrievalBudgets.threads': budget('threads'),
  'retrievalBudgets.chapters': budget('chapters'),
  fullChapterInBuffer: () => t('storySettings:memory.knobs.fullChapter'),
  partialChapterBuffer: () => t('storySettings:memory.knobs.partialBuffer'),
  protectedBuffer: () => t('storySettings:memory.knobs.protectedBuffer'),
  'keywordRetrieval.mode': keyword('keywordMode'),
  'keywordRetrieval.budgetShare': keyword('budgetShare'),
  'keywordRetrieval.scanEntries': keyword('scanEntries'),
  'keywordRetrieval.cascade': keyword('cascade'),
  'keywordRetrieval.cascadeMaxDepth': keyword('cascadeMaxDepth'),
  'ranker.minScoreThreshold': input('ranker.minScoreThreshold'),
  'ranker.weights.action': weight('ranker.weights.action'),
  'ranker.weights.digest': weight('ranker.weights.digest'),
  'ranker.weights.summary': weight('ranker.weights.summary'),
  'ranker.weights.direct': weight('ranker.weights.direct'),
  'ranker.lambda.entities': decay('entities'),
  'ranker.lambda.lore': decay('lore'),
  'ranker.lambda.happenings': decay('happenings'),
  'ranker.lambda.threads': decay('threads'),
  'ranker.lambda.chapters': decay('chapters'),
  'ranker.kwBoost': boost('ranker.kwBoost'),
  'ranker.chapterBoost': boost('ranker.chapterBoost'),
  'ranker.pinBoost.lore': boost('ranker.pinBoost.lore'),
  'ranker.pinBoost.entities': pinBoost('entities'),
  'ranker.pinBoost.happenings': pinBoost('happenings'),
  'ranker.pinBoost.threads': pinBoost('threads'),
  'ranker.pinBoost.chapters': pinBoost('chapters'),
  'ranker.tauRevive': input('ranker.tauRevive'),
  'ranker.lambdaDiv': input('ranker.lambdaDiv'),
  'ranker.preFilterTopN': () =>
    ranker(t('diagnostics:probe.simulate.settings.names.preFilterTopN')),
  'ranker.typeOverhead.entities': typeOverhead('entities'),
  'ranker.typeOverhead.lore': typeOverhead('lore'),
  'ranker.typeOverhead.happenings': typeOverhead('happenings'),
  'ranker.typeOverhead.threads': typeOverhead('threads'),
  'ranker.typeOverhead.chapters': typeOverhead('chapters'),
} satisfies Record<LeafPath<Params>, () => string>

export type NamedLeaf = keyof typeof LEAF_NAMES

const LEAVES = Object.keys(LEAF_NAMES) as NamedLeaf[]
const isAppsOwn = (leaf: NamedLeaf): boolean => leaf.startsWith('ranker.')
const APP_LEAVES = LEAVES.filter(isAppsOwn)
const STORY_LEAVES = LEAVES.filter((leaf) => !isAppsOwn(leaf))

/** What a run would take now, in the snapshot's own shape. */
function paramsNow(story: StorySettings): Params {
  const {
    retrievalBudgets,
    fullChapterInBuffer,
    partialChapterBuffer,
    protectedBuffer,
    keywordRetrieval,
  } = story
  return {
    ranker: RANKER_DEFAULTS,
    retrievalBudgets,
    fullChapterInBuffer,
    partialChapterBuffer,
    protectedBuffer,
    keywordRetrieval,
  }
}

function valueText(value: unknown): string {
  if (typeof value === 'boolean') {
    return value
      ? t('diagnostics:probe.simulate.settings.values.on')
      : t('diagnostics:probe.simulate.settings.values.off')
  }
  if (value === 'boost' || value === 'inject') {
    return t(`storySettings:memory.knobs.keywordModeOption.${value}`)
  }
  if (typeof value === 'string') return value
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : MISSING
}

function leafRows(
  leaves: readonly NamedLeaf[],
  captured: Params,
  now: Partial<Params>,
): DriftRow[] {
  return leaves.flatMap((key) => {
    const [before, after] = [valueAt(captured, key), valueAt(now, key)]
    return before === after
      ? []
      : [
          {
            key,
            name: LEAF_NAMES[key](),
            captured: valueText(before),
            current: valueText(after),
          },
        ]
  })
}

const tokenizerText = ({ encoding, version }: ProbeCapturePayload['tokenizer']): string =>
  `${encoding}@${version}`

const modelText = (id: string): string =>
  id === '' ? t('diagnostics:probe.simulate.settings.values.noModel') : id

function tokenizerRows(tokenizer: ProbeCapturePayload['tokenizer']): DriftRow[] {
  const [captured, current] = [tokenizerText(tokenizer), tokenizerText(TOKENIZER_IDENTITY)]
  const name = t('diagnostics:probe.simulate.settings.names.tokenizer')
  return captured === current ? [] : [{ key: 'tokenizer', name, captured, current }]
}

// By id, the one thing a capture holds about its embedder (probe.md → Param drift).
function modelRows(captured: string, current: string): DriftRow[] {
  const name = t('diagnostics:probe.simulate.settings.names.model')
  return captured === current
    ? []
    : [{ key: 'model', name, captured: modelText(captured), current: modelText(current) }]
}

/**
 * What the capture ran under that differs from now. `story` null: the story's settings can't be
 * read, so the app's own values are compared alone.
 */
export function settingsDrift(
  payload: Pick<ProbeCapturePayload, 'params' | 'embedding_model_id' | 'tokenizer'>,
  story: StorySettings | null,
): SettingsDrift {
  const { params, embedding_model_id: model, tokenizer } = payload
  if (story === null) {
    return {
      rows: [
        ...tokenizerRows(tokenizer),
        ...leafRows(APP_LEAVES, params, { ranker: RANKER_DEFAULTS }),
      ],
      storyUnreadable: true,
    }
  }
  const now = paramsNow(story)
  return {
    rows: [
      ...leafRows(STORY_LEAVES, params, now),
      ...modelRows(model ?? '', story.embedding_model_id),
      ...tokenizerRows(tokenizer),
      ...leafRows(APP_LEAVES, params, now),
    ],
    storyUnreadable: false,
  }
}
