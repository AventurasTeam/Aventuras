import { expect, test, type Page } from '@playwright/test'

import { openStory } from '../flows/navigation'
import { branchName, queryApp } from '../harness/db'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, enableDiagnostics, removeUserDataDir } from '../harness/seed'
import { chrome } from '../locators/chrome'
import { diagnostics } from '../locators/diagnostics'
import { home } from '../locators/home'
import { reader } from '../locators/reader'

// diagnostics.md → Tab 5. The two seams no story reaches: names read from each row's own branch in
// the app's database, and the entry link over the app's own navigation stack.
const HERO_TITLE = 'The Veilstone Courier'
const HERO_BRANCH = 'br_hero_main'
const HERO_FORK_BRANCH = 'br_hero_fork'
// The fork copies main's title, so a fork row worded from main would otherwise read right.
const FORK_CHAPTER_TITLE = 'Nine Dry Nights'

/** A close's chapter stamp that both branches hold, on an entry other than the close's end. */
type ChapterStamp = {
  /** The stamped entry's number, which names the row. */
  position: number
  chapterId: string
  chapterNumber: number
  chapterTitle: string
  /** The close's end entry, which the row links to. */
  anchorId: string
  anchorPosition: number
}

async function chapterStamp(page: Page): Promise<ChapterStamp> {
  // From entry 10 on, a label is the start of no other entry's, so it finds its own rows alone.
  const rows = await queryApp(
    page,
    `SELECT e.position, c.id, c.sequence_number, c.title, a.id, a.position
       FROM deltas m
       JOIN deltas f ON f.branch_id = ? AND f.id = m.id AND f.undo_payload = m.undo_payload
       JOIN story_entries e ON e.branch_id = m.branch_id AND e.id = m.target_id
       JOIN story_entries a ON a.branch_id = m.branch_id AND a.id = m.entry_id
       JOIN chapters c ON c.branch_id = m.branch_id AND c.id = e.chapter_id
       JOIN chapters fc ON fc.branch_id = f.branch_id AND fc.id = c.id
      WHERE m.branch_id = ? AND m.target_table = 'story_entries' AND m.op = 'update'
        AND json_type(m.undo_payload, '$.chapterId') = 'null'
        AND m.entry_id <> m.target_id AND e.position >= 10
      ORDER BY e.position LIMIT 1`,
    [HERO_FORK_BRANCH, HERO_BRANCH],
  )
  expect(rows, 'a chapter stamp on both hero branches').toHaveLength(1)
  const [position, chapterId, chapterNumber, chapterTitle, anchorId, anchorPosition] = rows[0]
  return {
    position: Number(position),
    chapterId: chapterId as string,
    chapterNumber: Number(chapterNumber),
    chapterTitle: chapterTitle as string,
    anchorId: anchorId as string,
    anchorPosition: Number(anchorPosition),
  }
}

async function tailEntryId(page: Page, branchId: string): Promise<string> {
  const [[id]] = await queryApp(
    page,
    `SELECT id FROM story_entries WHERE branch_id = ? AND kind <> 'system'
      ORDER BY position DESC LIMIT 1`,
    [branchId],
  )
  return id as string
}

const entryLabel = (position: number): string => t('entryRef', { n: position })

/** A stamp's one clause: its entry had no chapter, and now has this one. */
function stampProse(chapterNumber: number, title: string): string {
  const chapter = t('chapters:label', { number: chapterNumber })
  return t('history:prose.clause', {
    field: t('history:field.chapter'),
    change: t('history:prose.changed', {
      old: t('history:prose.none'),
      new: t('history:chapterTitled', { chapter, title }),
    }),
  })
}

