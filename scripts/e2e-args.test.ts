import { describe, expect, it } from 'vitest'

import { interactiveFlagGiven, playwrightArgs } from './e2e-args'

describe('playwrightArgs', () => {
  it("drops the `--` pnpm passes on after the script's own flags", () => {
    expect(playwrightArgs(['--project=dev', '--', 'e2e/tests/x.spec.ts', '--grep', 'foo'])).toEqual(
      ['--project=dev', 'e2e/tests/x.spec.ts', '--grep', 'foo'],
    )
  })

  it('keeps a second `--`, which then delimits the filters', () => {
    expect(playwrightArgs(['--project=dev', '--', '--grep', 'foo', '--', '-odd-name'])).toEqual([
      '--project=dev',
      '--grep',
      'foo',
      '--',
      '-odd-name',
    ])
  })

  it('forwards argv unchanged when it carries no `--`', () => {
    expect(playwrightArgs(['--project=packaged', '--shard=1/3'])).toEqual([
      '--project=packaged',
      '--shard=1/3',
    ])
  })
})

describe('interactiveFlagGiven', () => {
  it('reads --headed passed after pnpm’s `--`', () => {
    expect(interactiveFlagGiven(playwrightArgs(['--project=dev', '--', '--headed']))).toBe(true)
  })

  it('reads the = form', () => {
    expect(interactiveFlagGiven(['--project=dev', '--ui=true'])).toBe(true)
  })

  it('ignores a filter named like a flag after a remaining `--`', () => {
    expect(interactiveFlagGiven(['--project=dev', '--', '--debug'])).toBe(false)
  })

  it('is false with no interactive flag', () => {
    expect(interactiveFlagGiven(['--project=dev', 'e2e/tests/x.spec.ts'])).toBe(false)
  })
})
