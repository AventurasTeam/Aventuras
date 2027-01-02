import { describe, expect, it, vi } from 'vitest'

import { buildStoryToolsGroup, type StoryToolsInput } from './story-tools-group'

const REASON = 'Generation is in flight. Cancel to edit.'

type Close = NonNullable<StoryToolsInput['close']>

// The close entry's branch differs, so a handler on the wrong one shows.
function build(over: Partial<StoryToolsInput> = {}) {
  const openLeadPicker = vi.fn<StoryToolsInput['openLeadPicker']>()
  const openCloseModal = vi.fn<Close['openCloseModal']>()
  const group = buildStoryToolsGroup({
    branchId: 'br_shown',
    gateReason: undefined,
    hasCharacter: true,
    openLeadPicker,
    close: { branchId: 'br_open', canClose: true, openCloseModal },
    ...over,
  })
  const ids = group?.entries.map((entry) => entry.id)
  const activate = (id: string) => group?.entries.find((entry) => entry.id === id)?.onActivate()
  return { group, ids, activate, openLeadPicker, openCloseModal }
}

const nothingToClose: Close = {
  branchId: 'br_open',
  canClose: false,
  openCloseModal: vi.fn<Close['openCloseModal']>(),
}

describe('buildStoryToolsGroup', () => {
  it('lists Set lead character…, then Close chapter…', () => {
    const { group } = build()
    expect(group?.id).toBe('story-tools')
    expect(group?.header).toBe('Story tools')
    expect(group?.entries.map((e) => [e.id, e.label, e.disabled, e.disabledReason])).toEqual([
      ['set-lead', 'Set lead character…', false, undefined],
      ['close-chapter', 'Close chapter…', false, undefined],
    ])
  })

  it('marks the lead entry alone as one that opens a Sheet', () => {
    expect(build().group?.entries.map((e) => e.opensSheet === true)).toEqual([true, false])
  })

  it.each<[string, Partial<StoryToolsInput>, string[] | undefined]>([
    ['a story that is not open', { close: undefined }, ['set-lead']],
    ['no reply to end a chapter on', { close: nothingToClose }, ['set-lead']],
    ['no character on the branch', { hasCharacter: false }, ['close-chapter']],
    ['neither', { hasCharacter: false, close: nothingToClose }, undefined],
    ['neither, in a story that is not open', { hasCharacter: false, close: undefined }, undefined],
  ])('lists only what has something to act on: %s', (_what, over, ids) => {
    expect(build(over).ids).toEqual(ids)
    // Capability outranks the gate: a run in flight brings no dead entry back.
    expect(build({ ...over, gateReason: REASON }).ids).toEqual(ids)
  })

  it('disables both with the gate reason while a run holds them', () => {
    const { group } = build({ gateReason: REASON })
    expect(group?.entries.map((e) => [e.id, e.disabled, e.disabledReason])).toEqual([
      ['set-lead', true, REASON],
      ['close-chapter', true, REASON],
    ])
  })

  it('opens the picker on the branch shown, and never the close modal', () => {
    const { activate, openLeadPicker, openCloseModal } = build()
    activate('set-lead')
    expect(openLeadPicker).toHaveBeenCalledExactlyOnceWith({ branchId: 'br_shown' })
    expect(openCloseModal).not.toHaveBeenCalled()
  })

  it('opens the close modal on its own branch, with no end picked, and never the picker', () => {
    const { activate, openLeadPicker, openCloseModal } = build()
    activate('close-chapter')
    expect(openCloseModal).toHaveBeenCalledExactlyOnceWith({ branchId: 'br_open' })
    expect(openLeadPicker).not.toHaveBeenCalled()
  })
})
