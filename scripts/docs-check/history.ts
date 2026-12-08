import path from 'node:path'
import { findMergeBase, lsTree, readBlobs } from '../shared/git.ts'
import { isMigration, MIGRATIONS_DIR } from '../shared/migrations.ts'
import type { Problem } from '../shared/report.ts'
import type { Adr } from './adr.ts'
import { DECISIONS_DIR, FILENAME } from './constants.ts'
import { oneLine, readFrontmatter } from './frontmatter.ts'

/** What was already merged: the ADRs and migrations at HEAD's merge-base with `base`. */
export interface Merged {
  base: string
  mergeBase: string
  adrs: string[]
  migrations: Set<string>
}

export function readMerged(
  root: string,
  base: string,
  report: (message: string) => void,
): Merged | null {
  const mergeBase = findMergeBase(root, base, 'merged summaries and new migrations', report)
  if (!mergeBase) return null
  const files = lsTree(root, mergeBase, DECISIONS_DIR, MIGRATIONS_DIR)
  return {
    base,
    mergeBase,
    adrs: files.filter((f) => f.startsWith(DECISIONS_DIR) && f.endsWith('.md')),
    migrations: new Set(files.filter(isMigration)),
  }
}

/**
 * A merged ADR's summary is its ruling: it never changes, and its slug never disappears. Compares
 * against the merge-base, reading only the frontmatter there, so history is never held to today's
 * tags or headings.
 */
export function checkMergedSummaries(
  root: string,
  { mergeBase, adrs }: Merged,
  bySlug: Map<string, Adr>,
  errors: Problem[],
): void {
  const named = adrs.flatMap((file) => {
    const match = FILENAME.exec(path.posix.basename(file))
    return match ? [{ file, slug: match[4] }] : []
  })
  const texts = readBlobs(
    root,
    named.map(({ file }) => `${mergeBase}:${file}`),
  )
  named.forEach(({ file, slug }, i) => {
    const summary = mergedSummary(texts[i])
    if (summary === null) return
    const current = bySlug.get(slug)
    if (!current) {
      errors.push({
        file,
        message: `merged ADR ${slug} was removed or renamed; restore it, and retire it with active: false instead`,
      })
    } else if (current.summary && current.summary !== summary) {
      errors.push({
        file: current.path,
        message: `the summary of a merged ADR is its ruling and must stay "${summary}"; restore it, and supersede the ADR to change the ruling`,
      })
    }
  })
}

/** The summary in a merged ADR's frontmatter, or null when there is none to hold it to. */
function mergedSummary(text: string): string | null {
  const { summary } = readFrontmatter(text).front
  return typeof summary === 'string' && summary.trim() ? oneLine(summary) : null
}
