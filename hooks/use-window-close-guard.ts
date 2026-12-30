import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'

import type { NativeApi } from '@/types/native'

type CloseBridge = Pick<
  NativeApi,
  'setCloseGuard' | 'confirmClose' | 'onCloseRequested' | 'confirmReload' | 'onReloadRequested'
>

// The declared type says nothing about what the preload actually exposes (web has no
// `window.native`) — probe first. A partial bridge falls back to the unguarded browser path
// (main's `will-prevent-unload` fail-open).
function closeBridge(): CloseBridge | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null
  const native = window.native
  if (
    typeof native?.setCloseGuard !== 'function' ||
    typeof native.confirmClose !== 'function' ||
    typeof native.onCloseRequested !== 'function' ||
    typeof native.confirmReload !== 'function' ||
    typeof native.onReloadRequested !== 'function'
  ) {
    return null
  }
  return native
}

export type LeaveRequest = (proceed: () => void) => void

// `setCloseGuard` is one boolean per window, so it can't be a per-surface
// claim: expo-router keeps a pushed-under screen mounted, and a second surface
// mounting clean would otherwise disarm a first that is still dirty. This set
// is the source of truth and the bridge only mirrors whether it is empty.
const armed = new Set<{ current: LeaveRequest }>()
let unsubscribe: (() => void) | null = null

function askEach(confirm: () => void): void {
  // Snapshot: a surface goes clean and drops out of `armed` as it answers, so
  // iterating the live set would skip whoever follows it.
  const queue = [...armed]
  const step = (index: number): void => {
    if (index >= queue.length) {
      confirm()
      return
    }
    // Cancel is the absence of a call: a surface that never runs `proceed`
    // stops the chain here, leaving the close prevented and the guard armed.
    queue[index].current(() => step(index + 1))
  }
  step(0)
}

function syncBridge(native: CloseBridge): void {
  if (armed.size > 0) {
    native.setCloseGuard(true)
    if (unsubscribe == null) {
      const offClose = native.onCloseRequested(() => askEach(() => native.confirmClose()))
      const offReload = native.onReloadRequested(() => askEach(() => native.confirmReload()))
      unsubscribe = () => {
        offClose()
        offReload()
      }
    }
    return
  }
  native.setCloseGuard(false)
  unsubscribe?.()
  unsubscribe = null
}

// One listener held while any surface is armed. Per-surface listeners can't work: the compiler
// hoists a capture-free handler to module scope, addEventListener dedupes by reference, and
// the first surface to disarm would unhook every other.
const unloadHolders = new Set<object>()

function preventUnload(event: BeforeUnloadEvent): void {
  event.preventDefault()
}

function holdUnload(holder: object): () => void {
  if (unloadHolders.size === 0) window.addEventListener('beforeunload', preventUnload)
  unloadHolders.add(holder)
  return () => {
    unloadHolders.delete(holder)
    if (unloadHolders.size === 0) window.removeEventListener('beforeunload', preventUnload)
  }
}

/**
 * The window half of the unsaved-changes guard: a close and a reload. It needs no navigator, so a
 * field can take it on its own.
 *
 * On Electron the main process holds a close or a reload until every armed surface has run the
 * callback it is handed, so the user answers each surface's own Save / Discard / Cancel dialog in
 * turn. In a browser `beforeunload` cannot be resumed once it returns, so the guard can only raise
 * the browser's native prompt — `requestLeave` never runs there.
 *
 * @param holdsLeave - Whether a close must ask or wait.
 * @param requestLeave - Runs its argument to let the close go on; not calling it cancels.
 */
export function useWindowCloseGuard(holdsLeave: boolean, requestLeave: LeaveRequest): void {
  const requestLeaveRef = useRef(requestLeave)
  // Post-commit, not in render: React can discard a render pass, and the bridge only asks on a
  // later user gesture.
  useEffect(() => {
    requestLeaveRef.current = requestLeave
  })

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined

    const native = closeBridge()
    if (!holdsLeave) {
      // Still syncs: a reload leaves the main process holding a guard armed
      // by the previous renderer, with no listener behind it.
      if (native != null) syncBridge(native)
      return undefined
    }

    // Browser prompts natively; Electron routes through the bridge via will-prevent-unload. A
    // surface dirtied without a user gesture is unguarded here
    // (lessons-learned/beforeunload-needs-sticky-activation.md).
    const entry = requestLeaveRef
    const releaseUnload = holdUnload(entry)
    if (native != null) {
      armed.add(entry)
      syncBridge(native)
    }
    return () => {
      releaseUnload()
      if (native != null) {
        armed.delete(entry)
        syncBridge(native)
      }
    }
  }, [holdsLeave])
}
