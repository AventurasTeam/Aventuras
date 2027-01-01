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
} from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { escapeRegExp } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { promptOf, startMockLlm, type MockLlm, type MockRequest } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  removeUserDataDir,
  seedCloseTaskStarts,
  setChapterAutoClose,
  setChapterTokenThreshold,
  setCloseLoreCreateCap,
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

/**
 * Registers its describe's launch: the hero story one token under its threshold with auto-close on
 * and a start for every close task. `prepare` runs before launch, for its settings and its script.
 */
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
    const { app, mock } = hero()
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
        .map(({ part, tool, result }) => [part, tool, result]),
      'the Lore task’s calls in close_report',
    ).toEqual([
      [1, 'read_row', 'ok'],
      [1, 'update_lore', 'ok'],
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
