import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { deepEqual } from '@/lib/deep-equal'
import type { InstalledModelInfo } from '@/lib/embedder'

export type InstalledModelsState =
  | { status: 'loading' }
  | { status: 'ready'; models: InstalledModelInfo[] }
  | { status: 'error'; message: string }

const INITIAL: InstalledModelsState = { status: 'loading' }

const store = createStore<InstalledModelsState>()(() => INITIAL)

// Never rewound, even by __reset: a refresh begun before a reset must not land after it.
let newestToken = 0

export const installedModelsStore = {
  useInstalledModels: <T>(selector: (s: InstalledModelsState) => T): T => useStore(store, selector),
  getState: (): InstalledModelsState => store.getState(),
  /** Starts a refresh; returns its token. The current state stays until a newest token settles. */
  beginRefresh: (): number => {
    newestToken += 1
    return newestToken
  },
  /** False once a later refresh or a reset has begun: that token's listing can no longer land. */
  isNewestRefresh: (token: number): boolean => token === newestToken,
  /**
   * Ignored unless `token` is the newest begun: a late, older listing never wins. An equal
   * listing keeps the current state, so subscribers keyed on it don't re-run.
   */
  settleRefresh: (token: number, models: InstalledModelInfo[]): void => {
    if (token !== newestToken) return
    const current = store.getState()
    if (current.status === 'ready' && deepEqual(current.models, models)) return
    store.setState({ status: 'ready', models }, true)
  },
  /** Ignored unless `token` is the newest begun. A failure never reads as an empty list. */
  failRefresh: (token: number, message: string): void => {
    if (token !== newestToken) return
    const current = store.getState()
    if (current.status === 'error' && current.message === message) return
    store.setState({ status: 'error', message }, true)
  },
  __reset: (): void => {
    newestToken += 1
    store.setState(INITIAL, true)
  },
}
