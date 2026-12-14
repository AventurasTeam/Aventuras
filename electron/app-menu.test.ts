import { describe, expect, it } from 'vitest'

import { appMenuTemplate, contextMenuOptions } from './app-menu'
import type { MainContextMenuStrings, MainMenuStrings } from './main-strings'
import { en } from './strings/en'

type Item = { role?: string; label?: string; type?: string; submenu?: unknown }

const APP_NAME = 'TestApp'

// Each value differs from Electron's own role labels, so a label Electron fills in can't pass. A
// key English templates with {app} keeps the placeholder, so the name's substitution shows.
const STUB = Object.fromEntries(
  Object.entries(en.menu).map(([key, value]) => [
    key,
    value.includes('{app}') ? `L:${key} {app}` : `L:${key}`,
  ]),
) as MainMenuStrings

const CONTEXT_STUB = Object.fromEntries(
  Object.keys(en.contextMenu).map((key) => [key, `C:${key}`]),
) as MainContextMenuStrings

const PLATFORMS = ['linux', 'win32', 'darwin'] as const
type Platform = (typeof PLATFORMS)[number]

// Quit and Close take a different string per platform, as Electron's own defaults do.
const QUIT_KEY = { linux: 'quit', win32: 'exit', darwin: 'quitApp' } as const
const CLOSE_KEY = { linux: 'close', win32: 'close', darwin: 'closeWindow' } as const

// A role missing here reads its expected label as undefined, so the per-role check fails on it.
const ROLE_KEY: Record<string, keyof MainMenuStrings> = {
  fileMenu: 'file',
  editMenu: 'edit',
  windowMenu: 'window',
  undo: 'undo',
  redo: 'redo',
  cut: 'cut',
  copy: 'copy',
  paste: 'paste',
  pasteAndMatchStyle: 'pasteAndMatchStyle',
  delete: 'delete',
  selectAll: 'selectAll',
  showSubstitutions: 'showSubstitutions',
  toggleSmartQuotes: 'smartQuotes',
  toggleSmartDashes: 'smartDashes',
  toggleTextReplacement: 'textReplacement',
  startSpeaking: 'startSpeaking',
  stopSpeaking: 'stopSpeaking',
  resetZoom: 'resetZoom',
  zoomIn: 'zoomIn',
  zoomOut: 'zoomOut',
  togglefullscreen: 'toggleFullscreen',
  about: 'aboutApp',
  services: 'services',
  hide: 'hideApp',
  hideOthers: 'hideOthers',
  unhide: 'unhide',
  minimize: 'minimize',
  zoom: 'zoom',
  front: 'front',
}

function stubLabel(key: keyof MainMenuStrings | undefined): string | undefined {
  return key === undefined ? undefined : STUB[key].replaceAll('{app}', APP_NAME)
}

function roleKey(platform: Platform, role: string): keyof MainMenuStrings | undefined {
  if (role === 'quit') return QUIT_KEY[platform]
  if (role === 'close') return CLOSE_KEY[platform]
  return ROLE_KEY[role]
}

function menu(platform: NodeJS.Platform): Item[] {
  return appMenuTemplate(platform, STUB, APP_NAME)
}

function flatten(items: readonly Item[]): Item[] {
  return items.flatMap((item) => [
    item,
    ...(Array.isArray(item.submenu) ? flatten(item.submenu as Item[]) : []),
  ])
}

function roles(items: readonly Item[]): string[] {
  return flatten(items).flatMap((item) => (item.role != null ? [item.role] : []))
}

function labelOf(platform: NodeJS.Platform, role: string): string | undefined {
  return flatten(menu(platform)).find((item) => item.role === role)?.label
}

// macOS titles the app menu with the app's name, whatever its label says.
function labelledItems(platform: NodeJS.Platform): Item[] {
  return flatten(menu(platform)).filter(
    (item) => item.type !== 'separator' && item.role !== 'appMenu',
  )
}

type Shape = string | { [title: string]: Shape[] }

// A separator, a `role:label` leaf, or a titled submenu holding its own shapes.
function shape(items: readonly Item[]): Shape[] {
  return items.map((item) => {
    if (item.type === 'separator') return 'separator'
    if (Array.isArray(item.submenu)) return { [item.label ?? '']: shape(item.submenu as Item[]) }
    return `${item.role}:${item.label}`
  })
}

