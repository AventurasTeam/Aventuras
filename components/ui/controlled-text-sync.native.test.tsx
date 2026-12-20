// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import type { TextInput } from 'react-native'
import { describe, expect, it, vi } from 'vitest'

const commands = vi.hoisted(() => ({ setTextAndSelection: vi.fn(), built: [] as string[][] }))

// The unit project aliases react-native to react-native-web, which has no host commands.
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  codegenNativeCommands: ({ supportedCommands }: { supportedCommands: string[] }) => {
    commands.built.push(supportedCommands)
    return { setTextAndSelection: commands.setTextAndSelection }
  },
}))

const { useControlledTextSync } = await import('./controlled-text-sync.native')

describe('useControlledTextSync on native', () => {
  it('pushes a diverging value through the public host commands, not a deep import', () => {
    expect(commands.built).toEqual([['setTextAndSelection']])
    const host = {} as TextInput
    const { result, rerender } = renderHook(
      ({ value }: { value: string }) =>
        useControlledTextSync({ value, defaultValue: undefined, onChange: undefined }),
      { initialProps: { value: 'ab' } },
    )
    ;(result.current.hostRef as { current: TextInput | null }).current = host
    rerender({ value: 'abc' })
    expect(commands.setTextAndSelection).toHaveBeenCalledWith(host, 0, 'abc', 3, 3)
  })
})
