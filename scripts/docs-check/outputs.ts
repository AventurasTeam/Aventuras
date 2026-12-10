import { unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { isListed, type Adr } from './adr.ts'
import {
  AGENTS,
  AGENTS_BLOCK_MAX_LINES,
  BEGIN_MARKER,
  END_MARKER,
  README,
  REGENERATE,
} from './constants.ts'
import type { Workspace } from './files.ts'
import type { Findings } from './findings.ts'
import { renderAgentsBlock, renderReadme, renderScopeBlock, spliceBlock } from './render.ts'

/** Each generated file's intended content (null when it can't be rendered), and files to delete. */
interface OutputPlan {
  outputs: [file: string, content: string | null][]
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
  const plan: OutputPlan = {
    outputs: [
      [README, renderReadme(adrs, tags, bySlug)],
      [AGENTS, rootAgents(ws, adrs, found)],
    ],
    removals: [],
  }
  // An AGENTS.md that no ADR scopes any more still carries the markers, so it is found here.
  const withMarkers = ws.files
    .filter(
      (f) => f !== AGENTS && path.posix.basename(f) === AGENTS && ws.read(f).includes(BEGIN_MARKER),
    )
    .map((f) => path.posix.dirname(f))
  for (const dir of [...new Set(scoped.keys()).union(new Set(withMarkers))].sort()) {
    planScopedAgents(ws, dir, scoped.get(dir), bySlug, plan, found)
  }
  return plan
}

function rootAgents(ws: Workspace, adrs: Adr[], found: Findings): string | null {
  const block = renderAgentsBlock(adrs)
  const blockLines = block.split('\n').length - 2
  if (blockLines > AGENTS_BLOCK_MAX_LINES) {
    found.error(
      AGENTS,
      `the generated block is ${blockLines} lines, over the budget of ${AGENTS_BLOCK_MAX_LINES}; set cross-cutting: false on decisions not every change needs`,
    )
  }
  const current = ws.readIfExists(AGENTS)
  if (current === null) {
    found.error(AGENTS, `missing; create it with the ${BEGIN_MARKER} and ${END_MARKER} lines`)
    return null
  }
  return spliceBlock(current, block, AGENTS, false, found)
}

/** The AGENTS.md in `dir`: its block for `entries`, or, with none, the file without its block. */
function planScopedAgents(
  ws: Workspace,
  dir: string,
  entries: Adr[] | undefined,
  bySlug: Map<string, Adr>,
  plan: OutputPlan,
  found: Findings,
): void {
  const file = `${dir}/${AGENTS}`
  const current = ws.readIfExists(file)
  const heading = `# \`${dir}\``
  if (entries) {
    const block = renderScopeBlock(dir, entries, bySlug)
    plan.outputs.push([
      file,
      current === null
        ? `${heading}\n\n${block}\n`
        : spliceBlock(current, block, file, true, found),
    ])
    return
  }
  if (current === null) return
  const rest = spliceBlock(current, null, file, false, found)
  if (rest === null) return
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
    if (content === null || ws.readIfExists(file) === content) continue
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
