// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { useHeldEditsCore, type HeldEditsRules } from './use-held-edits'

type Fields = { title: string; count: number; budget: { lore: number; threads: number } }
type HookProps = { stored: Fields; saving: boolean }

const STORED: Fields = { title: 'Harbor', count: 3, budget: { lore: 10, threads: 4 } }

function mount(rules?: HeldEditsRules<Fields>) {
  let props: HookProps = { stored: STORED, saving: false }
  const view = renderHook(
    ({ stored, saving }: HookProps) => useHeldEditsCore(stored, saving, rules),
    { initialProps: props },
  )
  const rerender = (next: Partial<HookProps>) => {
    props = { ...props, ...next }
    view.rerender(props)
  }
  return {
    held: () => view.result.current,
    edit: (change: Partial<Fields>) => act(() => view.result.current.edit(() => change)),
    reset: () => act(() => view.result.current.reset()),
    /** A save of these fields lands: another's, or this section's own. */
    store: (change: Partial<Fields>) => rerender({ stored: { ...props.stored, ...change } }),
    saving: (saving: boolean) => rerender({ saving }),
    /** What a save wrote shows in the render that ends it. */
    storeAsSaveEnds: (change: Partial<Fields>) =>
      rerender({ stored: { ...props.stored, ...change }, saving: false }),
  }
}

afterEach(cleanup)

describe('useHeldEditsCore', () => {
  it('shows an edit over its stored value, every other field as stored', () => {
    const fields = mount()
    expect(fields.held().draft).toEqual(STORED)
    expect(fields.held().edits).toEqual({})

    fields.edit({ count: 7 })

    expect(fields.held().draft).toEqual({
      title: 'Harbor',
      count: 7,
      budget: { lore: 10, threads: 4 },
    })
    expect(fields.held().edits).toEqual({ count: 7 })
  })

  it('hands each change the draft the one before it left, with no render between', () => {
    const fields = mount()

    act(() => {
      fields.held().edit((draft) => ({ count: draft.count + 1 }))
      fields.held().edit((draft) => ({ count: draft.count + 1 }))
    })

    expect(fields.held().draft.count).toBe(5)
  })

  it('drops an edit put back to what is stored, a group of equal values included', () => {
    const fields = mount()
    fields.edit({ count: 7, budget: { lore: 0, threads: 4 } })
    expect(fields.held().edits).toEqual({ count: 7, budget: { lore: 0, threads: 4 } })

    fields.edit({ count: 3, budget: { lore: 10, threads: 4 } })

    expect(fields.held().edits).toEqual({})
  })

  it('drops the one edit put back, and keeps the others', () => {
    const fields = mount()
    fields.edit({ title: 'Cove' })
    fields.edit({ count: 7 })

    fields.edit({ title: 'Harbor' })

    expect(fields.held().edits).toEqual({ count: 7 })
    expect(fields.held().draft).toMatchObject({ title: 'Harbor', count: 7 })
  })

  it('drops every edit on reset', () => {
    const fields = mount()
    fields.edit({ title: 'Cove', count: 7 })

    fields.reset()

    expect(fields.held().edits).toEqual({})
    expect(fields.held().draft).toEqual(STORED)
  })

  it('shows a stored value that moves through an unedited field, and keeps the edit', () => {
    const fields = mount()
    fields.edit({ count: 7 })

    fields.store({ title: 'Cove', count: 5 })

    expect(fields.held().draft).toMatchObject({ title: 'Cove', count: 7 })
    expect(fields.held().edits).toEqual({ count: 7 })
  })

  it('follows a field again once what is stored has become its edit', () => {
    const fields = mount()
    fields.edit({ count: 7 })
    fields.store({ count: 7 })
    expect(fields.held().edits).toEqual({})

    fields.store({ count: 9 })

    expect(fields.held().draft.count).toBe(9)
  })
})

describe('useHeldEditsCore — while a save is out', () => {
  it('holds an edit put back, and drops it once the save ends with nothing written', () => {
    const fields = mount()
    fields.edit({ count: 7 })
    fields.saving(true)

    fields.edit({ count: 3 })
    expect(fields.held().edits).toEqual({ count: 3 })

    fields.saving(false)
    expect(fields.held().edits).toEqual({})
  })

  it('keeps an edit put back once the save has written the other value', () => {
    const fields = mount()
    fields.edit({ count: 7 })
    fields.saving(true)
    fields.edit({ count: 3 })

    fields.store({ count: 7 })
    fields.saving(false)

    expect(fields.held().edits).toEqual({ count: 3 })
    expect(fields.held().draft.count).toBe(3)
  })

  it('follows a field the save does not write, once it is put back', () => {
    const fields = mount()
    fields.edit({ title: 'Cove' })
    fields.saving(true)
    fields.edit({ count: 7 })
    fields.edit({ count: 3 })

    fields.store({ title: 'Cove', count: 5 })
    fields.saving(false)

    expect(fields.held().edits).toEqual({})
    expect(fields.held().draft.count).toBe(5)
  })
})

// A name's outer spaces aren't saved, so an edit can differ as typed and save what is stored.
const TRIMS_THE_TITLE: HeldEditsRules<Fields> = {
  savesSame: (key, edits, stored) =>
    key === 'title' ? edits.title?.trim() === stored.title : edits[key] === stored[key],
}

describe('useHeldEditsCore — an edit that saves what is stored', () => {
  it('stays as typed, and goes once its stored value moves', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ title: 'Harbor ' })
    expect(fields.held().draft.title).toBe('Harbor ')

    fields.store({ title: 'Cove' })

    expect(fields.held().edits).toEqual({})
    expect(fields.held().draft.title).toBe('Cove')
  })

  it('stays over a stored value that moves when it would save another', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ title: 'Harbor Light' })

    fields.store({ title: 'Cove' })

    expect(fields.held().edits).toEqual({ title: 'Harbor Light' })
  })

  it('stays when the value moved by the save it was typed under', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ title: 'Cove' })
    fields.saving(true)
    fields.edit({ title: 'Harbor ' })

    fields.store({ title: 'Cove' })
    fields.saving(false)

    expect(fields.held().edits).toEqual({ title: 'Harbor ' })
  })

  it('stays when that save ends in the render that shows what it wrote', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ title: 'Cove' })
    fields.saving(true)
    fields.edit({ title: 'Harbor ' })

    fields.storeAsSaveEnds({ title: 'Cove' })

    expect(fields.held().edits).toEqual({ title: 'Harbor ' })
  })

  it('goes when a save of something else, begun after it, shows its value moved', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ title: 'Harbor ' })
    fields.saving(true)

    fields.store({ title: 'Cove' })
    fields.saving(false)

    expect(fields.held().edits).toEqual({})
    expect(fields.held().draft.title).toBe('Cove')
  })

  it('goes too when typed under that save', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ count: 7 })
    fields.saving(true)
    fields.edit({ title: 'Harbor ' })

    fields.store({ title: 'Cove', count: 7 })
    fields.saving(false)

    expect(fields.held().edits).toEqual({})
  })

  it('goes with a later save, once the save it was typed under has written nothing', () => {
    const fields = mount(TRIMS_THE_TITLE)
    fields.edit({ title: 'Cove' })
    fields.saving(true)
    fields.edit({ title: 'Harbor ' })
    fields.saving(false)
    expect(fields.held().edits).toEqual({ title: 'Harbor ' })

    fields.saving(true)
    fields.store({ title: 'Cove' })
    fields.saving(false)

    expect(fields.held().edits).toEqual({})
  })
})
