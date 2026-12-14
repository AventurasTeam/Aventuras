import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { pseudoLocalize, pseudoLocalizeTree, writePseudoLocale } from './pseudo-locale'

const EN_DIR = fileURLToPath(new URL('../locales/en', import.meta.url).href)
const PLACEHOLDER = /\{\{[^{}]*\}\}/g

function leaves(tree: unknown, path = ''): [string, unknown][] {
  if (tree !== null && typeof tree === 'object') {
    return Object.entries(tree).flatMap(([key, value]) =>
      leaves(value, path === '' ? key : `${path}.${key}`),
    )
  }
  return [[path, tree]]
}

describe('pseudoLocalize', () => {
  it('brackets the value and accents its letters', () => {
    expect(pseudoLocalize('Send')).toBe('[Šéñð]')
    expect(pseudoLocalize('Close')).toBe('[Çļóšé]')
  })

  it('passes interpolation placeholders through, formatted ones included', () => {
    expect(pseudoLocalize('Open {{name}}')).toBe('[Óþéñ {{name}}]')
    expect(pseudoLocalize('{{count, number}} tokens')).toBe('[{{count, number}} ţóķéñš]')
  })

  it('passes a nested $t() reference through', () => {
    expect(pseudoLocalize('See $t(common:close)')).toBe('[Šéé $t(common:close)]')
  })

  it('still marks a value that is only a placeholder', () => {
    expect(pseudoLocalize('{{name}}')).toBe('[{{name}}]')
  })
})

describe('pseudoLocalizeTree', () => {
  it('marks every leaf and keeps keys, plural suffixes and nesting', () => {
    expect(
      pseudoLocalizeTree({
        title: 'Send',
        list: {
          needReview_one: '{{count}} needs review',
          needReview_other: '{{count}} need review',
        },
      }),
    ).toEqual({
      title: '[Šéñð]',
      list: {
        needReview_one: '[{{count}} ñééðš ŕévíéŵ]',
        needReview_other: '[{{count}} ñééð ŕévíéŵ]',
      },
    })
  })

  it('marks every leaf of the shipped English locale and keeps its placeholders', () => {
    const files = readdirSync(EN_DIR).filter((file) => file.endsWith('.json'))
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const source = JSON.parse(readFileSync(join(EN_DIR, file), 'utf8')) as unknown
      const sourceLeaves = leaves(source)
      const markedLeaves = leaves(pseudoLocalizeTree(source))
      expect(markedLeaves.map(([path]) => path)).toEqual(sourceLeaves.map(([path]) => path))
      markedLeaves.forEach(([path, value], index) => {
        const original = sourceLeaves[index][1] as string
        expect(value, `${file}:${path}`).toMatch(/^\[[\s\S]*\]$/)
        expect((value as string).match(PLACEHOLDER) ?? [], `${file}:${path}`).toEqual(
          original.match(PLACEHOLDER) ?? [],
        )
      })
    }
  })
})

describe('writePseudoLocale', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pseudo-locale-'))
    mkdirSync(join(root, 'en'))
    writeFileSync(
      join(root, 'en', 'common.json'),
      JSON.stringify({ languageName: 'English', close: 'Close' }),
    )
    writeFileSync(join(root, 'en', 'reader.json'), JSON.stringify({ send: 'Send' }))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  const readTarget = (file: string): unknown =>
    JSON.parse(readFileSync(join(root, 'xx', file), 'utf8'))

  it('writes every source namespace, marked, with the language name set as given', () => {
    writePseudoLocale(root, 'xx', 'Pseudo')
    expect(readdirSync(join(root, 'xx')).sort()).toEqual(['common.json', 'reader.json'])
    expect(readTarget('common.json')).toEqual({ languageName: 'Pseudo', close: '[Çļóšé]' })
    expect(readTarget('reader.json')).toEqual({ send: '[Šéñð]' })
  })

  it('replaces the target directory, so a namespace the source dropped goes', () => {
    mkdirSync(join(root, 'xx'))
    writeFileSync(join(root, 'xx', 'stale.json'), '{}')
    writePseudoLocale(root, 'xx', 'Pseudo')
    expect(readdirSync(join(root, 'xx')).sort()).toEqual(['common.json', 'reader.json'])
  })

  it('refuses the source language and anything but a two-letter code, writing nothing', () => {
    expect(() => writePseudoLocale(root, 'en', 'Pseudo')).toThrow(/two lowercase letters/)
    expect(() => writePseudoLocale(root, 'pt-BR', 'Pseudo')).toThrow(/two lowercase letters/)
    expect(readFileSync(join(root, 'en', 'reader.json'), 'utf8')).toBe(
      JSON.stringify({ send: 'Send' }),
    )
    expect(readdirSync(root)).toEqual(['en'])
  })
})
