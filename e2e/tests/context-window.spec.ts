import { expect, test, type Locator, type Page } from '@playwright/test'

import type { ProviderInstance } from '@/lib/db'

import { gatedPassReply, heldRun, passProbe } from '../flows/classifier-pass'
import { waitForTurnTerminal } from '../flows/turn'
import { currentBranchId, entryIdOf, pollEntryIdOf, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { copyNumber, copyPattern, t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  parkClassifierWatermarkAtLastReply,
  removeUserDataDir,
  setClassifierCadence,
  setContextWindowOverride,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { memoryBanner } from '../locators/memory-banner'
import { reader } from '../locators/reader'
import { appSettings } from '../locators/settings'
import { storyLeave } from '../locators/story-leave'
import { toast } from '../locators/toast'

// architecture.md → Model context window, at the seams unit tests miss (testing.md → Coverage):
// boot-read window, real SSE transport, the reader's entry, boot-wired toast, Set window.

// Seeded narrative model, which the classifier profile shares (lib/db/devtools/seed-dataset.ts).
const SEED_MODEL = 'seed/narrative'
// Its provider, and the display name the truncation toast names it by.
const SEED_PROVIDER = 'prov_local'
const SEED_PROVIDER_NAME = 'Local (seed)'
const STORY = 'The Veilstone Courier'

type SystemRow = { content: string; kind: unknown; failure: unknown; submission: unknown }

async function systemRows(page: Page, branchId: string): Promise<SystemRow[]> {
  const rows = await queryApp(
    page,
    `SELECT content,
            json_extract(metadata, '$.systemFailure.kind'),
            json_extract(metadata, '$.systemFailure.failure'),
            json_extract(metadata, '$.systemFailure.submission.content')
     FROM story_entries WHERE branch_id = ? AND kind = 'system'`,
    [branchId],
  )
  return rows.map(([content, kind, failure, submission]) => ({
    content: content as string,
    kind,
    failure,
    submission,
  }))
}

// The seeded branch ends on a plain system row (no systemFailure), which the first Send deletes,
// so the wait is for one row that carries a failure kind, not for any one row.
async function failureRow(page: Page, branchId: string): Promise<SystemRow> {
  await expect
    .poll(async () => (await systemRows(page, branchId)).map((row) => row.kind), {
      timeout: 30_000,
    })
    .toEqual([expect.any(String)])
  const [row] = await systemRows(page, branchId)
  return row
}

async function systemEntryId(page: Page, branchId: string): Promise<string> {
  const rows = await queryApp(
    page,
    `SELECT id FROM story_entries WHERE branch_id = ? AND kind = 'system'`,
    [branchId],
  )
  expect(rows, 'one system entry on the branch').toHaveLength(1)
  return rows[0]?.[0] as string
}

// The user's window for `modelId` on the seeded provider, as stored.
async function storedWindow(page: Page, modelId: string): Promise<number | undefined> {
  const [[json]] = await queryApp(page, `SELECT providers FROM app_settings WHERE id = 'singleton'`)
  const provider = (JSON.parse(json as string) as ProviderInstance[]).find(
    (p) => p.id === SEED_PROVIDER,
  )
  const overrides = provider?.contextWindowOverrides ?? {}
  return Object.hasOwn(overrides, modelId) ? overrides[modelId] : undefined
}

async function promptTotal(page: Page, entryId: string): Promise<number> {
  const rows = await queryApp(
    page,
    `SELECT json_extract(metadata, '$.tokens.prompt') FROM story_entries WHERE id = ?`,
    [entryId],
  )
  return Number(rows[0]?.[0] ?? 0)
}

// data-model.md → Entry metadata shape: the token breakdown's fields, null when absent.
async function metadataFields(
  page: Page,
  sql: string,
  params: unknown[],
  paths: readonly string[],
): Promise<unknown[]> {
  const columns = paths.map((path) => `json_extract(metadata, '${path}')`).join(', ')
  const rows = await queryApp(page, `SELECT ${columns} FROM story_entries WHERE ${sql}`, params)
  return rows[0] ?? []
}

const streamedCalls = (mock: MockLlm): number => mock.requests.filter((r) => r.streamed).length

test.describe('context window — a turn over a configured window', () => {
  // Serial: Set window presses the entry the refusal leaves.
  test.describe.configure({ mode: 'serial' })

  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  // Far under any narrative prompt the seeded story builds.
  const WINDOW = 100
  // What the user raises it to from the entry's Set window.
  const RAISED_WINDOW = 32_768

  test.beforeAll(async () => {
    // Retrieval blocks narrative: no embedder, no call to refuse.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    setContextWindowOverride(seeded.dbPath, SEED_MODEL, WINDOW)
    // No pass chains under this turn, so the first Send owes nothing before the check.
    setClassifierCadence(seeded.dbPath, 'story_hero', 100)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('is refused before it is sent, with the numbers on its entry and the input held', async () => {
    const page = app.window
    await home.openStory(page, STORY).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    const branchId = await currentBranchId(page, 'story_hero')

    await reader.composer(page).fill('E2E-WINDOW-CHECK-U1 I ride for the ford.')
    await reader.send(page).click()

    const row = await failureRow(page, branchId)
    expect([row.kind, row.failure]).toEqual(['context-window', 'check'])
    expect(row.submission).toEqual(expect.stringContaining('E2E-WINDOW-CHECK-U1'))
    const copy = copyPattern('reader:systemEntry.failure.contextWindow.check', {
      fixed: {
        model: SEED_MODEL,
        window: WINDOW,
        source: t('common:contextWindowSource.configured'),
      },
      numbers: ['estimate'],
    }).exec(row.content)
    expect(copy, row.content).not.toBeNull()
    expect(copyNumber(copy, 'estimate')).toBeGreaterThan(WINDOW)
    // The refused prompt's sections reach its entry, for its Details.
    const [history, other] = await metadataFields(
      page,
      "branch_id = ? AND kind = 'system'",
      [branchId],
      ['$.systemFailure.promptSections.history', '$.systemFailure.promptSections.other'],
    )
    expect(Number(history)).toBeGreaterThan(0)
    expect(other === null || Number(other) >= 0).toBe(true)
    // The check refuses before anything is sent: nothing reached the server.
    expect(mock.requests).toHaveLength(0)
    expect(await entryIdOf(page, branchId, 'E2E-WINDOW-CHECK-U1')).toBeUndefined()

    await expect(reader.retrySystemEntry(page)).toBeVisible()
    await expect(reader.dismissSystemEntry(page)).toBeVisible()
    // A window entry's fix is Set window, never a profile fix.
    const entry = reader.row(page, await systemEntryId(page, branchId))
    await expect(reader.setWindow(entry)).toBeVisible()
    await expect(reader.fixProfile(page)).toHaveCount(0)
  })

  test("its Set window opens the model's window editor over the story, and Back returns to it", async () => {
    const page = app.window
    const branchId = await currentBranchId(page, 'story_hero')
    const entry = reader.row(page, await systemEntryId(page, branchId))
    expect(await storedWindow(page, SEED_MODEL)).toBe(WINDOW)

    await reader.setWindow(entry).click()
    // Idle story: a busy one can't be pressed, since the edit gate disables the entry's fix.
    await page.waitForURL(/\/settings/)
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    const editor = appSettings.windowEditor(page, SEED_MODEL)
    await expect(editor).toBeVisible()
    // Open on the model the entry named, holding its configured figure.
    await expect(appSettings.windowInput(editor)).toHaveValue(String(WINDOW))

    await appSettings.windowInput(editor).fill(String(RAISED_WINDOW))
    await appSettings.windowSave(editor).click()
    await expect(editor).toBeHidden()
    await expect.poll(() => storedWindow(page, SEED_MODEL)).toBe(RAISED_WINDOW)

    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    await expect(reader.setWindow(entry)).toBeVisible()
  })

  test("its Set window can't be pressed while a run on the story is in flight", async () => {
    const page = app.window
    const branchId = await currentBranchId(page, 'story_hero')
    const entry = reader.row(page, await systemEntryId(page, branchId))
    const { runOutcome } = passProbe(
      () => page,
      () => mock,
    )
    const refreshCalls = () => mock.requests.filter((r) => r.agent === 'suggestion-refresh').length
    await expect(reader.setWindow(entry)).toBeEnabled()

    // The raised window lets a suggestion refresh through to the mock, which holds it: the story
    // is busy, and the refresh leaves the entry standing.
    const before = refreshCalls()
    mock.holdNextStructured('suggestion-refresh')
    await reader.suggestionRefreshAny(page).click()
    const refresh = await heldRun(
      page,
      { kind: 'suggestion-refresh', storyId: 'story_hero', calls: refreshCalls },
      before,
    )
    // Every run on a story holds the edit gate, which disables the entry's fix: no press reaches
    // a leave guard while the story is busy.
    await expect(reader.setWindow(entry)).toBeDisabled()

    mock.releaseStructured()
    await expect.poll(() => runOutcome(refresh), { timeout: 20_000 }).toBe('completed')
    await expect(reader.setWindow(entry)).toBeEnabled()
  })

  test("a window cut-off notice's Set window opens the window editor while a run on the story is in flight", async () => {
    const page = app.window
    const branchId = await currentBranchId(page, 'story_hero')
    const { runOutcome } = passProbe(
      () => page,
      () => mock,
    )
    const refreshCalls = () => mock.requests.filter((r) => r.agent === 'suggestion-refresh').length
    expect(await storedWindow(page, SEED_MODEL)).toBe(RAISED_WINDOW)

    // The server claims a prompt past the raised window, so the cut reads as the window's while
    // the pre-send estimate still passes the check.
    mock.setNarrative('E2E-WINDOW-CUT-R1 the ford rises past the stirrups, and the')
    mock.cutNextNarrative()
    mock.reportNextPromptTokens(40_000)
    await reader.composer(page).fill('E2E-WINDOW-CUT-U1 I urge the horse on.')
    await reader.send(page).click()
    const replyId = await pollEntryIdOf(page, branchId, 'E2E-WINDOW-CUT-R1')
    await waitForTurnTerminal(page)
    const [cutOff] = await metadataFields(page, 'id = ?', [replyId], ['$.cutOff'])
    expect(JSON.parse(cutOff as string)).toMatchObject({
      cause: 'window',
      limit: RAISED_WINDOW,
      modelRef: { providerId: SEED_PROVIDER, modelId: SEED_MODEL },
    })
    await expect(reader.cutOffNotice(page, replyId, 'window', RAISED_WINDOW)).toBeVisible()

    // A suggestion refresh's prompt fits the raised window, so the mock holds it: the story is busy.
    const before = refreshCalls()
    mock.holdNextStructured('suggestion-refresh')
    await reader.suggestionRefreshAny(page).click()
    const refresh = await heldRun(
      page,
      { kind: 'suggestion-refresh', storyId: 'story_hero', calls: refreshCalls },
      before,
    )

    await reader.setWindow(reader.row(page, replyId)).click()
    // App Settings opens above the busy story: a leave guard holding the push would keep the URL
    // on the reader.
    await page.waitForURL(/\/settings/)
    const editor = appSettings.windowEditor(page, SEED_MODEL)
    await expect(editor).toBeVisible()
    await expect(storyLeave.dialog(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    expect(await runOutcome(refresh)).toBeNull()

    mock.releaseStructured()
    await expect.poll(() => runOutcome(refresh), { timeout: 20_000 }).toBe('completed')
  })
})

// Serial: each test sends from the reader the first opened, and the toast's once-per-model rule
// spans the app session the turns share.
test.describe('context window — a provider overflow, then the truncation cross-check', () => {
  test.describe.configure({ mode: 'serial' })

  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined
  // Prompt total recorded on a turn the server counted in full; set by the usage test.
  let fullPrompt = 0

  test.beforeAll(async () => {
    // Retrieval blocks narrative: no installed embedder, no reply.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    // A turn writes two entries: with the watermark at the last reply, the first three turns
    // (retried overflow, usage, under-reported) owe one pass, after the third.
    setClassifierCadence(seeded.dbPath, 'story_hero', 6)
    parkClassifierWatermarkAtLastReply(seeded.dbPath, 'br_hero_main')
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  const { passCalls, heldPass, runOutcome } = passProbe(
    () => app.window,
    () => mock,
  )

  async function send(action: string, reply: string): Promise<void> {
    mock.setNarrative(reply)
    await reader.composer(app.window).fill(action)
    await reader.send(app.window).click()
  }

  // The counts vary with the prompt, so the toast is found by its whole copy with both captured.
  const truncationCopy = (): RegExp =>
    copyPattern('common:truncationWarningOnProvider', {
      fixed: { model: SEED_MODEL, provider: SEED_PROVIDER_NAME },
      numbers: ['reported', 'estimate'],
    })
  // The under-reported test sees it, so a count of 0 elsewhere isn't a locator matching nothing.
  const truncationToast = (): Locator => toast.message(app.window, truncationCopy())

  test('a provider overflow fails the turn after one request, and Retry resends the held input', async () => {
    const page = app.window
    await home.openStory(page, STORY).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    const branchId = await currentBranchId(page, 'story_hero')
    const before = streamedCalls(mock)

    mock.overflowNextNarrative()
    await send('E2E-OVERFLOW-U1 I call across the ford.', 'E2E-OVERFLOW-R1 the ferryman answers.')

    const row = await failureRow(page, branchId)
    expect([row.kind, row.failure]).toEqual(['context-window', 'provider'])
    expect(row.submission).toEqual(expect.stringContaining('E2E-OVERFLOW-U1'))
    const copy = copyPattern('reader:systemEntry.failure.contextWindow.provider', {
      texts: ['message'],
      numbers: ['estimate'],
    }).exec(row.content)
    expect(copy, row.content).not.toBeNull()
    // llama.cpp's own message, quoted as the server sent it.
    expect(copy?.groups?.message).toContain('exceeds the available context size')
    // The window is unknown, so the check let the call through, but the estimate was still counted.
    expect(copyNumber(copy, 'estimate')).toBeGreaterThan(0)
    // Never retried: one request, rejected.
    expect(streamedCalls(mock)).toBe(before + 1)
    await expect(reader.retrySystemEntry(page)).toBeVisible()
    await expect(reader.fixProfile(page)).toHaveCount(0)

    await reader.retrySystemEntry(page).click()

    await pollEntryIdOf(page, branchId, 'E2E-OVERFLOW-R1')
    expect(
      await entryIdOf(page, branchId, 'E2E-OVERFLOW-U1'),
      'Retry resent the held input',
    ).toBeDefined()
    await expect
      .poll(async () => (await systemRows(page, branchId)).length, { timeout: 15_000 })
      .toBe(0)
    expect(streamedCalls(mock)).toBe(before + 2)
  })

  test('a streamed turn records the prompt total the server reported, and warns of nothing', async () => {
    const page = app.window
    const branchId = await currentBranchId(page, 'story_hero')
    await waitForTurnTerminal(page)

    await send('E2E-USAGE-U1 I step off the ferry.', 'E2E-USAGE-R1 the bank is mud to the ankle.')
    const replyId = await pollEntryIdOf(page, branchId, 'E2E-USAGE-R1')
    await waitForTurnTerminal(page)

    // includeUsage asks for it; without it a stream reports none and the total reads 0.
    fullPrompt = await promptTotal(page, replyId)
    expect(fullPrompt).toBeGreaterThan(0)
    // The harness counts near the app's estimate, so a full count raises no warning.
    expect(await truncationToast().count()).toBe(0)
    // Through the real openai-compatible adapter: sections recorded, and no cache or reasoning
    // figure the server never sent (the SDK reads both as 0).
    expect(
      await metadataFields(
        page,
        'id = ?',
        [replyId],
        [
          '$.promptSections.history',
          '$.tokens.cacheRead',
          '$.tokens.reasoning',
          '$.reasoningEstimate',
        ],
      ),
    ).toEqual([expect.any(Number), null, null, null])
    const [history] = await metadataFields(page, 'id = ?', [replyId], ['$.promptSections.history'])
    expect(Number(history)).toBeGreaterThan(0)
  })

  test("an under-reported prompt warns naming the provider, and the toast's Set window opens the window editor", async () => {
    const page = app.window
    const branchId = await currentBranchId(page, 'story_hero')

    // The turn's pass is held, so the story is busy when the toast's action is pressed: a leave
    // guard on that push would ask.
    mock.setStructured('periodic-classifier', gatedPassReply('E2E-WINDOW-HELD'))
    mock.holdNextStructured('periodic-classifier')
    const calls = passCalls()
    mock.underReportNextUsage()
    await send('E2E-USAGE-U2 I look back at the river.', 'E2E-USAGE-R2 the ferry is already gone.')

    // The toast dismisses itself after 5 s: read its text and wait only on the banner before
    // pressing its action.
    await expect(truncationToast()).toBeVisible({ timeout: 10_000 })
    const toastText = (await truncationToast().textContent())?.trim() ?? ''
    await expect(memoryBanner.updating(page)).toBeVisible()
    await toast.action(page, toastText, t('common:truncationSetWindow')).click()
    // App Settings opens above the story with the pass still in flight: a leave guard holding the
    // push would keep the URL on the reader.
    await page.waitForURL(/\/settings/)
    const editor = appSettings.windowEditor(page, SEED_MODEL)
    await expect(editor).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    const pass = await heldPass(calls)
    expect(await runOutcome(pass)).toBeNull()
    await expect(memoryBanner.updating(page)).toBeVisible()

    mock.releaseStructured()
    await expect.poll(() => runOutcome(pass), { timeout: 20_000 }).toBe('completed')
    await expect(memoryBanner.updating(page)).toBeHidden()

    const replyId = await pollEntryIdOf(page, branchId, 'E2E-USAGE-R2')
    const reported = await promptTotal(page, replyId)
    // The server's count reached the entry under-reported, under half the usage test's full prompt.
    expect(reported).toBeLessThan(fullPrompt / 2)
    const counts = truncationCopy().exec(toastText)
    expect(copyNumber(counts, 'reported')).toBe(reported)
    expect(copyNumber(counts, 'estimate')).toBeGreaterThan(reported * 2)
    await waitForTurnTerminal(page)
  })

  test('a second under-reported turn on the same model warns no more', async () => {
    const page = app.window
    const branchId = await currentBranchId(page, 'story_hero')
    // Gone already: its action dismissed it. Waited on, so a toast seen below is one this turn raised.
    await expect(truncationToast()).toHaveCount(0, { timeout: 10_000 })

    mock.underReportNextUsage()
    await send('E2E-USAGE-U3 I turn toward the town.', 'E2E-USAGE-R3 smoke rises over the roofs.')
    const replyId = await pollEntryIdOf(page, branchId, 'E2E-USAGE-R3')

    // The ratio fell under 0.5 again, so only the once-per-model rule keeps the toast down.
    expect(await promptTotal(page, replyId)).toBeLessThan(fullPrompt / 2)
    // Counted at once, not awaited: the sink fires at the stream's finish, before the reply
    // commits, and a toast it raised would still be up.
    expect(await truncationToast().count()).toBe(0)
    await waitForTurnTerminal(page)
    expect(await truncationToast().count()).toBe(0)
  })
})
