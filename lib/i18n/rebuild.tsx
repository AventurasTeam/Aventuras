import { Fragment, useSyncExternalStore, type ReactElement, type ReactNode } from 'react'

import { appliedUiLanguage, applyUiLanguage, resolveStoredUiLanguage } from './ui-language'

let rebuildKey = 0
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function readRebuildKey(): number {
  return rebuildKey
}

/**
 * Applies the code's resolution and remounts everything under UiLanguageRebuildRoot; a no-op when
 * that is the applied language. Writes nothing.
 */
export function rebuildInUiLanguage(code: string): void {
  const next = resolveStoredUiLanguage(code)
  if (next === appliedUiLanguage()) return
  // Applied before the notify, so the remounted tree's first render already reads it.
  applyUiLanguage(next)
  rebuildKey += 1
  for (const listener of listeners) listener()
}

export function UiLanguageRebuildRoot({ children }: { children: ReactNode }): ReactElement {
  const key = useSyncExternalStore(subscribe, readRebuildKey, readRebuildKey)
  // A new key remounts the subtree: compiled components cache their t() strings per mount.
  return <Fragment key={key}>{children}</Fragment>
}
