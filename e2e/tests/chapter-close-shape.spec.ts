import { expect, test, type Page } from '@playwright/test'

import type { CloseReport } from '@/lib/db'

import { runOutcomes } from '../flows/classifier-pass'
import { openStory } from '../flows/navigation'
import { takeTurn } from '../flows/turn'
import {
  branchStaleTotal,
  currentBranchId,
  FixtureDb,
  OPEN_REGION_FROM,
  queryApp,
  queryScalar,
} from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { escapeRegExp } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import {
  promptOf,
  startMockLlm,
  type MockLlm,
  type MockRequest,
  type MockToolStepReply,
} from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  removeUserDataDir,
  seedCloseTaskStarts,
  setChapterAutoClose,
  setChapterTokenThreshold,
  setCloseLoreCreateCap,
  setProfileCloseShape,
  setProviderEndpoint,
  type SeededCloseStarts,
} from '../harness/seed'

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
// The hero story's current branch in the fixture, read from the file before launch.
const HERO_BRANCH = 'br_hero_main'
const ACTION = 'E2E-SHAPE-U1 I ask the watchman who rang the bell last night.'
const REPLY_MARKER = 'E2E-SHAPE-R1'
const REPLY = `${REPLY_MARKER} the watchman shrugs and points at the dark tower.`

type CloseSeed = {
  readonly mock: MockLlm
  readonly starts: SeededCloseStarts
  /** An open entry's handle in the close: t1…tN by its place in the region (close-agent/ids.ts). */
  readonly turnOf: (entryId: string) => string
}
type Hero = CloseSeed & { readonly app: LaunchedApp }

function readRegion(dbPath: string): { ids: string[]; tokens: number } {
  const db = new FixtureDb(dbPath)
  try {
    const rows = db.all<{ id: string; tokens: number | null }>(
      `SELECT id, content_tokens AS tokens ${OPEN_REGION_FROM} ORDER BY position`,
      HERO_BRANCH,
    )
    // The app sums the stored counts, so a row with none would move the threshold under the spec.
    if (rows.length === 0 || rows.some((row) => row.tokens === null)) {
      throw new Error(`${HERO_BRANCH}'s open region is empty or holds a row with no token count`)
    }
    return {
      ids: rows.map((row) => row.id),
      tokens: rows.reduce((sum, row) => sum + Number(row.tokens), 0),
    }
  } finally {
    db.close()
  }
}

/** Launches hero one token under threshold, auto-close on; `prepare` adds settings and script. */
function launchesHero(prepare: (seed: CloseSeed & { dbPath: string }) => void): () => Hero {
  let hero: Hero | undefined
  let app: LaunchedApp | undefined
  let mock: MockLlm | undefined
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Retrieval blocks narrative, and the range embed clusters: both need the real embedder.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    const { dbPath } = seeded
    await installEmbedderModel(userDataDir)
    const starts = seedCloseTaskStarts(dbPath, HERO_BRANCH)
    const region = readRegion(dbPath)
    // One token over the region: nothing is owed at launch, and any turn crosses.
    setChapterTokenThreshold(dbPath, HERO_STORY, region.tokens + 1)
    setChapterAutoClose(dbPath, HERO_STORY, true)
    mock = await startMockLlm()
    mock.setNarrative(REPLY)
    setProviderEndpoint(dbPath, mock.url)
    const turnOf = (entryId: string): string => {
      const at = region.ids.indexOf(entryId)
      if (at === -1) throw new Error(`${entryId} is not in the open region`)
      return `t${at + 1}`
    }
    prepare({ dbPath, mock, starts, turnOf })
    app = await launchApp({ userDataDir, cleanupUserData: true })
    hero = { app, mock, starts, turnOf }
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  return () => {
    if (hero === undefined) throw new Error('the hero app has not launched')
    return hero
  }
}

