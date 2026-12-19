import { useEffect, useState, useSyncExternalStore } from 'react'

import type { OnboardingBasics } from '@/lib/actions'

import type { OnboardingLanding } from './onboarding-machine'

// Memory only: a close drops all three, and nothing here is persisted.
let handedOver: OnboardingBasics | null = null
let pendingLanding: OnboardingLanding | null = null
let exited = false
const exitedListeners = new Set<() => void>()

function readHandedOver(): OnboardingBasics | null {
  return handedOver
}

function clearHandedOver(): void {
  handedOver = null
}

function subscribeExited(listener: () => void): () => void {
  exitedListeners.add(listener)
  return () => {
    exitedListeners.delete(listener)
  }
}

function readExited(): boolean {
  return exited
}

function notifyExited(): void {
  for (const listener of exitedListeners) listener()
}

/** Step 1's picks, for the mount that `rebuildInUiLanguage` brings up. */
export function handOverBasics(basics: OnboardingBasics): void {
  handedOver = basics
}

/**
 * The picks handed over before this mount, read once at its first render and kept for the mount.
 * The holder empties in an effect, so strict mode's second render reads the same picks.
 */
export function useHandedOverBasics(): OnboardingBasics | null {
  const [basics] = useState(readHandedOver)
  useEffect(() => {
    clearHandedOver()
  }, [])
  return basics
}

/** Set before the exit runs: its rehydrate flips the gate, so the story list may mount first. */
export function setPendingLanding(landing: OnboardingLanding): void {
  pendingLanding = landing
}

export function clearPendingLanding(): void {
  pendingLanding = null
}

/** The pending landing, once: the next call reads null. */
export function takePendingLanding(): OnboardingLanding | null {
  const landing = pendingLanding
  pendingLanding = null
  return landing
}

/** Ends onboarding for the session even when a committed exit's re-read failed (I3). */
export function markOnboardingExited(): void {
  if (exited) return
  exited = true
  notifyExited()
}

export function useOnboardingExited(): boolean {
  return useSyncExternalStore(subscribeExited, readExited, readExited)
}

/** Tests only. */
export function __resetOnboardingSession(): void {
  handedOver = null
  pendingLanding = null
  if (!exited) return
  exited = false
  notifyExited()
}
