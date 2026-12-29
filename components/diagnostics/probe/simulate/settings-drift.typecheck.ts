// Not a runtime test (no .test.ts): `pnpm typecheck` validates it. The paths are derived again here,
// so a value the capture holds and the comparison doesn't name fails to compile, whatever the
// record's own type has come to allow.
import type { ProbeCapturePayload } from '@/lib/db'

import type { NamedLeaf } from './settings-drift'

type PathOf<T> = {
  [K in keyof T & string]-?: T[K] extends object ? Under<K, PathOf<T[K]>> : K
}[keyof T & string]
type Under<K extends string, P> = P extends string ? `${K}.${P}` : never

type CapturedLeaf = PathOf<ProbeCapturePayload['params']>
type Unnamed = Exclude<CapturedLeaf, NamedLeaf>
type Stray = Exclude<NamedLeaf, CapturedLeaf>

export const _everyLeafIsNamed: [Unnamed] extends [never]
  ? true
  : ['a captured value the comparison leaves out', Unnamed] = true

export const _everyNameIsALeaf: [Stray] extends [never]
  ? true
  : ['a name for no captured value', Stray] = true
