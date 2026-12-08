import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findCrlf } from './check_migrations.js'

const roots = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('findCrlf', () => {
  it('finds CRLF line endings', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'check-migrations-'))
    roots.push(root)
    const lf = path.join(root, 'lf.sql')
    const crlf = path.join(root, 'crlf.sql')
    writeFileSync(lf, 'SELECT 1;\n')
    writeFileSync(crlf, 'SELECT 1;\r\n')
    expect(findCrlf([lf, crlf])).toEqual([crlf])
  })
})
