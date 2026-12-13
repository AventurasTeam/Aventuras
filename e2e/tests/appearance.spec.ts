import { expect, test, type Page } from '@playwright/test'

import { queryApp } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { setWindowWidth } from '../harness/window'
import { home } from '../locators/home'
import { appSettings } from '../locators/settings'

// App Settings · Appearance at the seam only a running app reaches: each pick lands in
// app_settings.appearance and the app root applies it at once. Boot re-applies density and the
// reader font scale only, read after a relaunch. The panel's rules live in its stories, the
// setters in appearance.test.ts (docs/testing.md → Coverage).

// Literal, not the palette constant: the expectation isn't the value the picker renders.
const GREEN = '#16a34a'
// The tablet tier (640–1023 px), where a stored 'default' resolves to regular, not compact.
const TABLET_WIDTH = 820

const APPEARANCE_SQL = `SELECT json_extract(appearance, '$.themeId'),
    json_extract(appearance, '$.density'),
    json_extract(appearance, '$.readerFontScale'),
    json_extract(appearance, '$.showJumpToBottom'),
    json_type(appearance, '$.accentOverride'),
    json_extract(appearance, '$.accentOverride')
  FROM app_settings WHERE id = 'singleton'`

type StoredAppearance = {
  themeId: unknown
  density: unknown
  readerFontScale: unknown
  showJumpToBottom: unknown
  accentType: unknown
  accentOverride: unknown
}

// json_extract reads a JSON boolean back as 0 / 1; json_type of a missing key is null.
async function storedAppearance(page: Page): Promise<StoredAppearance> {
  const [[themeId, density, readerFontScale, showJumpToBottom, accentType, accentOverride]] =
    await queryApp(page, APPEARANCE_SQL)
  return { themeId, density, readerFontScale, showJumpToBottom, accentType, accentOverride }
}

const rootTheme = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.documentElement.getAttribute('data-theme'))

const bodyDensity = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.body.getAttribute('data-density'))

const rootFontScale = (page: Page): Promise<string> =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--reader-font-scale').trim(),
  )

// The provider's own inline write, present only while an override applies.
const inlineAccent = (page: Page): Promise<string> =>
  page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))

const innerWidth = (page: Page): Promise<number> => page.evaluate(() => window.innerWidth)

// Two frames: a resize's re-render and its layout-effect write land before the next read.
const nextFrames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )

// Serial suite on one seeded user-data dir: each test starts where the last left the settings,
// and the relaunch reopens the same dir, so no launch owns it and afterAll removes it once.
test.describe.serial('App Settings · Appearance', () => {
  let app: LaunchedApp
  let userDataDir: string

  test.beforeAll(async () => {
    userDataDir = createSeededUserDataDir().userDataDir
    app = await launchApp({ userDataDir, cleanupUserData: false })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('picking Parchment applies it at the root before any restart', async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    expect(await storedAppearance(page)).toMatchObject({ themeId: 'system', density: 'default' })
    // 'system' resolves to Default Light or Default Dark, never Parchment.
    expect(await rootTheme(page)).not.toBe('parchment')

    await appSettings.openFromHome(page).click()
    await appSettings.appearanceTab(page).click()
    await expect(appSettings.appearanceTab(page)).toHaveAttribute('aria-selected', 'true')
    await appSettings.themeSelect(page).click()
    await appSettings.themeOption(page, 'parchment').click()

    await expect.poll(async () => (await storedAppearance(page)).themeId).toBe('parchment')
    await expect.poll(() => rootTheme(page)).toBe('parchment')
    // Parchment's accent isn't overridable, so the accent row is gone.
    await expect(appSettings.useThemeAccent(page)).toHaveCount(0)
  })

  test('each pick writes its key and the root applies it at once', async () => {
    test.setTimeout(120_000)
    const page = app.window

    // The desktop window resolves the seeded 'default' to compact already: Comfortable first, so
    // compact on <body> afterwards follows the write, not the tier.
    await appSettings.densityOption(page, 'comfortable').click()
    await expect.poll(async () => (await storedAppearance(page)).density).toBe('comfortable')
    await expect.poll(() => bodyDensity(page)).toBe('comfortable')
    await appSettings.densityOption(page, 'compact').click()
    await expect.poll(async () => (await storedAppearance(page)).density).toBe('compact')
    await expect.poll(() => bodyDensity(page)).toBe('compact')

    await appSettings.fontSizeOption(page, 'xl').click()
    await expect.poll(async () => (await storedAppearance(page)).readerFontScale).toBe('xl')
    await expect.poll(() => rootFontScale(page)).toBe('1.4')

    await appSettings.themeSelect(page).click()
    await appSettings.themeOption(page, 'defaultLight').click()
    await expect.poll(() => rootTheme(page)).toBe('default-light')

    expect(await inlineAccent(page)).toBe('')
    await appSettings.accentSwatch(page, 'green').click()
    await expect.poll(async () => (await storedAppearance(page)).accentOverride).toBe(GREEN)
    await expect.poll(() => inlineAccent(page)).toBe(GREEN)

    await appSettings.useThemeAccent(page).click()
    await expect.poll(async () => (await storedAppearance(page)).accentType).toBeNull()
    await expect.poll(() => inlineAccent(page)).toBe('')

    await expect(appSettings.jumpToBottomSwitch(page)).toHaveAttribute('aria-checked', 'true')
    await appSettings.jumpToBottomSwitch(page).click()
    await expect(appSettings.jumpToBottomSwitch(page)).toHaveAttribute('aria-checked', 'false')

    await appSettings.themeSelect(page).click()
    await appSettings.themeOption(page, 'system').click()

    await expect
      .poll(() => storedAppearance(page))
      .toEqual({
        themeId: 'system',
        density: 'compact',
        readerFontScale: 'xl',
        showJumpToBottom: 0,
        accentType: null,
        accentOverride: null,
      })
  })

  test('a relaunch applies the stored density and font scale at boot', async () => {
    // A close and a cold launch on top of this test's own steps.
    test.setTimeout(150_000)
    await app.close()
    app = await launchApp({ userDataDir, cleanupUserData: false })
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    expect(await bodyDensity(page)).toBe('compact')
    expect(await rootFontScale(page)).toBe('1.4')

    // At the tablet tier only the stored value keeps compact.
    await setWindowWidth(app, TABLET_WIDTH)
    await expect.poll(() => innerWidth(page)).toBeLessThan(1024)
    await nextFrames(page)
    expect(await bodyDensity(page)).toBe('compact')

    // Positive control: at this width a stored 'default' shows regular, so the read above saw the
    // tablet tier.
    await appSettings.openFromHome(page).click()
    await appSettings.appearanceTab(page).click()
    await appSettings.densityOption(page, 'default').click()
    await expect.poll(async () => (await storedAppearance(page)).density).toBe('default')
    await expect.poll(() => bodyDensity(page)).toBe('regular')
  })
})
