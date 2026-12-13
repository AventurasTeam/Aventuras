import { expect, test } from '@playwright/test'

import { en } from '../../electron/strings/en'
import { queryApp } from '../harness/db'
import { currentMode, launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir, setStoredUiLanguage } from '../harness/seed'
import { home } from '../locators/home'

type MenuLike = { items: { role?: string; label?: string; submenu?: MenuLike | null }[] } | null

// A removed locale or a hand-edited row leaves a code no build bundles.
const UNBUNDLED = 'zz'

test.describe('a stored UI language no bundle has', () => {
  let app: LaunchedApp
  let userDataDir: string

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    setStoredUiLanguage(seeded.dbPath, UNBUNDLED)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('the renderer boots to the story list in English and leaves the stored code as it was', async () => {
    const hero = await queryApp(app.window, `SELECT title FROM stories WHERE id = 'story_hero'`)
    expect(hero, 'hero story seeded').toHaveLength(1)

    await expect(home.openStory(app.window, String(hero[0]![0]))).toBeVisible({ timeout: 15_000 })

    expect(
      await queryApp(app.window, `SELECT ui_language FROM app_settings WHERE id = 'singleton'`),
    ).toEqual([[UNBUNDLED]])
  })

  test('main boots and builds its packaged menu, labelled in English', async () => {
    test.skip(currentMode() !== 'packaged', "dev keeps Electron's default menu")

    const items = await app.app.evaluate(({ Menu }) => {
      const walk = (menu: MenuLike): { role: string | null; label: string }[] =>
        (menu?.items ?? []).flatMap((item) => [
          { role: item.role ?? null, label: item.label ?? '' },
          ...walk(item.submenu ?? null),
        ])
      return walk(Menu.getApplicationMenu() as MenuLike)
    })
    const labelOf = (role: string) => items.find((item) => item.role === role)?.label

    // Electron's own default menu binds reload, and on Linux labels close and quit as English does:
    // without this, a main that never set its menu would still pass the label checks.
    expect(items.map((item) => item.role?.toLowerCase())).not.toContain('reload')
    // English's labels equal Electron's defaults: which table labelled the menu is app-menu.test.ts's.
    expect(labelOf('close')).toBe(en.menu.close)
    expect(labelOf('quit')).toBe(en.menu.quit)
  })
})
