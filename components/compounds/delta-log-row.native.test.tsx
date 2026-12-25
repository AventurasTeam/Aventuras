// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DeltaLogRow, type Delta } from './delta-log-row'

// RN Web drops `accessibilityHint`, so the pressable is stubbed to keep what native is handed.
const press = vi.hoisted(() => ({ hint: undefined as string | undefined }))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android' },
    Pressable: ({
      children,
      accessibilityHint,
    }: {
      children: ReactNode
      accessibilityHint?: string
    }) => {
      press.hint = accessibilityHint
      return children
    },
  }
})
vi.mock('@/components/ui/text', () => ({
  Text: ({ children, size }: { children: ReactNode; size?: string }) => (
    <span data-size={size}>{children}</span>
  ),
}))

const LONG_BRANCH = 'What if Kael had never opened the gate under the drowned lantern'
const ROW: Delta = {
  id: 'delta_1',
  op: 'update',
  source: 'periodic_classifier',
  targetTable: 'entities',
  targetDisplayName: 'Entity · Kael',
  fieldPath: 'state.traits',
  summary: 'Added "former soldier"',
  entryId: 'entry #47',
  createdAtRelative: '2h ago',
  actionId: 'act_1',
}

/** The meta line's drawn texts, in order: the row's only `xs` texts. */
function renderMeta(delta: Delta): (string | null)[] {
  const { container } = render(<DeltaLogRow delta={delta} onPress={() => {}} />)
  return Array.from(container.querySelectorAll('[data-size="xs"]'), (text) => text.textContent)
}

afterEach(() => {
  cleanup()
  press.hint = undefined
})

describe('the meta line on Android', () => {
  it('hands native the full branch name, in the order drawn', () => {
    renderMeta({ ...ROW, branchLabel: LONG_BRANCH })

    expect(press.hint).toBe(
      'state.traits, Added "former soldier", What if Kael had never opened the gate under the drowned lantern · periodic classifier · entry #47 · 2h ago',
    )
  })

  it('gives the source and the time a hair space of slack beside a branch', () => {
    expect(renderMeta({ ...ROW, branchLabel: LONG_BRANCH })).toEqual([
      'What if Kael had never opened the gate under the drowned lantern',
      '\u00A0· periodic classifier · entry #47\u200A',
      '\u00A0· 2h ago\u200A',
    ])
  })

  it('draws a row without a branch label as one text, with no slack', () => {
    expect(renderMeta(ROW)).toEqual(['periodic classifier · entry #47 · 2h ago'])
    expect(press.hint).toBe(
      'state.traits, Added "former soldier", periodic classifier · entry #47 · 2h ago',
    )
  })
})