describe('appMenuTemplate', () => {
  it.each(PLATFORMS)('binds no reload or devtools on %s, and keeps zoom', (platform) => {
    const all = roles(menu(platform))
    for (const banned of ['reload', 'forceReload', 'toggleDevTools', 'viewMenu']) {
      expect(all).not.toContain(banned)
    }
    expect(all).toEqual(expect.arrayContaining(['zoomIn', 'zoomOut', 'resetZoom']))
  })

  it('keeps the app, File, Edit and Window menus on macOS, where ⌘Q, ⌘W, ⌘M and ⌘C / ⌘V live', () => {
    expect(roles(menu('darwin'))).toEqual(
      expect.arrayContaining(['appMenu', 'fileMenu', 'editMenu', 'windowMenu']),
    )
  })

  // Menu accelerators are the only binding: a key combo without its menu item does nothing.
  it('binds Close and Quit on Linux and Windows, which carry Ctrl+W and Ctrl+Q', () => {
    for (const platform of ['linux', 'win32'] as const) {
      expect(roles(menu(platform))).toEqual(expect.arrayContaining(['close', 'quit']))
    }
  })

  it('keeps the items of the macOS app, File, Edit and Window menus', () => {
    expect(roles(menu('darwin'))).toEqual(
      expect.arrayContaining([
        'about',
        'services',
        'hide',
        'hideOthers',
        'unhide',
        'quit',
        'close',
        'undo',
        'redo',
        'cut',
        'copy',
        'paste',
        'pasteAndMatchStyle',
        'delete',
        'selectAll',
        'showSubstitutions',
        'toggleSmartQuotes',
        'toggleSmartDashes',
        'toggleTextReplacement',
        'startSpeaking',
        'stopSpeaking',
        'minimize',
        'zoom',
        'front',
      ]),
    )
  })

  it('gives each macOS role menu items of its own, which Electron would fill unlabelled', () => {
    expect(
      menu('darwin').filter((item) => !Array.isArray(item.submenu) || item.submenu.length === 0),
    ).toEqual([])
  })

  // Electron's own darwin Edit menu ends with these two submenus, which a template of its own
  // would otherwise lose.
  it('keeps the Substitutions and Speech submenus of the macOS Edit menu, labelled', () => {
    const edit = menu('darwin').find((item) => item.role === 'editMenu')
    expect(Array.isArray(edit?.submenu) ? shape(edit.submenu as Item[]).slice(-3) : []).toEqual([
      'separator',
      {
        [STUB.substitutions]: [
          'showSubstitutions:' + STUB.showSubstitutions,
          'separator',
          'toggleSmartQuotes:' + STUB.smartQuotes,
          'toggleSmartDashes:' + STUB.smartDashes,
          'toggleTextReplacement:' + STUB.textReplacement,
        ],
      },
      {
        [STUB.speech]: ['startSpeaking:' + STUB.startSpeaking, 'stopSpeaking:' + STUB.stopSpeaking],
      },
    ])
  })

  it.each(PLATFORMS)('labels every item from the passed table on %s', (platform) => {
    const values = new Set(Object.keys(STUB).map((key) => stubLabel(key as keyof MainMenuStrings)))
    const items = labelledItems(platform)
    expect(items.length).toBeGreaterThan(0)
    expect(items.filter((item) => item.label === undefined || !values.has(item.label))).toEqual([])
  })

  it.each(PLATFORMS)("labels each role's item with that role's own string on %s", (platform) => {
    expect(
      labelledItems(platform).filter(
        (item) => item.role != null && item.label !== stubLabel(roleKey(platform, item.role)),
      ),
    ).toEqual([])
  })

  it.each([
    ['linux', 'L:quit'],
    ['win32', 'L:exit'],
    ['darwin', 'L:quitApp TestApp'],
  ] as const)('labels the %s quit item %s', (platform, label) => {
    expect(labelOf(platform, 'quit')).toBe(label)
  })

  it.each([
    ['linux', 'L:close'],
    ['win32', 'L:close'],
    ['darwin', 'L:closeWindow'],
  ] as const)('labels the %s close item %s', (platform, label) => {
    expect(labelOf(platform, 'close')).toBe(label)
  })

  it("puts the app's name into the macOS About and Hide items", () => {
    expect(labelOf('darwin', 'about')).toBe('L:aboutApp TestApp')
    expect(labelOf('darwin', 'hide')).toBe('L:hideApp TestApp')
  })

  it('puts the app name in for every {app} a label holds', () => {
    const strings: MainMenuStrings = { ...STUB, aboutApp: '{app} L:aboutApp {app}' }
    const items = flatten(appMenuTemplate('darwin', strings, APP_NAME))
    expect(items.find((item) => item.role === 'about')?.label).toBe('TestApp L:aboutApp TestApp')
  })

  it('puts an app name holding $ patterns in literally', () => {
    const items = flatten(appMenuTemplate('darwin', STUB, 'A$&B$1'))
    expect(items.find((item) => item.role === 'about')?.label).toBe('L:aboutApp A$&B$1')
  })

  it.each(['linux', 'win32'] as const)('titles File and View from the table on %s', (platform) => {
    expect(menu(platform).map((item) => item.label)).toEqual([STUB.file, STUB.view])
  })

  it('titles the macOS menus from the table, leaving the app menu to the app name', () => {
    expect(menu('darwin').map((item) => item.label)).toEqual([
      undefined,
      STUB.file,
      STUB.edit,
      STUB.view,
      STUB.window,
    ])
  })
})

describe('contextMenuOptions', () => {
  it.each([true, false])(
    'labels the right-click menu from the passed table, Inspect Element shown: %s',
    (isDev) => {
      const options = contextMenuOptions(CONTEXT_STUB, isDev)
      expect(options.labels).toBe(CONTEXT_STUB)
      expect(options).toEqual({
        showSearchWithGoogle: false,
        showInspectElement: isDev,
        labels: CONTEXT_STUB,
      })
    },
  )
})
