import { renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findCrlf, guardMigrations } from './check-migrations.ts'
import { REPO_ROOT } from './shared/cli.ts'
import type { BaseOptions } from './shared/git.ts'
import { listMigrations, MIGRATIONS_DIR as DIR } from './shared/migrations.ts'
import { commit, git, runScript, tempDir, tempRepo, write } from './shared/test-repo.ts'

const first = `${DIR}/001_a.sql`
const second = `${DIR}/002_b.sql`

type Change = (root: string) => void

/** 001 released as v0.0.1, 002 only on master, and a branch checked out at master. */
function repo() {
  const root = tempRepo('check-migrations-')
  write(root, first, 'CREATE TABLE a (id);\n')
  write(root, `${DIR}/.editorconfig`, 'root = true\n')
  commit(root)
  git(root, 'tag', 'v0.0.1')
  write(root, second, 'CREATE TABLE b (id);\n')
  commit(root)
  git(root, 'checkout', '-qb', 'branch')
  return root
}

/** The guard's findings after `change` is committed on the branch. */
function guard(root: string, change: Change, options: BaseOptions = {}) {
  change(root)
  commit(root)
  const { errors, warnings } = guardMigrations(root, { base: 'master', ...options })
  return {
    errors: errors.map((p) => p.file ?? p.message),
    warnings: warnings.map((p) => p.file ?? p.message),
  }
}

const editFirst: Change = (root) => write(root, first, 'CREATE TABLE a (id, x);\n')
const editSecond: Change = (root) => write(root, second, 'CREATE TABLE b (id, x);\n')

describe('guardMigrations', () => {
  it('fails an edit to a released migration', () => {
    expect(guard(repo(), editFirst)).toEqual({ errors: [first], warnings: [] })
  })

  it.each<[string, Change]>([
    ['deleting', (root) => rmSync(path.join(root, first))],
    ['renaming', (root) => renameSync(path.join(root, first), path.join(root, `${DIR}/001_c.sql`))],
  ])('fails %s a released migration', (_, change) => {
    expect(guard(repo(), change)).toEqual({ errors: [first], warnings: [] })
  })

  it('warns on an edit, or a renumbering, of a migration only in master', () => {
    expect(guard(repo(), editSecond)).toEqual({ errors: [], warnings: [second] })
    const renumber: Change = (root) =>
      renameSync(path.join(root, second), path.join(root, `${DIR}/003_b.sql`))
    expect(guard(repo(), renumber)).toEqual({ errors: [], warnings: [second] })
  })

  it('passes a new migration, and ignores files that are not migrations', () => {
    const change: Change = (root) => {
      write(root, `${DIR}/003_c.sql`, 'CREATE TABLE c (id);\n')
      write(root, `${DIR}/.editorconfig`, 'root = false\n')
    }
    expect(guard(repo(), change)).toEqual({ errors: [], warnings: [] })
  })

  it('counts a pre-release as a release', () => {
    const root = repo()
    git(root, 'tag', 'v0.0.2-pre.1', 'master')
    expect(guard(root, editSecond).errors).toEqual([second])
  })

  it('counts a release cut on the base after the branch forked', () => {
    const root = repo()
    git(root, 'checkout', '-q', 'master')
    write(root, `${DIR}/003_c.sql`, 'CREATE TABLE c (id);\n')
    commit(root)
    git(root, 'tag', 'v0.0.2')
    git(root, 'checkout', '-q', 'branch')
    expect(guard(root, editSecond).errors).toEqual([second])
  })

  describe('a base or tag it cannot find', () => {
    const noBase = 'no merge-base with nope, so migrations were not checked; fetch nope'
    const noTag =
      'no release tag (v*) on master, so every changed migration is treated as unreleased; fetch tags'

    it('warns on a missing base by default, and fails when the base is required', () => {
      expect(guard(repo(), editFirst, { base: 'nope' })).toEqual({ errors: [], warnings: [noBase] })
      expect(guard(repo(), editFirst, { base: 'nope', requireBase: true })).toEqual({
        errors: [noBase],
        warnings: [],
      })
    })

    it('treats every change as unreleased without a tag, and fails when the base is required', () => {
      const untagged = () => {
        const root = repo()
        git(root, 'tag', '-d', 'v0.0.1')
        return root
      }
      expect(guard(untagged(), editFirst)).toEqual({ errors: [], warnings: [noTag, first] })
      expect(guard(untagged(), editFirst, { requireBase: true })).toEqual({
        errors: [noTag],
        warnings: [first],
      })
    })
  })
})

describe('findCrlf', () => {
  it('finds CRLF line endings', () => {
    const root = tempDir('check-migrations-')
    const lf = path.join(root, 'lf.sql')
    const crlf = path.join(root, 'crlf.sql')
    writeFileSync(lf, 'SELECT 1;\n')
    writeFileSync(crlf, 'SELECT 1;\r\n')
    expect(findCrlf([lf, crlf])).toEqual([crlf])
  })
})

describe('command line', () => {
  const run = (args: string[], env: NodeJS.ProcessEnv = {}) =>
    runScript(path.join(import.meta.dirname, 'check-migrations.ts'), args, {
      GITHUB_ACTIONS: '',
      ...env,
    })

  it.each([
    [['--guard', 'x.sql']],
    [['--base', 'master']],
    [['--guard', '--base=']],
    [['--guard', '--base']],
    [['--bogus']],
  ])('rejects %j', (args) => {
    const result = run(args)
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: check-migrations')
  })

  it('fails on a --base git cannot find', () => {
    const result = run(['--guard', '--base', 'nope'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('error: no merge-base with nope')
  })

  it('annotates on GitHub Actions', () => {
    const result = run(['--guard', '--base', 'nope'], { GITHUB_ACTIONS: 'true' })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::no merge-base with nope')
  })
})

describe('listMigrations', () => {
  it('finds the app migrations, so a stale MIGRATIONS_DIR fails here', () => {
    expect(listMigrations(REPO_ROOT)).toContain(`${DIR}/001_initial.sql`)
  })
})
