import { expect, test, type Locator, type Page } from '@playwright/test'

import { goToChapterTimeline, goToPlot, goToWorld, openStory } from '../flows/navigation'
import { chapterByTitle, currentBranchId, queryApp } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { mouseButton, mouseButtonTwice } from '../harness/mouse'
import { suppressNativeUnloadDialogRace } from '../harness/reload'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { storedProvider } from '../harness/stored-settings'
import { setWindowWidth } from '../harness/window'
import { branchNavigator } from '../locators/branch-navigator'
import { chapterTimeline } from '../locators/chapter-timeline'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { plot } from '../locators/plot'
import { reader } from '../locators/reader'
import { saveSession } from '../locators/save-session'
import { appSettings } from '../locators/settings'
import { storySettings } from '../locators/story-settings'
import { world } from '../locators/world'

// Electron pops history on the mouse's Back button, and expo-router answers a pop with a reset at
// the root that no beforeRemove sees: the app takes the press itself, and these cases hold it to
// what the header's ← does.
const HERO_STORY = 'story_hero'
const LEFT_DIRTY = 'E2E-MOUSE-BACK a title left unsaved'
// By title, never by position: a seed change moves chapter ends.
const CHAPTER = 'Nine Days of Rain'
const SEEDED_PROVIDER = 'prov_local'
const UNSAVED_KEY = 'sk-e2e-mouse-back-unsaved'
// The phone tier (< 640 px), where a master-detail screen shows its list or one detail, never both.
const PHONE_WIDTH = 400

type DetailCase = {
  screen: string
  url: RegExp
  /** From the reader at full width, to the screen with a detail open and nothing unsaved. */
  openDetail: (page: Page) => Promise<void>
  detail: (page: Page) => Locator
  /** One row or tab of the screen's list. */
  listItem: (page: Page) => Locator
}

const DETAIL_CASES: readonly DetailCase[] = [
  {
    screen: 'Story Settings',
    url: /\/story-settings\//,
    openDetail: async (page) => {
      await storySettings.openFromReader(page).click()
      await storySettings.memoryTab(page).click()
    },
    detail: (page) => storySettings.memoryKnobsPanel(page),
    listItem: (page) => storySettings.aboutTab(page),
  },
  {
    screen: 'World',
    url: /\/world\//,
    openDetail: async (page) => {
      await goToWorld(page)
      await world.categoryTrigger(page).click()
      await world.categoryOption(page, 'character').click()
      await world.row(page, 'Kael').click()
    },
    detail: (page) => world.detailName(page),
    listItem: (page) => world.row(page, 'Kael'),
  },
  {
    screen: 'Plot',
    url: /\/plot\//,
    openDetail: async (page) => {
      await goToPlot(page)
      await plot.row(page, 'What the amulet wants').click()
    },
    detail: (page) => plot.description(page),
    listItem: (page) => plot.row(page, 'What the amulet wants'),
  },
]

async function storyTitle(page: Page): Promise<string> {
  const [[title]] = await queryApp(page, `SELECT title FROM stories WHERE id = ?`, [HERO_STORY])
  return title as string
}

async function chapterTitle(page: Page, branchId: string, chapterId: string): Promise<string> {
  const [[title]] = await queryApp(
    page,
    `SELECT title FROM chapters WHERE branch_id = ? AND id = ?`,
    [branchId, chapterId],
  )
  return title as string
}

/** Opens a surface, presses Back over it, then closes it with Esc: still up, on the same screen. */
async function expectBackHeldBy(
  page: Page,
  surface: Locator,
  open: () => Promise<void>,
): Promise<void> {
  const url = page.url()
  await open()
  await expect(surface).toBeVisible()
  await mouseButton(page, 'back')
  await expect(surface).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(surface).toHaveCount(0)
  expect(page.url()).toBe(url)
}

/** Narrows the window to the phone tier for `body`; a detail open at full width stays open. */
async function atPhoneWidth(app: LaunchedApp, body: () => Promise<void>): Promise<void> {
  const page = app.window
  const fullWidth = await setWindowWidth(app, PHONE_WIDTH)
  try {
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(640)
    await body()
  } finally {
    await setWindowWidth(app, fullWidth)
  }
}