/** Opens the story and waits out its embed drain; the branch the close will run on. */
async function openHero({ app }: Hero): Promise<string> {
  const page = app.window
  await openStory(page, HERO_TITLE)
  const branchId = await currentBranchId(page, HERO_STORY)
  expect(branchId, 'the branch the fixture was prepared on').toBe(HERO_BRANCH)
  // The range embed and the open-time drain share the embedder; let the drain finish first.
  await expect
    .poll(() => branchStaleTotal(page, branchId), {
      timeout: 120_000,
      message: 'the open-time drain never went quiet',
    })
    .toBe(0)
  return branchId
}

/** Takes the turn that crosses the threshold; the chained close's report, once it committed. */
async function closeByTurn({ app, mock }: Hero, branchId: string): Promise<CloseReport> {
  const page = app.window
  await takeTurn(page, ACTION, REPLY_MARKER)
  await expect
    .poll(() => runOutcomes(page, 'chapter-close', HERO_STORY), {
      timeout: 120_000,
      message: 'the chained close never finished',
    })
    .toEqual([expect.any(String)])
  const [outcome] = await runOutcomes(page, 'chapter-close', HERO_STORY)
  if (outcome !== 'completed') {
    // A scripted step that threw fails its task; the mock keeps the error for close().
    const said = await mock.close().then(
      () => 'nothing',
      (error: unknown) => String(error),
    )
    throw new Error(`the close ended ${outcome}; the mock reports ${said}`)
  }
  const rows = await queryApp(
    page,
    `SELECT c.close_report FROM chapters c
       JOIN pipeline_runs r ON r.action_id = json_extract(c.close_report, '$.actionId')
      WHERE c.branch_id = ? AND r.kind = 'chapter-close' AND r.story_id = ?`,
    [branchId, HERO_STORY],
  )
  const json = rows[0]?.[0]
  if (rows.length !== 1 || typeof json !== 'string') {
    throw new Error(`expected one chapter with the close's report: ${rows.length}`)
  }
  return JSON.parse(json) as CloseReport
}

const call = (name: string, args: Record<string, unknown>) => ({ toolCalls: [{ name, args }] })

/** The tools a request offers, in the order sent. */
const toolNamesOf = (request: MockRequest): string[] =>
  (request.body.tools as { function: { name: string } }[]).map((tool) => tool.function.name)

// memory/chapter-close.md → 3a: at a cap of 0 a close keeps updating lore and creates none.
test.describe('an auto close at a lore cap of 0', () => {
  const LORE = {
    title: 'The City Watch',
    body: 'Sworn to the Hollow rather than its rulers, the Watch walks in pairs after dark and leaves the bell tower alone.',
  }

  // Its handle as the Lore prompt lists it; a throw fails the call, and close() reports it.
  function watchHandle(request: MockRequest): string {
    const listed = new RegExp(`^- (lo\\d+): ${escapeRegExp(LORE.title)}$`, 'm')
    const handle = listed.exec(promptOf(request))?.[1]
    if (handle === undefined) throw new Error(`the Lore prompt lists no ${LORE.title}`)
    return handle
  }

  // By the task the prompt names, never by lane: a lane's key is its tools, so filtering on it
  // would make the assertion on the tools prove itself.
  const loreRequests = (mock: MockLlm): MockRequest[] =>
    mock.requests.filter((request) => promptOf(request).includes('# Your task: lore\n'))

  const loreRows = async (page: Page, branchId: string): Promise<[string, string, string][]> =>
    (await queryApp(page, `SELECT id, title, body FROM lore WHERE branch_id = ? ORDER BY id`, [
      branchId,
    ])) as [string, string, string][]

  const hero = launchesHero(({ dbPath, mock, starts, turnOf }) => {
    setCloseLoreCreateCap(dbPath, 0)
    mock.setToolSteps(
      ['read_row', 'update_lore'],
      [
        (request) => call('read_row', { id: watchHandle(request) }),
        (request) =>
          call('update_lore', {
            id: watchHandle(request),
            body: LORE.body,
            turns: [turnOf(starts.sceneEntryId)],
            why: 'The turn shows how the Watch keeps its rounds.',
          }),
      ],
    )
  })

  test('updates a seeded lore row, is offered no create and adds no row', async () => {
    test.setTimeout(300_000)
    const { app, mock, starts } = hero()
    const page = app.window
    const branchId = await openHero(hero())
    const before = await loreRows(page, branchId)
    expect(
      before.filter(([, title]) => title === LORE.title),
      'the seeded row the close updates',
    ).toHaveLength(1)

    const report = await closeByTurn(hero(), branchId)

    expect(await loreRows(page, branchId), 'one body rewritten, no row added').toEqual(
      before.map(([id, title, body]) => [id, title, title === LORE.title ? LORE.body : body]),
    )
    expect(
      report.calls
        .filter(({ task }) => task === 'lore')
        .map(({ part, tool, result, turns }) => [part, tool, result, turns]),
      'the Lore task’s calls in close_report',
    ).toEqual([
      [1, 'read_row', 'ok', []],
      [1, 'update_lore', 'ok', [starts.sceneEntryId]],
    ])
    expect(report.calls.map(({ tool }) => tool)).not.toContain('create_lore')
    expect(report.stopped).toEqual([])
    // The read, the update, and the reply that ends the task.
    expect(loreRequests(mock).map(toolNamesOf), 'what each Lore request offers').toEqual([
      ['read_row', 'update_lore'],
      ['read_row', 'update_lore'],
      ['read_row', 'update_lore'],
    ])
    await expect(mock.close(), 'every scripted step was taken').resolves.toBeUndefined()
  })
})

