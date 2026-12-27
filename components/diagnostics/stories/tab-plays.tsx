import { Fragment, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark } from '@/hooks/tier-probe'
import { __resetDiagnosticsGate, clearBuffers } from '@/lib/diagnostics'
import { __resetCaptureChanges } from '@/lib/probe'
import { appSettingsStore, diagnosticsHubStore } from '@/lib/stores'

import { __setDeltaLogReads } from '../delta-log/reads'
import { __setProbeReads } from '../probe/reads'

// CI runs plays several times slower than local; every wait uses this.
export const WAIT = { timeout: 5000 }
// Past the list's 150 ms rest window, with room for CI's slower clock.
export const REST_MS = 400
export const PHONE = { viewport: { value: 'mobile1' } }
export const REOPEN_HUB = 'Close and reopen the hub'
const FRAME_STYLE = { height: 520 } as const

export function TabFrame({ children }: { children: ReactNode }) {
  return (
    <View className="bg-bg-base" style={FRAME_STYLE}>
      <TierMark />
      {children}
    </View>
  )
}

/** A window too low for a tab's body, cutting what is under it. */
export function ShortWindow({ height, children }: { height: number; children: ReactNode }) {
  return (
    <View className="overflow-hidden" style={{ height }}>
      {children}
    </View>
  )
}

/** Unmounts its children and mounts them again, as when the hub is left and opened anew. */
export function Reopenable({ children }: { children: ReactNode }) {
  const [opening, setOpening] = useState(0)
  return (
    <View>
      <Button onPress={() => setOpening(opening + 1)}>
        <Text>{REOPEN_HUB}</Text>
      </Button>
      <Fragment key={opening}>{children}</Fragment>
    </View>
  )
}

export function resetHub(): void {
  clearBuffers()
  diagnosticsHubStore.reset()
  diagnosticsHubStore.__setReads()
  __setDeltaLogReads()
  __setProbeReads()
  __resetCaptureChanges()
  __resetDiagnosticsGate()
  appSettingsStore.__reset()
}

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const button = (name: string) => screen.getByRole('button', { name })
export const findButton = (name: string) => screen.findByRole('button', { name }, WAIT)
export const queryButton = (name: string) => screen.queryByRole('button', { name })
export const option = (name: string) => screen.getByRole('checkbox', { name })

/** Overlays fade in, so a found one may not be visible yet. */
export const expectShown = (find: () => HTMLElement) =>
  waitFor(() => expect(find()).toBeVisible(), WAIT)
export const expectText = (text: string) => expectShown(() => screen.getByText(text))
export const expectPressed = (name: string, pressed: boolean) =>
  waitFor(() => expect(button(name)).toHaveAttribute('aria-pressed', String(pressed)), WAIT)
export const expectNoDialog = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)

export async function openMenu(trigger: string, firstOption: string) {
  await userEvent.click(button(trigger))
  await expectShown(() => option(firstOption))
}

export async function closeMenu() {
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull(), WAIT)
}

export function listScroller(): HTMLElement {
  const track = screen.getByRole('list')
  if (track.parentElement === null) throw new Error('The list has no scroller')
  return track.parentElement
}

/** At the top of the view, scrolled there. */
export const expectAtTheTop = (findRow: () => HTMLElement) =>
  waitFor(() => {
    const row = findRow().getBoundingClientRect()
    expect(Math.abs(row.top - listScroller().getBoundingClientRect().top)).toBeLessThanOrEqual(1)
    expect(listScroller().scrollTop).toBeGreaterThan(0)
  }, WAIT)

const showsWhole = (target: HTMLElement): boolean => {
  const { left, right, top, bottom } = target.getBoundingClientRect()
  // At its edges, by what a press there would hit: a box above it can cut either off.
  return [top + 2, bottom - 2].every((y) =>
    target.contains(document.elementFromPoint((left + right) / 2, y)),
  )
}

/** By a scroll of the user's: a box with `overflow: hidden` moves for a script alone. */
export async function expectScrollsIntoView(target: HTMLElement): Promise<void> {
  // Else the window isn't short, and there is nothing to scroll for.
  await expect(showsWhole(target)).toBe(false)
  for (let el = target.parentElement; el !== null; el = el.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(el).overflowY)) continue
    const [view, box] = [el.getBoundingClientRect(), target.getBoundingClientRect()]
    el.scrollTop += (box.top + box.bottom - view.top - view.bottom) / 2
  }
  await expect(showsWhole(target)).toBe(true)
}
