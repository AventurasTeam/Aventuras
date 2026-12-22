import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { recordTestOutcome } from './last-test'

// paths.ts imports electron's app for the default root; every test passes its own root.
vi.mock('electron', () => ({
  app: { getPath: (name: string) => join(tmpdir(), `aventuras-last-test-${name}`) },
}))

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2'
const DIR_NAME = 'xenova--all-minilm-l6-v2'
const AT = 1_700_000_000_000

const tempRoots: string[] = []

function makeTempRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function modelFolder(opts: { withMeta: boolean }): { root: string; dir: string } {
  const root = makeTempRoot('embedders-last-test-')
  const dir = join(root, DIR_NAME)
  mkdirSync(dir)
  if (opts.withMeta) {
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: MODEL_ID, installedAt: 0 }))
  }
  return { root, dir }
}

const readLastTest = (dir: string): unknown =>
  JSON.parse(readFileSync(join(dir, 'last-test.json'), 'utf8'))

const leftovers = (dir: string): string[] =>
  readdirSync(dir).filter((name) => name.endsWith('.tmp'))

describe('recordTestOutcome', () => {
  it('writes a passed test into the model folder through a temporary file', async () => {
    const { root, dir } = modelFolder({ withMeta: true })

    const result = await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT, ok: true } },
      root,
    )

    expect(result).toEqual({ ok: true })
    expect(readLastTest(dir)).toEqual({ at: AT, ok: true })
    expect(leftovers(dir)).toEqual([])
  })

  it('keeps a failure message capped at 500 characters, and replaces the previous record', async () => {
    const { root, dir } = modelFolder({ withMeta: true })

    await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT, ok: false, message: 'x'.repeat(600) } },
      root,
    )
    expect(readLastTest(dir)).toEqual({ at: AT, ok: false, message: 'x'.repeat(500) })

    await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT + 1, ok: true, message: 'dropped from a pass' } },
      root,
    )
    expect(readLastTest(dir)).toEqual({ at: AT + 1, ok: true })
  })

  it('refuses a folder without meta.json and never creates a folder', async () => {
    const { root, dir } = modelFolder({ withMeta: false })

    const partial = await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT, ok: true } },
      root,
    )
    expect(partial.ok).toBe(false)
    expect(readdirSync(dir)).toEqual([])

    const absent = await recordTestOutcome(
      { modelId: 'acme/never-installed', outcome: { at: AT, ok: true } },
      root,
    )
    expect(absent.ok).toBe(false)
    expect(existsSync(join(root, 'acme--never-installed'))).toBe(false)
  })

  it.each<[string, unknown]>([
    ['no payload', null],
    ['a non-string id', { modelId: 7, outcome: { at: AT, ok: true } }],
    ['an id escaping the root', { modelId: '../outside', outcome: { at: AT, ok: true } }],
    ['no outcome', { modelId: MODEL_ID }],
    ['a non-finite time', { modelId: MODEL_ID, outcome: { at: Number.NaN, ok: true } }],
    ['a string time', { modelId: MODEL_ID, outcome: { at: String(AT), ok: true } }],
    ['a non-boolean ok', { modelId: MODEL_ID, outcome: { at: AT, ok: 'yes' } }],
    ['a failure without a message', { modelId: MODEL_ID, outcome: { at: AT, ok: false } }],
  ])('refuses %s and writes nothing', async (_label, args) => {
    const { root, dir } = modelFolder({ withMeta: true })

    const result = await recordTestOutcome(args, root)

    expect(result.ok).toBe(false)
    expect(readdirSync(dir)).toEqual(['meta.json'])
    expect(readdirSync(root)).toEqual([DIR_NAME])
  })

  it('refuses an id that resolves outside the root even where a meta.json waits', async () => {
    const parent = makeTempRoot('embedders-last-test-parent-')
    const root = join(parent, 'embedders')
    mkdirSync(root)
    // Only the root guard refuses '..': its target holds the meta.json the other checks look for.
    writeFileSync(join(parent, 'meta.json'), JSON.stringify({ id: '..', installedAt: 0 }))

    const result = await recordTestOutcome({ modelId: '..', outcome: { at: AT, ok: true } }, root)

    expect(result.ok).toBe(false)
    expect(readdirSync(parent).sort()).toEqual(['embedders', 'meta.json'])
  })

  it('refuses an id the id rule refuses and writes nothing into its installed folder', async () => {
    const root = makeTempRoot('embedders-last-test-')
    const dir = join(root, 'acme--model.')
    mkdirSync(dir)
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: 'acme/model.', installedAt: 0 }))

    const result = await recordTestOutcome(
      { modelId: 'acme/model.', outcome: { at: AT, ok: true } },
      root,
    )

    expect(result).toEqual({
      ok: false,
      message: expect.stringContaining('Invalid model id "acme/model."'),
    })
    expect(readdirSync(dir)).toEqual(['meta.json'])
  })

  it('refuses a model folder that is a symlink and writes nothing through it', async () => {
    const root = makeTempRoot('embedders-last-test-root-')
    const outside = makeTempRoot('embedders-last-test-outside-')
    writeFileSync(join(outside, 'meta.json'), JSON.stringify({ id: MODEL_ID, installedAt: 0 }))
    symlinkSync(outside, join(root, DIR_NAME))

    const result = await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT, ok: true } },
      root,
    )

    expect(result).toEqual({ ok: false, message: `No installed model "${MODEL_ID}"` })
    expect(readdirSync(outside)).toEqual(['meta.json'])
  })

  it('refuses a folder whose meta.json is a symlink and writes nothing', async () => {
    const { root, dir } = modelFolder({ withMeta: false })
    const outside = makeTempRoot('embedders-last-test-outside-')
    writeFileSync(join(outside, 'meta.json'), JSON.stringify({ id: MODEL_ID, installedAt: 0 }))
    symlinkSync(join(outside, 'meta.json'), join(dir, 'meta.json'))

    const result = await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT, ok: true } },
      root,
    )

    expect(result).toEqual({ ok: false, message: `No installed model "${MODEL_ID}"` })
    expect(readdirSync(dir)).toEqual(['meta.json'])
  })

  it('removes its temporary file when the rename fails', async () => {
    const { root, dir } = modelFolder({ withMeta: true })
    // A directory in the target's place makes the rename fail (EISDIR on Linux).
    mkdirSync(join(dir, 'last-test.json'))

    const result = await recordTestOutcome(
      { modelId: MODEL_ID, outcome: { at: AT, ok: true } },
      root,
    )

    expect(result.ok).toBe(false)
    expect(leftovers(dir)).toEqual([])
  })
})
