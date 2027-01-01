import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PromptHalves } from '@/lib/ai'
import { emptyCastDraft, emptyWorkingState, type WizardWorkingState } from '@/lib/db'
import {
  TEMPLATE_GROUPS,
  TEMPLATE_IDS,
  variableNamesForTemplate,
  type renderTemplate,
  type TemplateId,
} from '@/lib/prompts'
import { wizardStore } from '@/lib/stores'

import {
  refineDescriptionAssist,
  refineGenreAssist,
  refineOpeningAssist,
  refineSettingAssist,
  refineToneAssist,
  runCastAssist,
  runDescriptionAssist,
  runGenreAssist,
  runLoreAssist,
  runOpeningAssist,
  runSettingAssist,
  runTitleAssist,
  runToneAssist,
  type WizardAssistDeps,
} from './wizard-assist'

const { renders } = vi.hoisted(() => ({
  renders: [] as { id: TemplateId; context: Record<string, unknown> }[],
}))

vi.mock('@/lib/prompts', async (importOriginal) => {
  const actual = await importOriginal<{ renderTemplate: typeof renderTemplate }>()
  return {
    ...actual,
    renderTemplate: (id: TemplateId, context: Record<string, unknown>) => {
      renders.push({ id, context })
      return actual.renderTemplate(id, context)
    },
  }
})

type Mode = WizardWorkingState['definition']['mode']

const signal = new AbortController().signal

const LEAD_ID = 'char_11111111-1111-1111-1111-111111111111'
const PLACE_ID = 'loc_22222222-2222-2222-2222-222222222222'
const LORE_ID = 'lore_33333333-3333-3333-3333-333333333333'

// Every field a wizard template reads holds a text no other field does.
function filledState(mode: Mode): WizardWorkingState {
  const empty = emptyWorkingState()
  return {
    ...empty,
    definition: {
      ...empty.definition,
      mode,
      narration: 'first',
      genre: { label: 'Gaslamp mystery', promptBody: 'Let every clue cost someone a secret.' },
      tone: { label: 'Bone dry', promptBody: 'Keep the jokes under the breath.' },
      setting: 'A salt marsh the tide left for good.',
      calendarSystemId: 'earth-gregorian',
      worldTimeOrigin: { year: 1200, month: 3, day: 14, hour: 9, minute: 0, second: 0 },
    },
    leadEntityId: LEAD_ID,
    cast: [
      {
        ...emptyCastDraft('character', LEAD_ID),
        name: 'Vesna Kolar',
        description: 'A lamplighter who owes the harbour.',
      },
      {
        ...emptyCastDraft('location', PLACE_ID),
        name: 'The Drowned Tollhouse',
        description: 'Its bell rings at low water.',
      },
    ],
    lore: [
      {
        id: LORE_ID,
        title: 'The Brine Accord',
        body: 'No debt outlives three tides.',
        category: '',
        tags: [],
        injectionMode: 'auto',
        priority: 0,
      },
    ],
    opening: { ...empty.opening, content: 'The ferry bell rang twice, and nobody came ashore.' },
  }
}

// The prompts are what this file checks, so every call ends as aborted and no reply is shaped.
function capturingDeps(): { deps: WizardAssistDeps; sent: string[] } {
  const sent: string[] = []
  const generate = (async (_target: unknown, prompt: PromptHalves) => {
    sent.push(prompt.user)
    return { status: 'aborted', recoverable: [] }
  }) as WizardAssistDeps['generate']
  return {
    deps: { resolveConfig: () => ({ providers: [], profiles: [], assignments: {} }), generate },
    sent,
  }
}

const STEER = 'Lean on the weather.'
const INSTRUCTION = 'Make it colder.'

// Whole lines, not bare values: one value can stand twice in a prompt, as the lead's name does in the
// narrator's instructions and the cast, so it survives a misspelling that loses one of its lines.
const GUIDANCE_LINE = 'Additional guidance: Lean on the weather.\n'
const INSTRUCTION_LINE = 'Revision instruction: Make it colder.\n'
const SETTING_LINE = 'Setting: A salt marsh the tide left for good.\n'
const GENRE_BODY_LINE = 'Genre: Let every clue cost someone a secret.\n'
const TONE_BODY_LINE = 'Tone: Keep the jokes under the breath.\n'
const LORE_WITH_BODY = 'World reference:\n- The Brine Accord: No debt outlives three tides.\n'

const OPENING_LINES = [
  'Narrate in the first person, as Vesna Kolar: "I" is Vesna Kolar.',
  'The story starts at March 14, 1200 AD 09:00.\n',
  SETTING_LINE,
  GENRE_BODY_LINE,
  TONE_BODY_LINE,
  LORE_WITH_BODY,
  '- Vesna Kolar (character, cast id: c1): A lamplighter who owes the harbour.\n',
  '- The Drowned Tollhouse (location, cast id: l1): Its bell rings at low water.\n',
  "The lead character's cast id is c1.\n",
]
const NARRATOR_ADVENTURE =
  'You are the narrator of an interactive story in which the user plays Vesna Kolar.'
