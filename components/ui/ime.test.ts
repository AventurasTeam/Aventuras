import type { TextInputKeyPressEvent } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { isComposing, webSubmitOnEnter } from './ime'

const platform = vi.hoisted(() => ({ OS: 'web' }))

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      get OS() {
        return platform.OS
      },
    },
  }
})

const press = (nativeEvent: Record<string, unknown>, preventDefault?: () => void) =>
  ({ nativeEvent, preventDefault }) as unknown as TextInputKeyPressEvent

afterEach(() => {
  platform.OS = 'web'
})

describe('isComposing', () => {
  it('takes an Enter flagged isComposing as composition', () => {
    expect(isComposing(press({ key: 'Enter', isComposing: true }))).toBe(true)
  })

  it("takes an IME's confirming Enter, key code 229 with isComposing false, as composition", () => {
    expect(isComposing(press({ key: 'Enter', keyCode: 229, isComposing: false }))).toBe(true)
  })

  it('takes a plain Enter, and a native event with neither signal, as no composition', () => {
    expect(isComposing(press({ key: 'Enter', keyCode: 13, isComposing: false }))).toBe(false)
    expect(isComposing(press({ key: 'Enter' }))).toBe(false)
  })
})

describe('webSubmitOnEnter', () => {
  it('submits on a plain Enter on web and keeps RN-Web from blurring the field', () => {
    const submit = vi.fn()
    const preventDefault = vi.fn()
    webSubmitOnEnter(press({ key: 'Enter', keyCode: 13 }, preventDefault), submit)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(preventDefault).toHaveBeenCalledTimes(1)
  })

  it('leaves an IME composition alone', () => {
    const submit = vi.fn()
    const preventDefault = vi.fn()
    webSubmitOnEnter(press({ key: 'Enter', isComposing: true }, preventDefault), submit)
    webSubmitOnEnter(press({ key: 'Enter', keyCode: 229 }, preventDefault), submit)
    expect(submit).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('leaves any other key alone', () => {
    const submit = vi.fn()
    const preventDefault = vi.fn()
    webSubmitOnEnter(press({ key: 'a' }, preventDefault), submit)
    expect(submit).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('does nothing on native, where onSubmitEditing submits', () => {
    platform.OS = 'android'
    const submit = vi.fn()
    const preventDefault = vi.fn()
    webSubmitOnEnter(press({ key: 'Enter' }, preventDefault), submit)
    expect(submit).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })
})