// Reader → the hub's Delta log. The slot outlives a closed hub, so each test sets what it needs.
async function openDeltaLog(page: Page, scope: 'branch' | 'all', search: string): Promise<void> {
  await chrome.actionsTrigger(page).click()
  await chrome.diagnosticsHubRow(page).click()
  await page.waitForURL(/\/diagnostics/)
  await diagnostics.tab(page, 'deltas').click()
  await expect(diagnostics.tab(page, 'deltas')).toHaveAttribute('aria-selected', 'true')
  await diagnostics.deltaScope(page, scope).click()
  await expect(diagnostics.deltaScope(page, scope)).toBeChecked()
  await diagnostics.deltaSearch(page).fill(search)
}

test.describe("the Diagnostics Hub's Delta log", () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // The suite runs a production build, where the menu lists no hub entry with the gate off.
    enableDiagnostics(seeded.dbPath)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('a pre-fork delta shows once per branch, each copy worded on its own branch', async () => {
    test.setTimeout(120_000)
    const page = app.window
    const stamp = await chapterStamp(page)
    await queryApp(page, `UPDATE chapters SET title = ? WHERE branch_id = ? AND id = ?`, [
      FORK_CHAPTER_TITLE,
      HERO_FORK_BRANCH,
      stamp.chapterId,
    ])
    const copies = [
      { branch: await branchName(page, HERO_BRANCH), title: stamp.chapterTitle },
      { branch: await branchName(page, HERO_FORK_BRANCH), title: FORK_CHAPTER_TITLE },
    ]

    await openStory(page, HERO_TITLE)
    await openDeltaLog(page, 'all', entryLabel(stamp.position))

    // The entry's create matches the label too; only a stamp's target line carries this path.
    const stamps = diagnostics.deltaRow(page, 'chapterId')
    await expect(stamps).toHaveCount(2)
    const targetLine = t('history:link.target', {
      label: t('history:table.story_entries'),
      name: entryLabel(stamp.position),
    })
    const deletedMark = t('history:prose.deletedName', { name: '' }).trim()
    for (const { branch, title } of copies) {
      const row = stamps.filter({ hasText: branch })
      await expect(row, branch).toHaveCount(1)
      await expect(row).toContainText(targetLine)
      await expect(row).toContainText(stampProse(stamp.chapterNumber, title))
      await expect(row).not.toContainText(t('history:unknownChapter'))
      await expect(row).not.toContainText(deletedMark)
    }

    // Known screen for the next test, which a retry starts on a fresh launch.
    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
  })

  // principles.md → Stack-aware Return. A reader pushed over the hub would show the same entry, so
  // only Back reaching the library proves the press went back to the one beneath.
  test("a row's entry link returns to the reader beneath, and Back from there is the library", async () => {
    test.setTimeout(120_000)
    const page = app.window
    const stamp = await chapterStamp(page)
    await openStory(page, HERO_TITLE)
    await expect(page).toHaveURL(new RegExp(`/reader-composer/${HERO_BRANCH}`))
    // openStory waits only for the composer, which can paint before any row.
    await expect(reader.row(page, await tailEntryId(page, HERO_BRANCH))).toBeVisible()
    await expect(reader.row(page, stamp.anchorId)).not.toBeInViewport()

    await openDeltaLog(page, 'branch', entryLabel(stamp.position))
    const row = diagnostics.deltaRow(page, 'chapterId')
    await expect(row).toHaveCount(1)
    const link = diagnostics.deltaEntryLink(row)
    await expect(link).toHaveText(
      t('diagnostics:deltas.entryLink', { entry: entryLabel(stamp.anchorPosition) }),
    )
    await link.click()

    await page.waitForURL(new RegExp(`/reader-composer/${HERO_BRANCH}`))
    // A covered screen keeps its rows mounted, so only the reader on screen counts.
    const landed = reader.row(page, stamp.anchorId).filter({ visible: true })
    await expect(landed).toBeInViewport({ timeout: 20_000 })
    await expect(diagnostics.tab(page, 'deltas')).toHaveCount(0)
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
    await expect(page).not.toHaveURL(/\/diagnostics/)
  })
})
