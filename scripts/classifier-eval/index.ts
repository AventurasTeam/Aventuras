import { refsResolve, toldInThirdPerson } from './checks'
import type { EvalWindow } from './fixture'
import { ambush } from './windows/ambush'
import { crowd } from './windows/crowd'
import { defection } from './windows/defection'
import { direction } from './windows/direction'
import { learning } from './windows/learning'
import { namedrops } from './windows/namedrops'
import { recounted } from './windows/recounted'
import { reveal } from './windows/reveal'
import { switchWindow } from './windows/switch'

export type { Check, EvalWindow } from './fixture'
export { renderWindow } from './render'

// The evaluation set the classifier prompt is tuned against (testing.md → Real-provider checks).
// Run it with PROBE_EVAL on the parse probe. Each window also scores placeholder use against its
// own rows, and its happenings' descriptions for the third person.
export const EVAL_WINDOWS: readonly EvalWindow[] = [
  ambush,
  recounted,
  reveal,
  defection,
  learning,
  namedrops,
  direction,
  switchWindow,
  crowd,
].map((w) => ({ ...w, checks: [...w.checks, refsResolve(w), toldInThirdPerson()] }))
