/**
 * Generates and validates the decision records: `docs/README.md`, the generated blocks in the
 * root and scoped `AGENTS.md` files, ADR frontmatter and headings, merged summaries, `ADR(slug)`
 * anchors, doc paths named in source, relative links in Markdown, and evidence coverage. The rules
 * are in the bootstrap ADR, docs/decisions/2026-10-12-decision-records.md.
 *
 *   node scripts/docs-check.ts               validate; fail on errors, including stale outputs
 *   node scripts/docs-check.ts --write       regenerate the outputs, then validate
 *   node scripts/docs-check.ts --strict      validate; warnings fail too and print as errors (CI)
 *   node scripts/docs-check.ts --base <ref>  compare merged summaries with <ref> (origin/master), and
 *                                            hold migrations not yet there to the no-references rule
 *
 * A base git cannot resolve fails the run when given with --base, and warns when it is the default.
 */
import { indexAdrs, parseAdrs } from './docs-check/adr.ts'
import { Workspace } from './docs-check/files.ts'
import { checkEvidence, checkReachability, checkSectionSizes } from './docs-check/health.ts'
import { checkMergedSummaries, readMerged } from './docs-check/history.ts'
import { linkResolver } from './docs-check/links.ts'
import { applyOutputs, planOutputs } from './docs-check/outputs.ts'
import { checkMarkdownLinks, scanSource } from './docs-check/scan.ts'
import { loadTags } from './docs-check/tags.ts'
import { baseOption, parseCommandLine, REPO_ROOT } from './shared/cli.ts'
import type { BaseOptions } from './shared/git.ts'
import { report, type Problem } from './shared/report.ts'

export interface Result {
  ok: boolean
  errors: Problem[]
  warnings: Problem[]
  /** Warnings that fail nothing, even under --strict. */
  notices: Problem[]
  written: string[]
  removed: string[]
}

/** Without a `base`, nothing is compared with merged history. */
export interface Options extends BaseOptions {
  write?: boolean
  strict?: boolean
}

export function docsCheck(
  root: string,
  { write = false, strict = false, base, requireBase = false }: Options = {},
): Result {
  const errors: Problem[] = []
  const warnings: Problem[] = []
  const notices: Problem[] = []

  let ws = new Workspace(root)
  const tags = loadTags(ws, errors)
  const adrs = parseAdrs(ws, tags, errors, notices)
  const bySlug = indexAdrs(adrs, errors)

  const unresolved = requireBase ? errors : warnings
  const merged = base ? readMerged(root, base, (message) => unresolved.push({ message })) : null
  if (merged) checkMergedSummaries(root, merged, bySlug, errors)

  const plan = planOutputs(ws, adrs, tags, bySlug, errors)
  // Outputs rendered from invalid inputs could leave an ADR out, so none is written or removed.
  // The checks below validate the files as written, links into the outputs included.
  const { written, removed } =
    errors.length === 0 ? applyOutputs(ws, plan, write, errors) : { written: [], removed: [] }
  if (written.length > 0 || removed.length > 0) ws = new Workspace(root)

  const resolve = linkResolver(ws)
  const evidenceLinks = checkMarkdownLinks(ws, resolve, errors)
  const anchored = scanSource(ws, bySlug, resolve, merged, errors)
  checkEvidence(ws.files, evidenceLinks, warnings)
  checkReachability(adrs, anchored, warnings, notices)
  checkSectionSizes(adrs, tags, notices)

  return {
    ok: errors.length === 0 && (!strict || warnings.length === 0),
    errors,
    warnings,
    notices,
    written,
    removed,
  }
}

function printResult(result: Result, strict = false): void {
  for (const file of result.written) console.log(`docs-check: wrote ${file}`)
  for (const file of result.removed) console.log(`docs-check: removed ${file}`)
  for (const problem of result.errors) report('error', problem)
  for (const problem of result.warnings) report(strict ? 'error' : 'warning', problem)
  for (const problem of result.notices) report('notice', problem)
  if (result.ok) console.log('docs-check: ok')
  else process.exitCode = 1
}

if (import.meta.main) {
  const { values, usage } = parseCommandLine(
    'docs-check',
    'docs-check [--write] [--strict] [--base <ref>]',
    {
      options: {
        write: { type: 'boolean' },
        strict: { type: 'boolean' },
        base: { type: 'string' },
      },
    },
  )
  printResult(
    docsCheck(REPO_ROOT, {
      write: values.write,
      strict: values.strict,
      ...baseOption(values.base, usage),
    }),
    values.strict,
  )
}
