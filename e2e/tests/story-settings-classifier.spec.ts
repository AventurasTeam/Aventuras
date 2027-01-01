import { expect, test, type Page } from '@playwright/test'

import type { EntryMetadata, StorySettings } from '@/lib/db'

import { passProbe } from '../flows/classifier-pass'
import { openStory } from '../flows/navigation'
import { takeTurn } from '../flows/turn'
import { pollEntryIdOf, queryApp, queryScalar } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { escapeRegExp, knownCopy, t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  parkClassifierWatermarkAtLastReply,
  removeUserDataDir,
  setClassifierCadence,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'

// classifier.md → Settings · Memory · Classifier panel, over the seams no story reaches: what real
// turns store, a link through the leave guard into the reader, and a pass that reads the settings
// a Save wrote the moment before.

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
const HERO_BRANCH = 'br_hero_main'
// The seeded narrative profile's model, which every reply below records.
const MODEL = 'seed/narrative'

const RECORD = 'storySettings:memory.classifier.record'
const WAITING = 'storySettings:memory.classifier.status.waiting'
// Any count, in either plural form.
const ANY_WAITING = new RegExp(
  [1, 6]
    .map((count) =>
      escapeRegExp(knownCopy(WAITING, { count })).replace(String(count), () => '\\d+'),
    )
    .join('|'),
)

const PARSED = 'E2E-RECORD-R1'
const MALFORMED = 'E2E-RECORD-R2'
const CUT = 'E2E-RECORD-R3'

const PARSED_REPLY = `${PARSED} The ferryman nods and takes the coin.
<state>
  <scene_entities></scene_entities>
  <world_time_delta>0</world_time_delta>
</state>`

// No number in the delta, so that one field fails its parse.
const MALFORMED_REPLY = `${MALFORMED} The rope groans as the raft swings out.
<state>
  <scene_entities></scene_entities>
  <world_time_delta>a while</world_time_delta>
</state>`

// Ends right after the opener: a block cut between two whole tags can parse clean. The prose is
// taller than the window, so the reply above it is off screen.
const STROKES = Array.from({ length: 40 }, (_, i) => `The ferryman counts stroke ${i + 1}.`)
const CUT_REPLY = `${CUT} The far bank does not come.\n\n${STROKES.join('\n\n')}\n<state>`

type Reply = { id: string; position: number; metadata: EntryMetadata }

const entryLabel = (position: number): string => t('entryRef', { n: position })

async function storedSettings(page: Page): Promise<StorySettings> {
  const [[json]] = await queryApp(page, `SELECT settings FROM stories WHERE id = ?`, [HERO_STORY])
  return JSON.parse(json as string) as StorySettings
}

async function replyOf(page: Page, marker: string): Promise<Reply> {
  const id = await pollEntryIdOf(page, HERO_BRANCH, marker)
  const [[position, metadata]] = await queryApp(
    page,
    `SELECT position, metadata FROM story_entries WHERE branch_id = ? AND id = ?`,
    [HERO_BRANCH, id],
  )
  return {
    id,
    position: Number(position),
    metadata: JSON.parse(metadata as string) as EntryMetadata,
  }
}

const failedFieldsOf = ({ metadata }: Reply): string[] | undefined =>
  metadata.stateReport?.failedFields?.map(({ field }) => field)

async function openMemory(page: Page): Promise<void> {
  await storySettings.openFromReader(page).click()
  await storySettings.memoryTab(page).click()
  await expect(storySettings.memoryKnobsPanel(page)).toBeVisible()
}

// Serial, one shared app: each test starts on the screen the one before left.
test.describe.serial('story settings — the classifier panel and the piggyback record', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined
  let parked: number
  let parsed: Reply
  let malformed: Reply
  let cut: Reply

  test.beforeAll(async () => {
    // Retrieval blocks narrative: no installed embedder, no reply.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    // Past the three turns' six entries, so no turn chains a pass: the one below is the button's.
    setClassifierCadence(seeded.dbPath, HERO_STORY, 100)
    parked = parkClassifierWatermarkAtLastReply(seeded.dbPath, HERO_BRANCH)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  const { branchId, classifierStatus, passOutcomes } = passProbe(
    () => app.window,
    () => mock,
  )

  // Every shape of the pass: the places one is a name of its own.
  const passAgents = () =>
    mock.requests.map((r) => r.agent).filter((agent) => agent?.startsWith('periodic-classifier'))

  async function expectThreeTurnsRecorded(): Promise<void> {
    const page = app.window
    const record = storySettings.piggybackRecord(page)
    // One line per model, and every turn ran on this one.
    await expect(record.getByText(MODEL)).toHaveCount(1)
    for (const outcome of ['parsed', 'fellBack', 'cutOff'])
      await expect(record).toContainText(knownCopy(`${RECORD}.${outcome}`, { count: 1 }))
    await expect(record).toContainText(knownCopy(`${RECORD}.cut.inBlock`))
    await expect(storySettings.recordEntryLink(page, cut.position)).toBeVisible()
    await expect(storySettings.recordEntryLink(page, malformed.position)).toBeVisible()
    await expect(storySettings.recordEntryLink(page, parsed.position)).toHaveCount(0)
  }

  test('before any turn the record says none has tried piggyback', async () => {
    const page = app.window
    await openStory(page, HERO_TITLE)
    expect(await branchId(), "the hero story's current branch").toBe(HERO_BRANCH)
    expect((await storedSettings(page)).piggybackMode, 'the fixture has piggyback on').toBe('on')

    await openMemory(page)
    await expect(storySettings.piggybackRecord(page)).toContainText(knownCopy(`${RECORD}.noneYet`))
    await expect(storySettings.classifierStatus(page)).toContainText(entryLabel(parked))

    await chrome.back(page).click()
    await expect(reader.composer(page)).toBeVisible()
  })

  test('three turns store a block that parsed, one that failed and one the reply was cut in', async () => {
    // The first turn embeds every stale row of the branch.
    test.setTimeout(180_000)
    const page = app.window

    mock.setNarrative(PARSED_REPLY)
    await takeTurn(page, 'E2E-RECORD-U1 I pay the ferryman.', PARSED)
    mock.setNarrative(MALFORMED_REPLY)
    await takeTurn(page, 'E2E-RECORD-U2 I push off from the pier.', MALFORMED)
    mock.setNarrative(CUT_REPLY)
    mock.cutNextNarrative()
    await takeTurn(page, 'E2E-RECORD-U3 I watch the far bank.', CUT)

    parsed = await replyOf(page, PARSED)
    malformed = await replyOf(page, MALFORMED)
    cut = await replyOf(page, CUT)
    for (const { metadata } of [parsed, malformed, cut]) expect(metadata.model).toBe(MODEL)

    expect(parsed.metadata.stateReport?.layer).toBe('piggyback_tagged_block')
    expect(failedFieldsOf(parsed)).toBeUndefined()
    expect(failedFieldsOf(malformed)).toEqual(['worldTimeDelta'])
    expect(malformed.metadata.stateReport).not.toHaveProperty('blockCutOff')
    // The cut fell in the block, so the prose is whole and carries no mark of its own.
    expect(failedFieldsOf(cut)).toEqual(['state'])
    expect(cut.metadata.stateReport?.blockCutOff).toBe(true)
    expect(cut.metadata).not.toHaveProperty('cutOff')

    expect(await passOutcomes(), 'no turn chained a pass').toEqual([])
    // The reader can start a stream disengaged and leave that reply below the fold. End is pressed
    // on a button: in a text field it only moves the caret.
    await chrome.back(page).press('End')
    // The link two tests on must move the reader to be seen landing.
    await expect(reader.row(page, cut.id)).toBeInViewport()
    await expect(reader.row(page, malformed.id)).not.toBeInViewport()
  })

  test('the record counts the three turns and lists the two that fell back', async () => {
    await openMemory(app.window)
    await expectThreeTurnsRecorded()
  })

  test("a listed turn's link asks over an unsaved toggle, and Discard lands the reader on the turn", async () => {
    const page = app.window
    const toggle = storySettings.piggybackToggle(page)
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()

    await storySettings.recordEntryLink(page, malformed.position).click()
    await expect(storySettings.unsavedDialog(page)).toBeVisible()
    await expect(page).toHaveURL(/\/story-settings\//)
    await storySettings.unsavedDiscard(page).click()

    await page.waitForURL(/\/reader-composer\//)
    await expect(reader.row(page, malformed.id)).toBeInViewport({ timeout: 20_000 })
    expect((await storedSettings(page)).piggybackMode).toBe('on')
  })

  test('piggyback saved off still shows the turns that tried it', async () => {
    const page = app.window
    await openMemory(page)
    const toggle = storySettings.piggybackToggle(page)
    await expect(toggle).toBeChecked()
    await toggle.click()
    await storySettings.save(page).click()

    await expect.poll(async () => (await storedSettings(page)).piggybackMode).toBe('off')
    await expect(storySettings.save(page)).toBeHidden()
    await expect(toggle).not.toBeChecked()
    await expectThreeTurnsRecorded()
  })

  test('Run classifier now asks over an unsaved switch, and Save starts one pass that reads it', async () => {
    const page = app.window
    const status = storySettings.classifierStatus(page)
    const newest = await queryScalar(
      page,
      `SELECT MAX(position) FROM story_entries WHERE branch_id = ? AND kind <> 'system'`,
      [HERO_BRANCH],
    )
    const waiting = await queryScalar(
      page,
      `SELECT COUNT(*) FROM story_entries
        WHERE branch_id = ? AND kind <> 'system' AND position > ?`,
      [HERO_BRANCH, parked],
    )
    expect(waiting, 'three turns of two entries').toBe(6)
    await expect(status).toContainText(knownCopy(WAITING, { count: 6 }))
    expect((await storedSettings(page)).classifierMentionedPlaces).toBe(false)

    await storySettings.mentionedPlaces(page).click()
    await storySettings.runClassifierNow(page).click()
    await expect(storySettings.unsavedDialog(page)).toBeVisible()
    expect(passAgents(), 'nothing starts under the question').toEqual([])
    expect(await passOutcomes()).toEqual([])
    expect((await storedSettings(page)).classifierMentionedPlaces).toBe(false)

    await storySettings.unsavedSave(page).click()
    await expect.poll(passOutcomes, { timeout: 30_000 }).toEqual(['completed'])
    expect((await storedSettings(page)).classifierMentionedPlaces).toBe(true)
    // This shape exists only with the switch on: the pass read what the Save had just written.
    expect(passAgents()).toEqual(['periodic-classifier-places'])
    expect(await classifierStatus(HERO_BRANCH)).toEqual(['idle', null, newest])

    // The entry first: the running line shows no count either.
    await expect(status).toContainText(entryLabel(newest))
    await expect(status).not.toContainText(ANY_WAITING)
    await expect(storySettings.unsavedDialog(page)).toBeHidden()
    await expect(storySettings.save(page)).toBeHidden()
  })
})
