// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BootHydrateResult } from '@/lib/stores'

import { useBootstrap, type SettingsResetOutcome } from './use-bootstrap'

const boot = vi.hoisted(() => vi.fn<() => Promise<BootHydrateResult>>())
const reset = vi.hoisted(() => vi.fn<() => Promise<BootHydrateResult>>())

vi.mock('./bootstrap', () => ({ runBootstrap: boot }))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resetAppSettings: reset,
}))

beforeEach(() => {
  boot.mockReset()
  reset.mockReset()
  boot.mockResolvedValue({ status: 'config-corrupt', error: 'unreadable row' })
})
afterEach(() => {
  cleanup()
})

async function mountOnRecovery() {
  const hook = renderHook(() => useBootstrap(true))
  await waitFor(() => expect(hook.result.current.phase).toBe('config-corrupt'))
  return hook
}

describe('useBootstrap — resetSettings', () => {
  it('resolves ready and leaves the recovery phase when the defaults read back', async () => {
    reset.mockResolvedValue({ status: 'ok' })
    const { result } = await mountOnRecovery()

    let outcome: SettingsResetOutcome | undefined
    await act(async () => {
      outcome = await result.current.resetSettings()
    })

    expect(outcome).toBe('ready')
    expect(result.current.phase).toBe('ready')
    expect(reset).toHaveBeenCalledOnce()
  })

  it('resolves still-unreadable and stays on recovery when the defaults fail their parse', async () => {
    reset.mockResolvedValue({ status: 'config-corrupt', error: 'still unreadable' })
    const { result } = await mountOnRecovery()

    let outcome: SettingsResetOutcome | undefined
    await act(async () => {
      outcome = await result.current.resetSettings()
    })

    expect(outcome).toBe('still-unreadable')
    expect(result.current.phase).toBe('config-corrupt')
  })

  it("rejects with the reset's error and leaves the phase as it was", async () => {
    reset.mockRejectedValue(new Error('disk I/O error'))
    const { result } = await mountOnRecovery()

    await act(async () => {
      await expect(result.current.resetSettings()).rejects.toThrow('disk I/O error')
    })

    expect(result.current.phase).toBe('config-corrupt')
  })
})
