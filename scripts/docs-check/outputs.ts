import { unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Invalid, type Findings } from '../shared/findings.ts'
import { isListed, type Adr } from './adr.ts'
import {
  AGENTS,
  AGENTS_BLOCK_MAX_ENTRIES,
  BEGIN_MARKER,
  END_MARKER,
  README,
  REGENERATE,
} from './constants.ts'
import type { Workspace } from './files.ts'
import { tryFormat } from './format.ts'
import { renderAgentsBlock, renderReadme, renderScopeBlock, spliceBlock } from './render.ts'

/** Each generated file's intended content, and files to delete. */
interface OutputPlan {
  outputs: [file: string, content: string][]
  removals: string[]
}

/** The listed ADRs scoped to each directory; reports scopes that are not directories. */
function scopeAdrs(ws: Workspace, adrs: Adr[], found: Findings): Map<string, Adr[]> {
  const { dirs } = ws.index
  const scoped = new Map<string, Adr[]>()
  for (const adr of adrs) {
    for (const dir of adr.scope) {
      if (!dirs.has(dir)) {
        found.error(adr.path, `scope ${dir} is not a directory in the repository; update scope`)
      } else if (isListed(adr)) {
        scoped.set(dir, [...(scoped.get(dir) ?? []), adr])
      }
    }
  }
  return scoped
}

export function planOutputs(
  ws: Workspace,
  adrs: Adr[],
  tags: Map<string, string>,
  bySlug: Map<string, Adr>,
  found: Findings,
): OutputPlan {
  const scoped = scopeAdrs(ws, adrs, found)
  const plan: OutputPlan = { outputs: [[README, renderReadme(adrs, tags, bySlug)]], removals: [] }
  const root = found.recover(AGENTS, () => rootAgents(ws, adrs, found), null)
  if (root !== null) plan.outputs.push([AGENTS, root])
  // An AGENTS.md that no ADR scopes any more still carries the markers, so it is found here.
  const withMarkers = ws.files
    .filter(
      (f) => f !== AGENTS && path.posix.basename(f) === AGENTS && ws.read(f).includes(BEGIN_MARKER),
    )
    .map((f) => path.posix.dirname(f))
  for (const dir of [...new Set(scoped.keys()).union(new Set(withMarkers))].sort()) {
    const file = `${dir}/${AGENTS}`
    found.recover(
      file,
      () => planScopedAgents(ws, file, dir, scoped.get(dir), bySlug, plan),
      undefined,
    )
  }
  return plan
}

function rootAgents(ws: Workspace, adrs: Adr[], found: Findings): string {
  const entries = adrs.filter((a) => a.state === 'active' && a.crossCutting).length
  if (entries > AGENTS_BLOCK_MAX_ENTRIES) {
    found.error(
      AGENTS,
      `the generated block lists ${entries} decisions, over the budget of ${AGENTS_BLOCK_MAX_ENTRIES}; set cross-cutting: false on decisions not every change needs`,
    )
  }
  const current = ws.readIfExists(AGENTS)
  if (current === null) {
    throw new Invalid(`missing; create it with the ${BEGIN_MARKER} and ${END_MARKER} lines`)
  }
  return spliceBlock(current, renderAgentsBlock(adrs), false)
}

/** Formats each planned output as Prettier would at its path, and reports and drops one it cannot. */
export async function formatOutputs(
  ws: Workspace,
  plan: OutputPlan,
  found: Findings,
): Promise<void> {
  const results = await Promise.all(
    plan.outputs.map(([file, content]) => tryFormat(ws.root, file, content)),
  )
  plan.outputs = plan.outputs.flatMap(([file], i) => {
    const result = results[i]
    if ('failure' in result) {
      found.error(file, result.failure)
      return []
    }
    return [[file, result.formatted] as [string, string]]
  })
}

/** The AGENTS.md in `dir`: its block for `entries`, or, with none, the file without its block. */
function planScopedAgents(
  ws: Workspace,
  file: string,
  dir: string,
  entries: Adr[] | undefined,
  bySlug: Map<string, Adr>,
  plan: OutputPlan,
): void {
  const current = ws.readIfExists(file)
  const heading = `# \`${dir}\``
  if (entries) {
    const block = renderScopeBlock(dir, entries, bySlug)
    plan.outputs.push([
      file,
      current === null ? `${heading}\n\n${block}\n` : spliceBlock(current, block, true),
    ])
    return
  }
  if (current === null) return
  const rest = spliceBlock(current, null, false)
  // Only what --write itself created is deleted; any hand-written text keeps the file.
  if (rest.trim() === heading || rest.trim() === '') plan.removals.push(file)
  else plan.outputs.push([file, rest])
}

/** Writes and removes what `plan` says with `write`, and reports each stale file without it. */
export function applyOutputs(
  ws: Workspace,
  plan: OutputPlan,
  write: boolean,
  found: Findings,
): { written: string[]; removed: string[] } {
  const written: string[] = []
  const removed: string[] = []
  for (const [file, content] of plan.outputs) {
    if (ws.readIfExists(file) === content) continue
    if (write) {
      writeFileSync(path.join(ws.root, file), content)
      written.push(file)
    } else {
      found.error(file, `stale or was edited by hand; ${REGENERATE}`)
    }
  }
  for (const file of plan.removals) {
    if (write) {
      unlinkSync(path.join(ws.root, file))
      removed.push(file)
    } else {
      found.error(file, `holds only a generated block that no ADR scopes any more; ${REGENERATE}`)
    }
  }
  return { written, removed }
}
