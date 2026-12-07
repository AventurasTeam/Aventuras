import { resolve } from 'node:path'

// A stage clears and refills a model folder; a persist commits meta.json into it. Run together, the
// stage could delete the install the persist just committed, so each claims the folder first.
const claimed = new Set<string>()

/** Claims `dir` for one writer: returns its release, or null when another writer holds it. */
export function claimFolder(dir: string): (() => void) | null {
  const key = resolve(dir)
  if (claimed.has(key)) return null
  claimed.add(key)
  return () => {
    claimed.delete(key)
  }
}