const NARRATOR_CREATIVE = 'You may write any character, Vesna Kolar included.'

const STORY_LINES = [
  'Genre: Gaslamp mystery\n',
  'Tone: Bone dry\n',
  SETTING_LINE,
  '- Vesna Kolar: A lamplighter who owes the harbour.\n',
  '- The Drowned Tollhouse: Its bell rings at low water.\n',
  'World reference:\n- The Brine Accord\n',
  'Opening:\nThe ferry bell rang twice, and nobody came ashore.\n',
]
const STORY_BY_MODE = {
  adventure: ['An interactive story the user plays as Vesna Kolar.\n'],
  creative: ['A story whose lead is Vesna Kolar.\n'],
}

type Call = {
  name: string
  id: TemplateId
  run: (deps: WizardAssistDeps) => Promise<unknown>
  /** What the prompt holds in either mode. */
  lines: readonly string[]
  /** What it holds in one mode, for a template that reads the mode. */
  byMode?: Readonly<Record<Mode, readonly string[]>>
}

const CALLS: readonly Call[] = [
  {
    name: 'runOpeningAssist',
    id: TEMPLATE_IDS.wizardOpening,
    run: (deps) => runOpeningAssist(STEER, signal, deps),
    lines: [...OPENING_LINES, GUIDANCE_LINE],
    byMode: {
      adventure: ['Write the opening passage of this adventure story.\n', NARRATOR_ADVENTURE],
      creative: ['Write the opening passage of this creative story.\n', NARRATOR_CREATIVE],
    },
  },
  {
    name: 'refineOpeningAssist',
    id: TEMPLATE_IDS.wizardOpeningRefine,
    run: (deps) =>
      refineOpeningAssist(
        {
          content: 'Fog took the pier before the lamps did.',
          sceneEntities: [],
          currentLocationId: null,
          model: null,
        },
        INSTRUCTION,
        signal,
        deps,
      ),
    lines: [
      'Current opening:\nFog took the pier before the lamps did.\n',
      INSTRUCTION_LINE,
      ...OPENING_LINES,
    ],
    byMode: {
      adventure: ['Revise the opening passage of this adventure story below', NARRATOR_ADVENTURE],
      creative: ['Revise the opening passage of this creative story below', NARRATOR_CREATIVE],
    },
  },
  {
    name: 'runTitleAssist',
    id: TEMPLATE_IDS.wizardTitleChips,
    run: (deps) => runTitleAssist(STEER, signal, deps),
    lines: [...STORY_LINES, GUIDANCE_LINE],
    byMode: STORY_BY_MODE,
  },
  {
    name: 'runDescriptionAssist',
    id: TEMPLATE_IDS.wizardDescription,
    run: (deps) => runDescriptionAssist(STEER, signal, deps),
    lines: [...STORY_LINES, GUIDANCE_LINE],
    byMode: STORY_BY_MODE,
  },
  {
    name: 'refineDescriptionAssist',
    id: TEMPLATE_IDS.wizardDescriptionRefine,
    run: (deps) =>
      refineDescriptionAssist(
        { description: 'A lamplighter hunts the toll nobody paid.' },
        INSTRUCTION,
        signal,
        deps,
      ),
    lines: [
      'Current description:\nA lamplighter hunts the toll nobody paid.\n',
      INSTRUCTION_LINE,
      ...STORY_LINES,
    ],
    byMode: STORY_BY_MODE,
  },
  {
    name: 'runLoreAssist',
    id: TEMPLATE_IDS.wizardLore,
    run: (deps) => runLoreAssist(STEER, signal, deps, ['The Eel Tithe']),
    lines: [
      SETTING_LINE,
      GENRE_BODY_LINE,
      'Already written (do not repeat these):\n- The Brine Accord\n- The Eel Tithe\n',
      GUIDANCE_LINE,
    ],
  },
  {
    name: 'runCastAssist',
    id: TEMPLATE_IDS.wizardCast,
    run: (deps) => runCastAssist(STEER, signal, deps, ['Old Jorin']),
    lines: [
      'items and factions — unless the guidance below directs otherwise.\n',
      SETTING_LINE,
      GENRE_BODY_LINE,
      TONE_BODY_LINE,
      LORE_WITH_BODY,
      'Already in the cast (do not repeat these):\n- Vesna Kolar (character)\n- The Drowned Tollhouse (location)\n- Old Jorin\n',
      'from this batch or from the existing cast, by exact name.\n',
      GUIDANCE_LINE,
    ],
  },
  {
    name: 'runGenreAssist',
    id: TEMPLATE_IDS.wizardGenre,
    run: (deps) => runGenreAssist(STEER, signal, deps),
    lines: [SETTING_LINE, TONE_BODY_LINE, GUIDANCE_LINE],
  },
  {
    name: 'refineGenreAssist',
    id: TEMPLATE_IDS.wizardGenreRefine,
    run: (deps) =>
      refineGenreAssist(
        { label: 'Cosy horror', promptBody: 'Keep the dread domestic.' },
        INSTRUCTION,
        signal,
        deps,
      ),
    lines: [
      'Current label: Cosy horror\nCurrent body:\nKeep the dread domestic.\n',
      INSTRUCTION_LINE,
      SETTING_LINE,
      TONE_BODY_LINE,
    ],
  },
  {
    name: 'runToneAssist',
    id: TEMPLATE_IDS.wizardTone,
    run: (deps) => runToneAssist(STEER, signal, deps),
    lines: [SETTING_LINE, GENRE_BODY_LINE, GUIDANCE_LINE],
  },
  {
    name: 'refineToneAssist',
    id: TEMPLATE_IDS.wizardToneRefine,
    run: (deps) =>
      refineToneAssist(
        { label: 'Hushed', promptBody: 'Let the silences threaten.' },
        INSTRUCTION,
        signal,
        deps,
      ),
    lines: [
      'Current label: Hushed\nCurrent body:\nLet the silences threaten.\n',
      INSTRUCTION_LINE,
      SETTING_LINE,
      GENRE_BODY_LINE,
    ],
  },
  {
    name: 'runSettingAssist',
    id: TEMPLATE_IDS.wizardSetting,
    run: (deps) => runSettingAssist(STEER, signal, deps),
    lines: [GENRE_BODY_LINE, TONE_BODY_LINE, GUIDANCE_LINE],
  },
  {
    name: 'refineSettingAssist',
    id: TEMPLATE_IDS.wizardSettingRefine,
    run: (deps) =>
      refineSettingAssist(
        { setting: 'An estuary under a stopped clock.' },
        INSTRUCTION,
        signal,
        deps,
      ),
    lines: [
      'Current setting:\nAn estuary under a stopped clock.\n',
      INSTRUCTION_LINE,
      GENRE_BODY_LINE,
      TONE_BODY_LINE,
    ],
  },
]

