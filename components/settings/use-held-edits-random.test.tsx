// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { failedWalks, type Values, type WalkedSection } from './__tests__/held-edits-walk'
import { useHeldEditsCore, type HeldEditsRules } from './use-held-edits'

const RUNS = 400

const TRIMS: HeldEditsRules<Values> = {
  savesSame: (field, edits, stored) => edits[field]?.trim() === stored[field],
}

afterEach(cleanup)

function mount(stored: Values, rules?: HeldEditsRules<Values>): WalkedSection {
  const view = renderHook(
    (props: { stored: Values; saving: boolean }) =>
      useHeldEditsCore(props.stored, props.saving, rules),
    { initialProps: { stored, saving: false } },
  )
  const held = () => view.result.current
  return {
    draft: () => held().draft,
    edits: () => held().edits as Values,
    edit: (field, value) => held().edit(() => ({ [field]: value })),
    reset: () => held().reset(),
    render: (next, saving) => view.rerender({ stored: next, saving }),
  }
}

describe('random edits, Saves and writes from elsewhere', () => {
  it('leave what was typed or what is stored, where a Save trims', () => {
    const failures = failedWalks(RUNS, {
      fields: ['a', 'b', 'c'],
      mount: (stored) => mount(stored, TRIMS),
      savesAs: (value) => value.trim(),
      writesEveryEdit: true,
    })

    expect(failures).toEqual([])
  })

  it('leave what was typed or what is stored, where a Save writes as typed', () => {
    const failures = failedWalks(RUNS, {
      fields: ['a', 'b', 'c'],
      mount: (stored) => mount(stored),
      savesAs: (value) => value,
      writesEveryEdit: true,
    })

    expect(failures).toEqual([])
  })
})
