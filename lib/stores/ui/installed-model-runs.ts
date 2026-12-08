import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import type { EmbedderTestResult, ExecutionProviderName } from '@/lib/embedder'

/**
 * A row's provider change. A saved pick shows until a listing at or past its `refresh` token (the
 * scan begun after the write) lands; a refused one shows its error.
 */
export type EpChange =
  | { status: 'testing'; ep: ExecutionProviderName }
  | { status: 'saved'; ep: ExecutionProviderName; refresh: number }
  | { status: 'refused'; message: string }

export type SettledEpChange = Exclude<EpChange, { status: 'testing' }>

export type TestRun = { status: 'running' } | { status: 'done'; result: EmbedderTestResult }

/**
 * By model folder. A change's or a Test's call outlives the rows (a failed listing) and the panel
 * (App Settings closed), so the state lives here.
 */
type InstalledModelRunsState = {
  epChanges: Readonly<Record<string, EpChange>>
  testRuns: Readonly<Record<string, TestRun>>
}

type Listing = readonly { dirName: string }[]

const INITIAL: InstalledModelRunsState = { epChanges: {}, testRuns: {} }

const store = createStore<InstalledModelRunsState>()(() => INITIAL)

// Own keys only: a folder name can't reach Object.prototype's members.
function entryOf<T>(entries: Readonly<Record<string, T>>, dirName: string): T | undefined {
  return Object.hasOwn(entries, dirName) ? entries[dirName] : undefined
}

function isListed(dirName: string, installed: Listing): boolean {
  return installed.some((m) => m.dirName === dirName)
}

// Unchanged input comes back as is.
function keepWhere<T>(
  entries: Readonly<Record<string, T>>,
  keep: (dirName: string, entry: T) => boolean,
): Readonly<Record<string, T>> {
  const kept = Object.entries(entries).filter(([dirName, entry]) => keep(dirName, entry))
  return kept.length === Object.keys(entries).length ? entries : Object.fromEntries(kept)
}

export const installedModelRunsStore = {
  useEpChange: (dirName: string): EpChange | undefined =>
    useStore(store, (s) => entryOf(s.epChanges, dirName)),
  useTestRun: (dirName: string): TestRun | undefined =>
    useStore(store, (s) => entryOf(s.testRuns, dirName)),
  getState: (): InstalledModelRunsState => store.getState(),
  /** Puts the folder's change under test; its settle skips a change since dropped or replaced. */
  startEpChange: (dirName: string, ep: ExecutionProviderName) => {
    const testing: EpChange = { status: 'testing', ep }
    store.setState((s) => ({ epChanges: { ...s.epChanges, [dirName]: testing } }))
    return (settled: SettledEpChange): void =>
      store.setState((s) =>
        entryOf(s.epChanges, dirName) === testing
          ? { epChanges: { ...s.epChanges, [dirName]: settled } }
          : s,
      )
  },
  /** Starts the folder's Test; the returned settle writes only onto that run. */
  startTest: (dirName: string) => {
    const running: TestRun = { status: 'running' }
    store.setState((s) => ({ testRuns: { ...s.testRuns, [dirName]: running } }))
    return (result: EmbedderTestResult): void =>
      store.setState((s) =>
        entryOf(s.testRuns, dirName) === running
          ? { testRuns: { ...s.testRuns, [dirName]: { status: 'done', result } } }
          : s,
      )
  },
  /** As refresh `landed` lands: drops entries of unlisted folders and each saved pick it confirms. */
  keepListed: (installed: Listing, landed: number): void =>
    store.setState((s) => {
      // A saved pick goes once its post-write scan, or a later one, lands: an earlier scan may
      // predate the write.
      const epChanges = keepWhere(
        s.epChanges,
        (dirName, change) =>
          !(change.status === 'saved' && change.refresh <= landed) && isListed(dirName, installed),
      )
      const testRuns = keepWhere(s.testRuns, (dirName) => isListed(dirName, installed))
      return epChanges === s.epChanges && testRuns === s.testRuns ? s : { epChanges, testRuns }
    }),
  __reset: (): void => store.setState(INITIAL, true),
}

export type { InstalledModelRunsState }
