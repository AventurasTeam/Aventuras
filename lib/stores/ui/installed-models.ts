import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { deepEqual } from '@/lib/deep-equal'
import type { InstalledModelInfo } from '@/lib/embedder'

export type InstalledModelsState =
  | { status: 'loading' }
  | { status: 'ready'; models: readonly InstalledModelInfo[] }
  | { status: 'error'; message: string }

/** Refresh tokens: the newest begun, and the newest landed (settled or failed while newest). */
export type InstalledModelsRefreshes = { newest: number; landed: number }

const INITIAL: InstalledModelsState = { status: 'loading' }

const store = createStore<InstalledModelsState>()(() => INITIAL)

// Never rewound, even by __reset: a refresh begun before a reset must not land after it.
const refreshes = createStore<InstalledModelsRefreshes>()(() => ({ newest: 0, landed: 0 }))

const isNewest = (token: number): boolean => token === refreshes.getState().newest

// Called after the state write, so a landing's subscribers read the state it landed.
const land = (token: number): void => refreshes.setState({ landed: token })

export const installedModelsStore = {
  useInstalledModels: <T>(selector: (s: InstalledModelsState) => T): T => useStore(store, selector),
  getState: (): InstalledModelsState => store.getState(),
  /** Ticks on every landing, including one whose unchanged outcome kept the state. */
  useRefreshes: (): InstalledModelsRefreshes => useStore(refreshes),
  getRefreshes: (): InstalledModelsRefreshes => refreshes.getState(),
  /** Starts a refresh; returns its token. The current state stays until a newest token settles. */
  beginRefresh: (): number => {
    const newest = refreshes.getState().newest + 1
    refreshes.setState({ newest })
    return newest
  },
  /** False once a later refresh or a reset has begun: that token's listing can no longer land. */
  isNewestRefresh: isNewest,
  /**
   * Ignored unless `token` is the newest begun: a late, older listing never wins. An equal
   * listing keeps the current state, so subscribers keyed on it don't re-run.
   */
  settleRefresh: (token: number, models: readonly InstalledModelInfo[]): void => {
    if (!isNewest(token)) return
    const current = store.getState()
    if (!(current.status === 'ready' && deepEqual(current.models, models))) {
      store.setState({ status: 'ready', models }, true)
    }
    land(token)
  },
  /** Ignored unless `token` is the newest begun. A failure never reads as an empty list. */
  failRefresh: (token: number, message: string): void => {
    if (!isNewest(token)) return
    const current = store.getState()
    if (!(current.status === 'error' && current.message === message)) {
      store.setState({ status: 'error', message }, true)
    }
    land(token)
  },
  __reset: (): void => {
    refreshes.setState((r) => ({ newest: r.newest + 1 }))
    store.setState(INITIAL, true)
  },
}
