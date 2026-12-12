/**
 * Generates and validates the decision records: `docs/README.md`, the generated blocks in the
 * root and scoped `AGENTS.md` files, ADR frontmatter and headings, merged summaries, `ADR(slug)`
 * anchors, doc paths named in source, relative links in Markdown, and evidence coverage. It formats
 * docs/ and its outputs with Prettier, and holds the ADRs and outputs to that. The rules are in the
 * bootstrap ADR, docs/decisions/2026-10-12-decision-records.md.
 *
 *   node scripts/docs-check.ts               validate; fail on errors, including stale outputs
 *   node scripts/docs-check.ts --write       format docs/, regenerate the outputs, then validate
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
import { formatDocs } from './docs-check/format.ts'
import { linkResolver } from './docs-check/links.ts'
import { applyOutputs, formatOutputs, planOutputs } from './docs-check/outputs.ts'
import { checkMarkdownLinks, scanSource } from './docs-check/scan.ts'
import { loadTags } from './docs-check/tags.ts'
import { baseOption, parseCommandLine, REPO_ROOT } from './shared/cli.ts'
import { Findings } from './shared/findings.ts'
import type { BaseOptions } from './shared/git.ts'

export interface Result {
  findings: Findings
  written: string[]
  removed: string[]
}

/** Without a `base`, nothing is compared with merged history. */
export interface Options extends BaseOptions {
  write?: boolean
}

export async function docsCheck(
  root: string,
  { write = false, base, requireBase = false }: Options = {},
): Promise<Result> {
  const found = new Findings()

  let ws = new Workspace(root)
  const formatted = await formatDocs(ws, write, found)
  if (formatted.length > 0) ws = new Workspace(root)
  // An unformatted doc says nothing about the outputs, so it doesn't hold them back below.
  const formatErrors = found.errors.length
  const tags = loadTags(ws, found)
  const adrs = parseAdrs(ws, tags, found)
  const bySlug = indexAdrs(adrs, found)

  const unresolved = (message: string) =>
    requireBase ? found.error(undefined, message) : found.warning(undefined, message)
  const merged = base ? readMerged(root, base, unresolved) : null
  if (merged) checkMergedSummaries(root, merged, bySlug, found)

  const plan = planOutputs(ws, adrs, tags, bySlug, found)
  await formatOutputs(ws, plan, found)
  // Outputs rendered from invalid inputs could leave an ADR out, so none is written or removed.
  // The checks below validate the files as written, links into the outputs included.
  const { written, removed } =
    found.errors.length === formatErrors
      ? applyOutputs(ws, plan, write, found)
      : { written: [], removed: [] }
  if (written.length > 0 || removed.length > 0) ws = new Workspace(root)

  const resolve = linkResolver(ws)
  const evidenceLinks = checkMarkdownLinks(ws, resolve, found)
  const anchored = scanSource(ws, bySlug, resolve, merged, found)
  checkEvidence(ws.files, evidenceLinks, found)
  checkReachability(adrs, anchored, found)
  checkSectionSizes(adrs, tags, found)

  return { findings: found, written: [...formatted, ...written].sort(), removed }
}

function printResult({ findings, written, removed }: Result, strict = false): void {
  for (const file of written) console.log(`docs-check: wrote ${file}`)
  for (const file of removed) console.log(`docs-check: removed ${file}`)
  findings.print(strict)
  if (findings.failed(strict)) process.exitCode = 1
  else console.log('docs-check: ok')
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
    await docsCheck(REPO_ROOT, {
      write: values.write,
      ...baseOption(values.base, usage),
    }),
    values.strict,
  )
}