test.describe.serial("the mouse's Back and Forward", () => {
  let app: LaunchedApp
  let userDataDir: string

  test.beforeAll(async () => {
    ;({ userDataDir } = createSeededUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
    suppressNativeUnloadDialogRace(app)
    await expect(home.newStory(app.window)).toBeVisible({ timeout: 20_000 })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('Back asks before it leaves a dirty Story Settings draft, and waits on its dialog', async () => {
    const page = app.window
    const stored = await storyTitle(page)
    await home.openStory(page, stored).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    await storySettings.openFromReader(page).click()
    await expect(storySettings.aboutPanel(page)).toBeVisible({ timeout: 20_000 })
    await storySettings.aboutTitle(page).fill(LEFT_DIRTY)

    await mouseButton(page, 'back')
    await expect(storySettings.unsavedDialog(page)).toBeVisible()
    // A Back under the open dialog neither leaves nor answers it.
    await mouseButton(page, 'back')
    await expect(storySettings.unsavedDialog(page)).toBeVisible()
    await storySettings.unsavedCancel(page).click()
    await expect(storySettings.unsavedDialog(page)).toBeHidden()
    await expect(storySettings.aboutTitle(page)).toHaveValue(LEFT_DIRTY)

    await mouseButton(page, 'back')
    await storySettings.unsavedDiscard(page).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 10_000 })
    expect(await storyTitle(page)).toBe(stored)
  })

  test('Forward goes nowhere, and Back from the reader returns to the library', async () => {
    const page = app.window
    const url = page.url()
    await mouseButton(page, 'forward')
    await expect(reader.composer(page)).toBeVisible()
    expect(page.url()).toBe(url)

    await mouseButton(page, 'back')
    await expect(home.newStory(page)).toBeVisible({ timeout: 10_000 })
  })

  // From here each case starts and ends on the library, so `-g` can run one alone.

  test('Back does nothing while a popover, the Actions menu or a dialog is open', async () => {
    const page = app.window
    await openStory(page, await storyTitle(page))
    // `mouseButton` presses at the window's corner, outside every one of these.
    await expectBackHeldBy(page, branchNavigator.navigator(page), () =>
      branchNavigator.anyChip(page).click(),
    )
    await expectBackHeldBy(page, chrome.actionsSearch(page), () =>
      chrome.actionsTrigger(page).click(),
    )

    await goToPlot(page)
    await expectBackHeldBy(page, plot.importDialog(page, 'thread'), async () => {
      await plot.addTrigger(page, 'thread').click()
      await plot.addMenuFromJson(page).click()
    })

    await mouseButton(page, 'back')
    await expect(page).toHaveURL(/\/reader-composer\//)
    await expect(reader.composer(page)).toBeVisible()
    await mouseButton(page, 'back')
    await expect(home.newStory(page)).toBeVisible()
  })

  test("at phone width, Back steps App Settings' open tab back to the list, then leaves", async () => {
    const page = app.window
    await appSettings.openFromHome(page).click()
    await appSettings.memoryTab(page).click()
    await expect(appSettings.memoryTab(page)).toHaveAttribute('aria-selected', 'true')

    await atPhoneWidth(app, async () => {
      await expect(appSettings.providersTab(page)).toBeHidden()
      await mouseButton(page, 'back')
      await expect(appSettings.providersTab(page)).toBeVisible()
      await expect(page).toHaveURL(/\/settings/)

      await mouseButton(page, 'back')
      await expect(home.newStory(page)).toBeVisible()
    })
  })

  for (const { screen, url, openDetail, detail, listItem } of DETAIL_CASES) {
    test(`at phone width, Back steps ${screen}'s open detail back to the list, then leaves`, async () => {
      const page = app.window
      await openStory(page, await storyTitle(page))
      await openDetail(page)
      await expect(detail(page)).toBeVisible()

      await atPhoneWidth(app, async () => {
        await expect(listItem(page)).toBeHidden()
        await mouseButton(page, 'back')
        await expect(listItem(page)).toBeVisible()
        await expect(detail(page)).toBeHidden()
        await expect(page).toHaveURL(url)

        await mouseButton(page, 'back')
        await expect(reader.composer(page)).toBeVisible()
        await expect(page).toHaveURL(/\/reader-composer\//)
      })

      await mouseButton(page, 'back')
      await expect(home.newStory(page)).toBeVisible()
    })
  }

  // The step asks through the card's guard, and the pop it releases crosses usePreventRemove.
  test('Back asks once over a dirty chapter card, and one Discard stops at the reader', async () => {
    const page = app.window
    await openStory(page, await storyTitle(page))
    const branchId = await currentBranchId(page, HERO_STORY)
    const chapter = await chapterByTitle(page, branchId, CHAPTER)
    await goToChapterTimeline(page)
    await chapterTimeline.cardHead(page, chapter.id).click()
    await chapterTimeline.field(page, chapter.id, 'title').fill(LEFT_DIRTY)
    await expect(saveSession.saveBarSave(page)).toBeVisible()

    await mouseButton(page, 'back')
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedDiscard(page).click()
    await expect(saveSession.unsavedDialog(page)).toHaveCount(0)
    await expect(reader.composer(page)).toBeVisible()
    expect(await chapterTitle(page, branchId, chapter.id)).toBe(CHAPTER)
    // Two pops would share the one dialog, and the second would go past the reader.
    await expect(home.newStory(page)).toBeHidden()
    await expect(reader.composer(page)).toBeVisible()
    await expect(page).toHaveURL(/\/reader-composer\//)

    await mouseButton(page, 'back')
    await expect(home.newStory(page)).toBeVisible()
  })

  // Both presses land before the dialog is up, so each queues a leave and the one answer runs both.
  test('two Backs at once over a dirty World row, and one Discard, stop at the reader', async () => {
    const page = app.window
    await openStory(page, await storyTitle(page))
    await goToWorld(page)
    await world.categoryTrigger(page).click()
    await world.categoryOption(page, 'character').click()
    await world.row(page, 'Kael').click()
    await world.tab(page, 'identity').click()
    await world.description(page).fill(LEFT_DIRTY)
    await expect(saveSession.saveBarSave(page)).toBeVisible()

    await mouseButtonTwice(page, 'back')
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedDiscard(page).click()
    await expect(saveSession.unsavedDialog(page)).toHaveCount(0)
    await expect(home.newStory(page)).toBeHidden()
    await expect(reader.composer(page)).toBeVisible()
    await expect(page).toHaveURL(/\/reader-composer\//)

    await mouseButton(page, 'back')
    await expect(home.newStory(page)).toBeVisible()
  })

  // The tag commits as the press takes the focus off its field, before the release asks the guard.
  test('Back asks over a tag typed but not entered', async () => {
    const page = app.window
    await openStory(page, await storyTitle(page))
    await goToWorld(page)
    await world.categoryTrigger(page).click()
    await world.categoryOption(page, 'character').click()
    await world.row(page, 'Kael').click()
    await world.tab(page, 'settings').click()
    await world.tagsInput(page).fill(LEFT_DIRTY)
    await expect(world.tagsInput(page)).toBeFocused()
    // Nothing is committed yet, so it is the press alone that makes the row dirty.
    await expect(saveSession.saveBarSave(page)).toHaveCount(0)

    await mouseButton(page, 'back')
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedDiscard(page).click()
    await expect(reader.composer(page)).toBeVisible()
    await expect(page).toHaveURL(/\/reader-composer\//)

    await mouseButton(page, 'back')
    await expect(home.newStory(page)).toBeVisible()
  })

  test('Back asks once over a dirty App Settings, and one Discard lands on the library', async () => {
    const page = app.window
    const stored = await storedProvider(page, SEEDED_PROVIDER)
    await appSettings.openFromHome(page).click()
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    await appSettings.providerCardHeader(card, stored.displayName, stored.type).click()
    // The seed's key is empty, which shows `Add key`.
    await appSettings.keyAdd(card).click()
    await appSettings.keyInput(card).fill(UNSAVED_KEY)
    await expect(saveSession.saveBarSave(page)).toBeVisible()

    await mouseButton(page, 'back')
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedDiscard(page).click()
    await expect(saveSession.unsavedDialog(page)).toHaveCount(0)
    await expect(home.newStory(page)).toBeVisible()
    expect(await storedProvider(page, SEEDED_PROVIDER)).toEqual(stored)
  })
})
