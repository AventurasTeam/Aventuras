import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  MAIN_FALLBACK_LANGUAGE,
  MAIN_STRING_TABLES,
  mainStringsFor,
  resolveMainLanguage,
  type MainStrings,
} from './main-strings'
import { en } from './strings/en'

// electron-context-menu is an ES module and main is CommonJS, so its Labels type is read as text,
// as bridge-sync.test.ts reads NativeApi.
function declaredContextMenuLabels(): string[] {
  const source = readFileSync('node_modules/electron-context-menu/index.d.ts', 'utf8')
  const start = source.indexOf('export type Labels = {')
  const block = source.slice(start, source.indexOf('\n};', start))
  return [...block.matchAll(/readonly (\w+)\?: string;/g)].map((match) => match[1])
}

// A supplied label replaces the library's default outright, mnemonic `&` included, so English
// must repeat the runtime defaults, which the `.d.ts` doc comments leave out.
function runtimeContextMenuLabels(): Map<string, string> {
  const source = readFileSync('node_modules/electron-context-menu/index.js', 'utf8')
  return new Map(
    [...source.matchAll(/id: '(\w+)',\s*label: '([^']*)'/g)].map((match) => [match[1], match[2]]),
  )
}

function keyPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix]
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix === '' ? key : `${prefix}.${key}`),
  )
}

function leaves(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null) return [value]
  return Object.values(value).flatMap(leaves)
}

function stub<T extends object>(table: T, prefix: string): T {
  return Object.fromEntries(Object.keys(table).map((key) => [key, `${prefix}:${key}`])) as T
}

const STUB_DE: MainStrings = {
  menu: stub(en.menu, 'de'),
  contextMenu: stub(en.contextMenu, 'de'),
  bootFailureTitle: 'de:bootFailureTitle',
}
const TABLES = { en, de: STUB_DE }

describe("main's string tables", () => {
  it('holds one table per locale directory under locales/', () => {
    const locales = readdirSync('locales', { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    expect(Object.keys(MAIN_STRING_TABLES).sort()).toEqual(locales)
  })

  it.each(Object.keys(MAIN_STRING_TABLES))(
    '%s holds every key English does, each a non-empty string',
    (code) => {
      const table = MAIN_STRING_TABLES[code]
      expect(keyPaths(table).sort()).toEqual(keyPaths(en).sort())
      expect(leaves(table).filter((leaf) => typeof leaf !== 'string' || leaf === '')).toEqual([])
    },
  )

  it.each(Object.keys(MAIN_STRING_TABLES))(
    '%s keeps the {app} and {selection} placeholders',
    (code) => {
      const { menu, contextMenu } = MAIN_STRING_TABLES[code]
      for (const label of [menu.quitApp, menu.aboutApp, menu.hideApp]) {
        expect(label).toContain('{app}')
      }
      expect(contextMenu.lookUpSelection).toContain('{selection}')
    },
  )

  it('names only right-click labels electron-context-menu declares', () => {
    const declared = declaredContextMenuLabels()
    expect(declared.length).toBeGreaterThan(0)
    expect(Object.keys(en.contextMenu).filter((key) => !declared.includes(key))).toEqual([])
  })

  it("keeps English's right-click labels equal to electron-context-menu's own defaults", () => {
    const runtime = runtimeContextMenuLabels()
    const keys = Object.keys(en.contextMenu)
    expect(keys.filter((key) => !runtime.has(key))).toEqual([])
    expect(Object.fromEntries(keys.map((key) => [key, runtime.get(key)]))).toEqual(en.contextMenu)
  })

  it('falls back to English', () => {
    expect(MAIN_FALLBACK_LANGUAGE).toBe('en')
    expect(MAIN_STRING_TABLES[MAIN_FALLBACK_LANGUAGE]).toBe(en)
  })
})

describe('resolveMainLanguage', () => {
  it('keeps a stored code that has a table, whatever the OS says', () => {
    expect(resolveMainLanguage('de', ['en-US'], TABLES)).toBe('de')
    expect(resolveMainLanguage('en', ['de-DE'], TABLES)).toBe('en')
  })

  it.each(['zz', '', 'DE', 'de-DE', 'constructor'])(
    'resolves stored %j, which has no table, to English and never to the OS language',
    (stored) => {
      expect(resolveMainLanguage(stored, ['de-DE'], TABLES)).toBe('en')
    },
  )

  it('takes the first OS tag whose language has a table when nothing is stored', () => {
    expect(resolveMainLanguage(null, ['de-DE'], TABLES)).toBe('de')
    expect(resolveMainLanguage(null, ['fr-FR', 'de-AT', 'en-US'], TABLES)).toBe('de')
  })

  it.each(['DE-at', 'de_AT', 'de_DE.UTF-8', 'de.UTF-8', 'de@euro'])(
    'matches the OS tag %j to de',
    (tag) => {
      expect(resolveMainLanguage(null, [tag], TABLES)).toBe('de')
    },
  )

  it('falls back to English when no OS tag has a table', () => {
    expect(resolveMainLanguage(null, ['fr-FR'], TABLES)).toBe('en')
    expect(resolveMainLanguage(null, ['C'], TABLES)).toBe('en')
    expect(resolveMainLanguage(null, [], TABLES)).toBe('en')
  })

  it('resolves against the shipped tables by default', () => {
    expect(resolveMainLanguage(null, ['fr-FR'])).toBe('en')
    expect(resolveMainLanguage('en', [])).toBe('en')
  })
})

describe('mainStringsFor', () => {
  it("returns the language's table", () => {
    expect(mainStringsFor('de', TABLES)).toBe(STUB_DE)
  })

  it("returns English's for a language with none", () => {
    expect(mainStringsFor('zz', TABLES)).toBe(en)
  })

  it('reads the shipped tables by default', () => {
    expect(mainStringsFor('en')).toBe(en)
  })
})