beforeEach(() => {
  renders.length = 0
  wizardStore.reset()
})

describe('the keys a wizard render passes', () => {
  // A template with no case here has nothing to hold its entry to what its render passes.
  it('has a call for every wizard template', () => {
    const wizard = Object.values(TEMPLATE_IDS).filter((id) => TEMPLATE_GROUPS[id] === 'wizard')
    expect(CALLS.map(({ id }) => id).sort()).toEqual(wizard.sort())
  })

  it.each(CALLS)("$name renders its template once, with its entry's keys", async ({ id, run }) => {
    await run(capturingDeps().deps)
    expect(renders.map((render) => render.id)).toEqual([id])
    expect(Object.keys(renders[0].context).sort()).toEqual([...variableNamesForTemplate(id)].sort())
  })

  it('gives guidance to a generate, suggested to a list, and neither to a refine', async () => {
    for (const { run } of CALLS) await run(capturingDeps().deps)
    const holding = (key: string) =>
      renders.filter(({ context }) => Object.hasOwn(context, key)).map(({ id }) => id)

    expect(renders).toHaveLength(13)
    expect(holding('guidance')).toEqual([
      TEMPLATE_IDS.wizardOpening,
      TEMPLATE_IDS.wizardTitleChips,
      TEMPLATE_IDS.wizardDescription,
      TEMPLATE_IDS.wizardLore,
      TEMPLATE_IDS.wizardCast,
      TEMPLATE_IDS.wizardGenre,
      TEMPLATE_IDS.wizardTone,
      TEMPLATE_IDS.wizardSetting,
    ])
    expect(holding('suggested')).toEqual([TEMPLATE_IDS.wizardLore, TEMPLATE_IDS.wizardCast])
    expect(holding('instruction')).toEqual([
      TEMPLATE_IDS.wizardOpeningRefine,
      TEMPLATE_IDS.wizardDescriptionRefine,
      TEMPLATE_IDS.wizardGenreRefine,
      TEMPLATE_IDS.wizardToneRefine,
      TEMPLATE_IDS.wizardSettingRefine,
    ])
  })
})

// The registry's checks stop at a variable's name; a misspelt field after a dot needs a render to
// show.
describe.each(['adventure', 'creative'] as const)('over a filled %s story', (mode) => {
  it.each(CALLS)('$name shows every field its template reads', async ({ run, lines, byMode }) => {
    wizardStore.hydrate(filledState(mode))
    const { deps, sent } = capturingDeps()
    await run(deps)
    expect(sent).toHaveLength(1)
    const expected = [...lines, ...(byMode?.[mode] ?? [])]
    expect(expected.filter((line) => !sent[0].includes(line))).toEqual([])
  })
})