// memory/chapter-close.md → Conversations: a part's prose tasks share one conversation and one tool
// list, and code refuses a call outside the task.
test.describe('an auto close under `single`', () => {
  // Canon's 14, in its order.
  const PART_TOOLS = [
    'read_row',
    'create_lore',
    'update_lore',
    'search_world',
    'update_character',
    'update_faction',
    'update_thread',
    'merge_threads',
    'update_place',
    'update_item',
    'set_keywords',
    'mark_common_knowledge',
    'retire_entity',
    'flag_duplicate',
  ]
  const HAPPENINGS_TOOLS = ['read_row', 'read_turns', 'merge_happenings']
  const AWARENESS_TOOLS = ['read_turns', 'set_pin']
  // Run order. `opener` is the task whose user half opens the conversation a task runs on.
  const TASKS = [
    { task: 'happenings', tools: HAPPENINGS_TOOLS, opener: 'happenings' },
    { task: 'lore', tools: PART_TOOLS, opener: 'lore' },
    { task: 'identity', tools: PART_TOOLS, opener: 'lore' },
    { task: 'threads', tools: PART_TOOLS, opener: 'lore' },
    { task: 'upkeep', tools: PART_TOOLS, opener: 'lore' },
    { task: 'lifecycle', tools: PART_TOOLS, opener: 'lore' },
    { task: 'awareness', tools: AWARENESS_TOOLS, opener: 'awareness' },
  ]
  // Each prose task's last reply. Text, since a spent queue's empty reply would clear the
  // conversation the next task joins.
  const CLOSING = {
    lore: 'The lore is current.',
    identity: 'The cast is current.',
    threads: 'The threads are current.',
    upkeep: 'The places and items are current.',
    lifecycle: 'Nobody else left the story.',
  } as const

  // What each task's one landed write sets.
  const LORE = {
    title: 'The Bell-Tower Ledgers',
    body: 'Couriers of the Hollow hide their ledgers behind the loose stones of the bell tower, where the Watch never climbs.',
  }
  const TRAITS = ['watchful']
  // A seeded open thread, which gives Threads its start.
  const THREAD = 'Expose the Syndicate broker'
  const THREAD_DESCRIPTION = 'The ledger hidden in the bell tower names who Vorne answers to.'
  const KEYWORD = 'bell tower'
  const RETIRED = 'She leaves the Hollow for good once the ledger is hidden.'
  const PIN = 0.6

  // A row's handle as its task's prompt shows it; a throw fails the call, and close() reports it.
  function handleIn(request: MockRequest, pattern: RegExp): string {
    const handle = pattern.exec(promptOf(request))?.[1]
    if (handle === undefined) {
      throw new Error(`${request.task}: its prompt shows no ${pattern.source}`)
    }
    return handle
  }

  function scriptTasks({ mock, starts, turnOf }: CloseSeed): void {
    const [kept, absorbed] = starts.happenings
    const scene = [turnOf(starts.sceneEntryId)]
    const bell = [turnOf(starts.itemEntryId)]
    const character = escapeRegExp(starts.character.name)
    const characterRow = new RegExp(`^## (c\\d+): ${character}$`, 'm')
    const prose = (task: keyof typeof CLOSING, ...steps: MockToolStepReply[]): void =>
      mock.setToolSteps(PART_TOOLS, [...steps, { text: CLOSING[task] }], { task })

    mock.setToolSteps(HAPPENINGS_TOOLS, [
      (request) =>
        call('merge_happenings', {
          keep: handleIn(request, new RegExp(`### (hp\\d+): ${escapeRegExp(kept.title)}`)),
          absorb: [handleIn(request, new RegExp(`### (hp\\d+): ${escapeRegExp(absorbed.title)}`))],
          turns: [...scene, ...bell],
          why: 'Both record Odile hiding the one ledger in the bell tower.',
        }),
    ])
    prose(
      'lore',
      call('create_lore', {
        ...LORE,
        turns: bell,
        why: 'The turns show where the Hollow’s couriers keep their ledgers.',
      }),
    )
    prose(
      'identity',
      // Lifecycle's tool, on two rows Identity shows: a runner that dispatched it would flag them.
      (request) =>
        call('flag_duplicate', {
          id: handleIn(request, characterRow),
          partner: handleIn(request, new RegExp(`^## (c\\d+): (?!${character}$)`, 'm')),
          turns: scene,
          why: 'The turns show one courier under two names.',
        }),
      (request) =>
        call('update_character', {
          id: handleIn(request, characterRow),
          traits: TRAITS,
          turns: scene,
          why: 'She watches the street before she moves.',
        }),
    )
    prose('threads', (request) =>
      call('update_thread', {
        id: handleIn(request, new RegExp(`## (th\\d+): ${escapeRegExp(THREAD)} \\(`)),
        description: THREAD_DESCRIPTION,
        turns: scene,
        why: 'The hidden ledger moves the hunt for the broker on.',
      }),
    )
    prose('upkeep', (request) =>
      call('set_keywords', {
        id: handleIn(
          request,
          new RegExp(`## (i\\d+): ${escapeRegExp(starts.item.name)} \\(item, off the scene\\)`),
        ),
        add: [KEYWORD],
        turns: bell,
        why: 'The turn places the bell in its tower.',
      }),
    )
    prose('lifecycle', (request) =>
      call('retire_entity', {
        id: handleIn(request, new RegExp(`## (c\\d+): ${character} \\(character\\)`)),
        turns: scene,
        why: RETIRED,
      }),
    )
    mock.setToolSteps(AWARENESS_TOOLS, [
      (request) =>
        call('set_pin', {
          id: handleIn(
            request,
            new RegExp(
              `- (aw\\d+): ${character} \\(c\\d+\\), pin ${escapeRegExp(String(starts.awareness.pin))}`,
            ),
          ),
          value: PIN,
          turns: scene,
          why: 'The hidden ledger is what her part of the story now turns on.',
        }),
    ])
  }

  type SentMessage = { role: string; content: string | null }
  const messagesOf = (request: MockRequest): SentMessage[] => request.body.messages as SentMessage[]

  const flaggedRows = (page: Page, branchId: string): Promise<number> =>
    queryScalar(
      page,
      `SELECT COUNT(*) FROM entities WHERE branch_id = ? AND name_collision_flag = 1`,
      [branchId],
    )

  const hero = launchesHero(({ dbPath, ...seed }) => {
    setProfileCloseShape(dbPath, 'prof_classifier', { closeConversation: 'single' })
    scriptTasks(seed)
  })

  test('carries one conversation through a part’s prose tasks, and refuses a call outside its task', async () => {
    test.setTimeout(300_000)
    const { app, mock, starts } = hero()
    const page = app.window
    const branchId = await openHero(hero())
    const flaggedBefore = await flaggedRows(page, branchId)

    const report = await closeByTurn(hero(), branchId)
    const requestsOf = (name: string) => mock.requests.filter(({ task }) => task === name)

    await test.step('what each task’s requests offer, and the conversation they run on', () => {
      for (const { task, tools, opener } of TASKS) {
        const requests = requestsOf(task)
        expect(requests.length, `${task} made a request`).toBeGreaterThan(0)
        for (const request of requests) {
          expect(toolNamesOf(request), `what ${task} is offered`).toEqual(tools)
          expect(
            messagesOf(request).find(({ role }) => role === 'user')?.content,
            `${task} runs on the conversation ${opener} opened`,
          ).toMatch(new RegExp(`^# Your task: ${opener}\\n`))
        }
      }
    })

    await test.step('Identity joins on Lore’s closing text', () => {
      expect(messagesOf(requestsOf('identity')[0]).slice(-2)).toMatchObject([
        { role: 'assistant', content: CLOSING.lore },
        { role: 'user', content: expect.stringMatching(/^# Your task: identity\n/) },
      ])
    })

    await test.step('Identity’s flag_duplicate is refused with its own four tools, and flags nothing', async () => {
      const identity = requestsOf('identity')
      expect(identity.length, 'the refused call, the write, the closing text').toBe(3)
      const answer = messagesOf(identity[1]).at(-1)
      expect(answer?.role).toBe('tool')
      expect(answer?.content).toContain('search_world, read_row, update_character, update_faction')
      expect(await flaggedRows(page, branchId)).toBe(flaggedBefore)
    })

    await test.step('close_report holds each task’s write, and no Identity call to flag_duplicate', () => {
      expect(report.calls.map(({ task, tool, result }) => [task, tool, result])).toEqual([
        ['happenings', 'merge_happenings', 'ok'],
        ['lore', 'create_lore', 'ok'],
        ['identity', 'update_character', 'ok'],
        ['threads', 'update_thread', 'ok'],
        ['upkeep', 'set_keywords', 'ok'],
        ['lifecycle', 'retire_entity', 'ok'],
        ['awareness', 'set_pin', 'ok'],
      ])
      expect(report.stopped).toEqual([])
    })

    await test.step('each task’s scripted write landed', async () => {
      const [kept, absorbed] = starts.happenings
      expect(
        await queryApp(page, `SELECT id FROM happenings WHERE branch_id = ? AND id IN (?, ?)`, [
          branchId,
          kept.id,
          absorbed.id,
        ]),
        'Happenings merged the pair into the first',
      ).toEqual([[kept.id]])
      expect(
        await queryScalar(
          page,
          `SELECT COUNT(*) FROM lore WHERE branch_id = ? AND title = ? AND body = ?`,
          [branchId, LORE.title, LORE.body],
        ),
        'Lore created its row',
      ).toBe(1)
      expect(
        await queryApp(
          page,
          `SELECT json_extract(state, '$.traits'), status, retired_reason
             FROM entities WHERE branch_id = ? AND id = ?`,
          [branchId, starts.character.id],
        ),
        'Identity wrote her traits, then Lifecycle retired her',
      ).toEqual([[JSON.stringify(TRAITS), 'retired', RETIRED]])
      expect(
        await queryApp(page, `SELECT description FROM threads WHERE branch_id = ? AND title = ?`, [
          branchId,
          THREAD,
        ]),
        'Threads moved the thread on',
      ).toEqual([[THREAD_DESCRIPTION]])
      expect(
        await queryApp(page, `SELECT keywords FROM entities WHERE branch_id = ? AND id = ?`, [
          branchId,
          starts.item.id,
        ]),
        'Upkeep gave the item its first keyword',
      ).toEqual([[JSON.stringify([KEYWORD])]])
      expect(
        await queryApp(
          page,
          `SELECT decay_resistance FROM happening_awareness WHERE branch_id = ? AND id = ?`,
          [branchId, starts.awareness.id],
        ),
        'Awareness raised her pin',
      ).toEqual([[PIN]])
    })

    await expect(mock.close(), 'every scripted step was taken').resolves.toBeUndefined()
  })
})
