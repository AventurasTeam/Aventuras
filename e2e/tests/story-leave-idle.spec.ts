import { expect, test } from '@playwright/test'

import { gatedPassReply, passProbe } from '../flows/classifier-pass'
import { currentBranchId, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { EXAMPLES, startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  parkClassifierWatermarkAtLastReply,
  removeUserDataDir,
  setClassifierCadence,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { appSettings } from '../locators/settings'
import { storyLeave } from '../locators/story-leave'

// principles.md → Affordance loci: a story that goes idle under the leave dialog closes it, or opens
// the other story by itself. Neither may cost the user what they typed.
const HERO_TITLE = 'The Veilstone Courier'
// Its lead is seeded stale, so App Settings' Embedding models tab lists it.
const OTHER_STORY = 'story_active2'
const UNREADABLE_PASS = { happenings: 'not a list' }
const SENT = 'E2E-IDLE-KEPT I hide the letter under the third plank.'

test.describe('what the user typed, when their story goes idle under the leave dialog', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeEach(async () => {
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    setClassifierCadence(seeded.dbPath, 'story_hero', 2)
    parkClassifierWatermarkAtLastReply(seeded.dbPath, 'br_hero_main')
    app = await launchApp({ userDataDir, cleanupUserData: true })
    await home.openStory(app.window, HERO_TITLE).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 20_000 })
  })

  test.afterEach(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  const { branchId, pollEntryId, passOutcomes, passCalls, heldPass, send } = passProbe(
    () => app.window,
    () => mock,
  )

  /** The text the branch's system entry holds; null without an entry, or with one that has none. */
  async function heldText(branch: string): Promise<unknown> {
    const rows = await queryApp(
      app.window,
      `SELECT json_extract(metadata, '$.systemFailure.submission.content')
       FROM story_entries WHERE branch_id = ? AND kind = 'system'`,
      [branch],
    )
    return rows[0]?.[0] ?? null
  }

  /** A turn whose memory pass fails, so the next Send runs the pass first; that one is held. */
  async function sendBehindAnOwedPass(): Promise<void> {
    mock.setStructured('periodic-classifier', UNREADABLE_PASS)
    await send('E2E-IDLE-U1 I ride.', 'E2E-IDLE-R1 the road is long.')
    await expect.poll(passOutcomes, { timeout: 30_000 }).toEqual(['failed'])
    mock.holdNextStructured('periodic-classifier')
    const calls = passCalls()
    await send(SENT, 'never written')
    await heldPass(calls)
  }

  /** From the reader to another story's, which asks first while this one runs. */
  async function toTheOtherReader(): Promise<void> {
    const page = app.window
    await chrome.actionsTrigger(page).click()
    await chrome.openAppSettingsRow(page).click()
    await page.waitForURL(/\/settings/)
    await appSettings.embeddingModelsTab(page).click()
    await appSettings.storyStatusOpenSettings(page, OTHER_STORY).click()
    await page.waitForURL(new RegExp(`/story-settings/${OTHER_STORY}`))
    await chrome.actionsTrigger(page).click()
    await chrome.goToReaderRow(page).click()
    await expect(storyLeave.dialog(page)).toBeVisible()
  }

  async function otherReaderOpensByItself(): Promise<void> {
    const other = await currentBranchId(app.window, OTHER_STORY)
    await app.window.waitForURL(new RegExp(`/reader-composer/${other}`))
    await expect(storyLeave.dialog(app.window)).toBeHidden()
    // Both readers stand in the document until the left story's screens have gone.
    await expect(reader.composer(app.window)).toHaveCount(1, { timeout: 20_000 })
  }

  test('a Send whose memory update fails there keeps its text on the entry', async () => {
    const branch = await branchId()
    await sendBehindAnOwedPass()
    await toTheOtherReader()

    mock.releaseStructured()

    await expect.poll(passOutcomes, { timeout: 30_000 }).toEqual(['failed', 'failed'])
    await otherReaderOpensByItself()
    await expect.poll(() => heldText(branch)).toBe(SENT)
  })

  test('a Retry whose memory update succeeds there keeps the text as a notice', async () => {
    const page = app.window
    const branch = await branchId()
    await sendBehindAnOwedPass()
    // A draft in the composer leaves the text on the entry, for its Retry to run with.
    await reader.composer(page).fill('another draft')
    mock.releaseStructured()
    await expect.poll(() => heldText(branch), { timeout: 30_000 }).toBe(SENT)
    await reader.composer(page).fill('')
    mock.setStructured('periodic-classifier', EXAMPLES['periodic-classifier'])
    mock.holdNextStructured('periodic-classifier')
    const calls = passCalls()
    await reader.retrySystemEntry(page).click()
    await heldPass(calls)
    await toTheOtherReader()

    mock.releaseStructured()

    await expect.poll(passOutcomes, { timeout: 30_000 }).toEqual(['failed', 'failed', 'completed'])
    await otherReaderOpensByItself()
    await expect.poll(() => heldText(branch)).toBe(SENT)
  })

  // The focus is back on the arrow that asked, so the Enter meant for Stay lands there.
  test('an Enter pressed as the dialog closes by itself leaves nothing, and a later one leaves', async () => {
    const page = app.window
    const branch = await branchId()
    mock.setStructured('periodic-classifier', gatedPassReply('E2E-IDLE-H1'))
    mock.holdNextStructured('periodic-classifier')
    const calls = passCalls()
    await send('E2E-IDLE-U2 I ride.', 'E2E-IDLE-R2 the road is long.')
    await pollEntryId(branch, 'E2E-IDLE-R2')
    await heldPass(calls)
    const draft = 'my next move, typed while memory updates'
    await reader.composer(page).fill(draft)
    await chrome.back(page).click()
    await expect(storyLeave.dialog(page)).toBeVisible()

    mock.releaseStructured()
    await storyLeave.closed(page)
    await expect(chrome.back(page)).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(new RegExp(`/reader-composer/${branch}`))
    await expect(reader.composer(page)).toHaveValue(draft)

    // Past the half second in which a leave does nothing.
    await page.waitForTimeout(600)
    await expect(reader.composer(page)).toHaveValue(draft)
    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
  })
})
