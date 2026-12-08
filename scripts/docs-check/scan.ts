import { grepFiles } from '../shared/git.ts'
import { isMigration } from '../shared/migrations.ts'
import type { Problem } from '../shared/report.ts'
import { anchorProblem, type Adr } from './adr.ts'
import { DECISIONS_DIR, EVIDENCE_DIR } from './constants.ts'
import type { Workspace } from './files.ts'
import type { Merged } from './history.ts'
import type { Resolve } from './links.ts'
import { markdownLinks } from './markdown.ts'

const ANCHOR = /\bADR\(([^)\n]*)\)/g
const DOC_PATH = /(?<![\w./-])docs\/[\w./-]*?\.md(?![\w-])(?:#[\w-]+)?/g

// docs-check's own code and tests name anchors and doc paths as examples, which exist only in
// the repos the tests build.
function isSkipped(file: string): boolean {
  return file.startsWith('scripts/docs-check')
}

/** Reports broken links in Markdown files, and returns the evidence ADRs link to. */
export function checkMarkdownLinks(ws: Workspace, resolve: Resolve, errors: Problem[]): string[] {
  const evidenceLinks: string[] = []
  for (const file of ws.files.filter((f) => f.endsWith('.md'))) {
    const isAdr = file.startsWith(DECISIONS_DIR)
    for (const href of markdownLinks(ws.markdown(file))) {
      const link = resolve(file, href)
      if (link === null) continue
      if (link.error) errors.push({ file, message: link.error })
      else if (isAdr && link.target.startsWith(EVIDENCE_DIR)) evidenceLinks.push(link.target)
    }
  }
  return evidenceLinks
}

/**
 * Checks `ADR(slug)` anchors and doc paths in every text file outside the docs, and returns the
 * slugs anchored. With `merged`, a migration not yet merged may name neither.
 */
export function scanSource(
  ws: Workspace,
  bySlug: Map<string, Adr>,
  resolve: Resolve,
  merged: Merged | null,
  errors: Problem[],
): Set<string> {
  const anchored = new Set<string>()
  const candidates = new Set(grepFiles(ws.root, 'ADR(', 'docs/'))
  for (const file of ws.files) {
    if (!candidates.has(file) || file.startsWith('docs/') || file.endsWith('.md')) continue
    if (isSkipped(file)) continue
    const lines = ws.read(file).split('\n')
    if (merged && isMigration(file)) {
      if (!merged.migrations.has(file)) checkNewMigration(file, lines, merged.base, errors)
      continue
    }
    lines.forEach((line, i) => {
      for (const [, raw] of line.matchAll(ANCHOR)) {
        anchored.add(raw.trim())
        const problem = anchorProblem(raw.trim(), bySlug)
        if (problem) errors.push({ file, line: i + 1, message: problem })
      }
      for (const [ref] of line.matchAll(DOC_PATH)) {
        const link = resolve('', ref)
        if (link?.error) {
          errors.push({
            file,
            line: i + 1,
            message: `${link.error}; point it at the current doc or ADR`,
          })
        }
      }
    })
  }
  return anchored
}

function checkNewMigration(file: string, lines: string[], base: string, errors: Problem[]): void {
  lines.forEach((line, i) => {
    for (const [ref] of [...line.matchAll(ANCHOR), ...line.matchAll(DOC_PATH)]) {
      errors.push({
        file,
        line: i + 1,
        message: `${ref}: a migration can't change once it's in master, so it can't name an ADR or a doc that may move; explain it in a short comment and link to the migration from the ADR (if this migration is already in master, fetch ${base})`,
      })
    }
  })
}
