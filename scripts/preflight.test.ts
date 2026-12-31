import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasChanges, readPreflight, runPreflight, type Check } from './preflight.ts'
import { REPO_ROOT } from './shared/cli.ts'
import { commit, git, tempRepo, write } from './shared/test-repo.ts'

const check = (name: string): Check => ({ name, command: `npm run ${name}` })

describe('readPreflight', () => {
  it('keeps the stages of each job, and names what it leaves out', () => {
    const workflow = `
jobs:
  one:
    name: One
    steps:
      - name: Checkout
        uses: actions/checkout@v7
      - parallel:
          - name: Types
            run: npm run check
          - name: Docs
            run: npm run docs:check -- --strict
      - name: Tests
        run: cargo test --manifest-path src-tauri/Cargo.toml
  two:
    name: Two
    steps:
      - name: Packages
        run: |
          npm run a
          npm run b
      - name: Piped
        run: npm run a | tee log
`
    expect(readPreflight(workflow)).toEqual({
      jobs: [
        [
          [
            { name: 'One / Types', command: 'npm run check' },
            { name: 'One / Docs', command: 'npm run docs:check -- --strict' },
          ],
          [{ name: 'One / Tests', command: 'cargo test --manifest-path src-tauri/Cargo.toml' }],
        ],
        [],
      ],
      skipped: ['Two / Packages', 'Two / Piped'],
    })
  })

  it('leaves out only the runner setup in checks.yml', () => {
    const workflow = readFileSync(path.join(REPO_ROOT, '.github/workflows/checks.yml'), 'utf8')
    // A check that shows up here has to become one plain command, or preflight won't run it.
    expect(readPreflight(workflow).skipped).toEqual([
      'Rust / Look for Rust changes',
      'Rust / Install Linux build dependencies',
    ])
  })

  it('knows every action in checks.yml, because preflight runs none of them', () => {
    const workflow = readFileSync(path.join(REPO_ROOT, '.github/workflows/checks.yml'), 'utf8')
    const actions = [...workflow.matchAll(/^\s*(?:- )?uses: ([^@\s]+)/gm)].map(([, name]) => name)
    // All setup, except gh-actions-lock: it checks code from outside this repository, so only CI
    // runs it. A check of our own code has to be a command.
    expect([...new Set(actions)].sort()).toEqual([
      '$/.github/actions/npm-install',
      '$/.github/actions/rust-cache',
      '$/.github/actions/setup-rust',
      'actions/checkout',
      'actions/setup-node',
      'github/gh-actions-lock',
    ])
  })
})

describe('hasChanges', () => {
  it('sees committed, uncommitted and new files under the paths, and nothing else', () => {
    const root = tempRepo('preflight-')
    write(root, 'scripts/a.ts', 'a')
    commit(root)
    git(root, 'checkout', '-qb', 'topic')
    write(root, 'src/b.ts', 'b')
    const changed = () => hasChanges(root, ['scripts'], 'master')
    expect(changed()).toBe(false)

    write(root, 'scripts/new.ts', 'new')
    expect(changed()).toBe(true)
    commit(root)
    expect(changed()).toBe(true)

    git(root, 'reset', '-q', '--hard', 'master')
    expect(changed()).toBe(false)
    write(root, 'scripts/a.ts', 'edited')
    expect(changed()).toBe(true)
  })

  it('assumes a change when the base is missing', () => {
    const root = tempRepo('preflight-')
    write(root, 'a', 'a')
    commit(root)
    expect(hasChanges(root, ['scripts'], 'nope')).toBe(true)
  })
})

describe('runPreflight', () => {
  it('runs every stage in order after a failure, and reports each failure', async () => {
    const started: string[] = []
    const failed = await runPreflight(
      [[[check('a'), check('b')], [check('c')], [check('d')]]],
      async ({ name }) => {
        started.push(name)
        return { passed: name === 'b' || name === 'd', output: '' }
      },
      () => {},
    )
    expect(started).toEqual(['a', 'b', 'c', 'd'])
    expect(failed).toEqual(['a', 'c'])
  })
})
