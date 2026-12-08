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
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Lexer, marked, type Token, type Tokens } from 'marked'
import { parse as parseYaml } from 'yaml'
import { baseOption, parseCommandLine, REPO_ROOT } from './shared/cli.ts'
import {
  findMergeBase,
  grepFiles,
  listFiles,
  lsTree,
  readBlobs,
  type BaseOptions,
} from './shared/git.ts'
import { isMigration, MIGRATIONS_DIR } from './shared/migrations.ts'
import { report, type Problem } from './shared/report.ts'

export const AGENTS_BLOCK_MAX_LINES = 40

const DECISIONS_DIR = 'docs/decisions/'
const EVIDENCE_DIR = 'docs/evidence/'
const README = 'docs/README.md'
const AGENTS = 'AGENTS.md'
const TAGS_FILE = 'docs/decision-tags.yml'
const BEGIN_MARKER = '<!-- BEGIN GENERATED: decisions -->'
const END_MARKER = '<!-- END GENERATED: decisions -->'
// A summary should fit one 120-column line of the generated list after its `- `; a second,
// indented line is fine. Past two it draws a notice, and past the maximum it is a paragraph.
const SUMMARY_AIM = 118
const SUMMARY_WARN = 236
const SUMMARY_MAX = 512
// Past this many entries a tag's section is too long to scan; its tag should be split.
const SECTION_MAX = 20
const REGENERATE = 'run `npm run docs:gen` and commit the result'

const FRONTMATTER_KEYS = ['summary', 'tags', 'scope', 'cross-cutting', 'active', 'superseded-by']
const REQUIRED_HEADINGS = [
  'Context and Problem Statement',
  'Considered Options',
  'Decision Outcome',
  'Consequences',
]

// Both name anchors and doc paths as examples, which exist only in the repos the tests build.
const SCAN_SKIP = new Set(['scripts/docs-check.ts', 'scripts/docs-check.test.ts'])

const FILENAME = /^(\d{4})-(\d{2})-(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ANCHOR = /\bADR\(([^)\n]*)\)/g
const DOC_PATH = /(?<![\w./-])docs\/[\w./-]*?\.md(?![\w-])(?:#[\w-]+)?/g
const HTML_ID = /<a\s(?:[^>]*\s)?(?:id|name)="([^"]+)"/g
const GLOB = /[*?[\]{}!\\]/

type YamlMap = Record<string, unknown>

type State = 'active' | 'deprecated' | 'superseded' | 'retired'

interface Adr {
  path: string
  slug: string
  summary: string
  tags: string[]
  scope: string[]
  crossCutting: boolean
  supersededBy: string | undefined
  state: State
}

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

interface FileIndex {
  files: Set<string>
  dirs: Set<string>
}

/** The repository as one run sees it: its files, each read and lexed at most once. */
export class Workspace {
  readonly root: string
  readonly files: string[]
  #texts = new Map<string, string>()
  #markdown = new Map<string, Token[]>()
  #index: FileIndex | undefined

  constructor(root: string) {
    this.root = root
    this.files = listFiles(root)
  }

  get index(): FileIndex {
    return (this.#index ??= indexFiles(this.files))
  }

  read(file: string): string {
    let text = this.#texts.get(file)
    if (text === undefined) {
      text = readFileSync(path.join(this.root, file), 'utf8')
      this.#texts.set(file, text)
    }
    return text
  }

  /** The Markdown body of `file`, after any frontmatter. */
  markdown(file: string): Token[] {
    let tokens = this.#markdown.get(file)
    if (tokens === undefined) {
      tokens = Lexer.lex(splitFrontmatter(this.read(file)).body)
      this.#markdown.set(file, tokens)
    }
    return tokens
  }

  readIfExists(file: string): string | null {
    return this.#texts.has(file) || existsSync(path.join(this.root, file)) ? this.read(file) : null
  }
}

function indexFiles(files: string[]): FileIndex {
  const dirs = new Set([''])
  for (const file of files) {
    for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1))
      dirs.add(file.slice(0, i))
  }
  return { files: new Set(files), dirs }
}

/** The tag vocabulary, in file order: tag to one-line description. */
function loadTags(ws: Workspace, errors: Problem[]): Map<string, string> {
  const tags = new Map<string, string>()
  if (!ws.files.includes(TAGS_FILE)) {
    errors.push({
      file: TAGS_FILE,
      message: 'missing; create it as a map of tag to one-line description',
    })
    return tags
  }
  const data = parseYamlMap(ws.read(TAGS_FILE), 'a map of tag to one-line description')
  if (typeof data === 'string') {
    errors.push({ file: TAGS_FILE, message: data })
    return tags
  }
  for (const [tag, description] of Object.entries(data)) {
    if (!SLUG.test(tag))
      errors.push({ file: TAGS_FILE, message: `tag "${tag}" must be lowercase kebab-case` })
    if (typeof description !== 'string' || !description.trim()) {
      errors.push({ file: TAGS_FILE, message: `tag "${tag}" needs a one-line description` })
    }
    tags.set(tag, typeof description === 'string' ? oneLine(description) : '')
  }
  return tags
}

type Fail = (message: string) => void

/** Every ADR under docs/decisions/ that has a valid name, in filename order. */
function parseAdrs(
  ws: Workspace,
  tags: Map<string, string>,
  errors: Problem[],
  notices: Problem[],
): Adr[] {
  return ws.files
    .filter((f) => f.startsWith(DECISIONS_DIR) && f.endsWith('.md'))
    .map((f) => parseAdr(f, ws.read(f), ws.markdown(f), tags, errors, notices))
    .filter((a): a is Adr => a !== null)
    .sort(byFilename)
}

function parseAdr(
  file: string,
  text: string,
  tokens: Token[],
  vocabulary: Map<string, string>,
  errors: Problem[],
  notices: Problem[],
): Adr | null {
  const slug = parseFilename(file, errors)
  if (slug === null) return null
  const fail: Fail = (message) => errors.push({ file, message })

  const { front, problem } = readFrontmatter(text)
  if (problem) fail(problem)
  for (const key of Object.keys(front)) {
    if (!FRONTMATTER_KEYS.includes(key)) {
      fail(`unknown frontmatter key "${key}"; allowed: ${FRONTMATTER_KEYS.join(', ')}`)
    }
  }
  const summary = parseSummary(front.summary, fail, (notice) =>
    notices.push({ file, message: notice }),
  )
  const tags = parseTags(front.tags, vocabulary, fail)
  const scope = parseScope(front.scope, fail)
  const crossCutting = parseBoolean(front['cross-cutting'], 'cross-cutting', false, fail)
  const supersededBy = parseSuccessor(front['superseded-by'], fail)
  const active = parseBoolean(front.active, 'active', supersededBy === undefined, fail)

  checkHeadings(tokens, fail)
  checkConsequences(tokens, fail)

  const state = stateOf(active, supersededBy)
  return { path: file, slug, summary, tags, scope, crossCutting, supersededBy, state }
}

/** The slug in a `YYYY-MM-DD-slug.md` name, or null when the name doesn't fit. */
function parseFilename(file: string, errors: Problem[]): string | null {
  const match = FILENAME.exec(path.posix.basename(file))
  if (!match) {
    errors.push({ file, message: 'name it YYYY-MM-DD-slug.md, with a lowercase kebab-case slug' })
    return null
  }
  const [, year, month, day, slug] = match
  if (!isRealDate(Number(year), Number(month), Number(day))) {
    errors.push({ file, message: `${year}-${month}-${day} is not a real date; fix the filename` })
  }
  return slug
}

function parseSummary(value: unknown, fail: Fail, notice: (message: string) => void): string {
  if (typeof value !== 'string' || !value.trim()) {
    fail('summary is required: the ruling in one or two imperative sentences')
    return ''
  }
  const summary = oneLine(value)
  if (summary.length > SUMMARY_MAX) {
    fail(
      `summary is ${summary.length} characters, over the limit of ${SUMMARY_MAX}; it is the ruling, not a paragraph: aim for under ${SUMMARY_AIM}`,
    )
  } else if (summary.length > SUMMARY_WARN) {
    notice(`summary is ${summary.length} characters, past two lines; aim for under ${SUMMARY_AIM}`)
  }
  return summary
}

function parseTags(value: unknown, vocabulary: Map<string, string>, fail: Fail): string[] {
  if (value === undefined || value === null) return []
  if (!isStringList(value)) {
    fail('tags must be a list of strings')
    return []
  }
  const tags = [...new Set(value)]
  for (const tag of tags) {
    if (!vocabulary.has(tag)) {
      fail(`tag "${tag}" is not in ${TAGS_FILE}; use a listed tag or add it there`)
    }
  }
  return tags
}

function parseScope(value: unknown, fail: Fail): string[] {
  if (value === undefined || value === null) return []
  if (!isStringList(value)) {
    fail('scope must be a list of directories')
    return []
  }
  const scope = new Set<string>()
  for (const raw of value) {
    const dir = raw.trim().replace(/\/+$/, '')
    if (dir === '' || dir === '.') {
      fail(
        `scope "${raw}" is the repository root; use tags or cross-cutting for rules that apply everywhere`,
      )
    } else if (
      GLOB.test(dir) ||
      dir.startsWith('/') ||
      dir.split('/').some((s) => s === '' || s === '.' || s === '..')
    ) {
      fail(`scope "${raw}" must be a repository-relative directory, without globs or ".."`)
    } else {
      scope.add(dir)
    }
  }
  return [...scope]
}

function parseBoolean(value: unknown, key: string, fallback: boolean, fail: Fail): boolean {
  if (value === undefined) return fallback
  if (typeof value === 'boolean') return value
  fail(`${key} must be true or false`)
  return fallback
}

function parseSuccessor(value: unknown, fail: Fail): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value === 'string' && SLUG.test(value)) return value
  fail('superseded-by must be the slug of another ADR, without its date')
  return undefined
}

function checkHeadings(tokens: Token[], fail: Fail): void {
  const headings = tokens.filter((t): t is Tokens.Heading => t.type === 'heading')
  for (const heading of REQUIRED_HEADINGS) {
    if (!headings.some((h) => plainText(h.tokens) === heading)) {
      fail(`missing the "${heading}" heading; see docs/adr-template.md`)
    }
  }
}

/** The Consequences section must name the accepted downside, before the next heading at its level. */
function checkConsequences(tokens: Token[], fail: Fail): void {
  const start = tokens.findIndex(
    (t) => t.type === 'heading' && plainText(t.tokens) === 'Consequences',
  )
  if (start === -1) return
  const depth = (tokens[start] as Tokens.Heading).depth
  let accepted = false
  for (const token of tokens.slice(start + 1)) {
    if (token.type === 'heading' && token.depth <= depth) break
    if (token.type === 'list') {
      accepted ||= (token as Tokens.List).items.some((i) => i.text.startsWith('Bad, because'))
    }
  }
  if (!accepted) fail('Consequences needs a "* Bad, because …" item naming the accepted downside')
}

function stateOf(active: boolean, supersededBy: string | undefined): State {
  if (active) return supersededBy ? 'deprecated' : 'active'
  return supersededBy ? 'superseded' : 'retired'
}

/** ADRs by slug; reports duplicate slugs and broken supersession chains. */
function indexAdrs(adrs: Adr[], errors: Problem[]): Map<string, Adr> {
  const bySlug = new Map<string, Adr>()
  for (const adr of adrs) {
    const other = bySlug.get(adr.slug)
    if (other) {
      errors.push({
        file: adr.path,
        message: `slug "${adr.slug}" is already used by ${other.path}; rename one`,
      })
    } else {
      bySlug.set(adr.slug, adr)
    }
  }
  for (const adr of adrs) checkSuccessor(adr, bySlug, errors)
  return bySlug
}

function checkSuccessor(adr: Adr, bySlug: Map<string, Adr>, errors: Problem[]): void {
  if (!adr.supersededBy) return
  const successor = bySlug.get(adr.supersededBy)
  if (!successor) {
    errors.push({
      file: adr.path,
      message: `superseded-by names "${adr.supersededBy}", which no ADR has`,
    })
    return
  }
  if (adr.state === 'deprecated' && successor.state !== 'active') {
    errors.push({
      file: adr.path,
      message: `deprecated, but its successor ${successor.slug} is ${successor.state}; point superseded-by at an active ADR`,
    })
  }
  const chain = [adr.slug]
  for (let next: Adr | undefined = successor; next; next = bySlug.get(next.supersededBy ?? '')) {
    if (chain.includes(next.slug)) {
      errors.push({
        file: adr.path,
        message: `superseded-by loops (${[...chain, next.slug].join(' → ')}); break the cycle`,
      })
      break
    }
    chain.push(next.slug)
  }
}

/** What is wrong with an `ADR(slug)` anchor in code, or null when it names an ADR in force. */
function anchorProblem(slug: string, bySlug: Map<string, Adr>): string | null {
  const adr = bySlug.get(slug)
  if (!adr) return `ADR(${slug}) names no ADR; fix the slug or write the ADR`
  if (adr.state === 'superseded') {
    return `ADR(${slug}) names a superseded ADR; bring the code in line with ${terminal(adr, bySlug)} and update the anchor`
  }
  if (adr.state === 'retired') {
    return `ADR(${slug}) names a retired ADR; remove the anchor`
  }
  return null
}

/** The end of `adr`'s supersession chain. */
function terminal(adr: Adr, bySlug: Map<string, Adr>): string {
  const seen = new Set<string>()
  let current = adr
  while (current.supersededBy && !seen.has(current.slug)) {
    seen.add(current.slug)
    const next = bySlug.get(current.supersededBy)
    if (!next) break
    current = next
  }
  return current.slug
}

function isListed(adr: Adr): boolean {
  return adr.state === 'active' || adr.state === 'deprecated'
}

/** One generated list line, with links relative to `from`, the directory of the output. */
function entry(adr: Adr, from: string, bySlug: Map<string, Adr>): string {
  const href = (target: Adr) => urlPath(path.posix.relative(from, target.path))
  const successor = adr.state === 'deprecated' ? bySlug.get(adr.supersededBy ?? '') : undefined
  const mark = successor ? `**Deprecated → [${successor.slug}](${href(successor)}).** ` : ''
  return `- ${mark}${adr.summary} [${adr.slug}](${href(adr)})`
}

/**
 * A repository path as a link target, so a `#`, space or parenthesis in a directory name stays part
 * of it.
 */
function urlPath(file: string): string {
  return file
    .split('/')
    .map((s) => encodeURIComponent(s).replaceAll('(', '%28').replaceAll(')', '%29'))
    .join('/')
}

function renderReadme(adrs: Adr[], tags: Map<string, string>, bySlug: Map<string, Adr>): string {
  const tagged = adrs.filter((a) => isListed(a) && a.tags.length > 0)
  const lines = [
    '# Decisions',
    '',
    '> Generated by `scripts/docs-check.ts` from decision frontmatter. Do not edit; change the',
    '> decision records and run `npm run docs:gen`.',
    '',
    'For the map of the code, read [ARCHITECTURE.md](ARCHITECTURE.md).',
    '',
    'Each entry is a tagged decision in force: its ruling, then the record that explains it.',
    'Untagged decisions are local to one area and are not listed here; the code they govern leads to',
    'them, through the `AGENTS.md` their `scope` generates or an `ADR(slug)` comment. New decisions',
    'start from [adr-template.md](adr-template.md).',
  ]
  for (const [tag, description] of tags) {
    const entries = tagged.filter((a) => a.tags.includes(tag))
    if (entries.length > 0) {
      lines.push(
        '',
        `## ${tag}: ${description}`,
        '',
        ...entries.map((a) => entry(a, 'docs', bySlug)),
      )
    }
  }
  if (tagged.length === 0) lines.push('', 'No tagged decisions yet.')
  return `${lines.join('\n')}\n`
}

function renderScopeBlock(dir: string, adrs: Adr[], bySlug: Map<string, Adr>): string {
  return [
    BEGIN_MARKER,
    '<!-- Generated by `npm run docs:gen` from the decisions scoped to this directory. Do not edit. -->',
    '',
    'Decisions that govern this directory and everything under it. Read the record before changing',
    'what it covers.',
    '',
    ...adrs.map((a) => entry(a, dir, bySlug)),
    '',
    END_MARKER,
  ].join('\n')
}

function renderAgentsBlock(adrs: Adr[]): string {
  const entries = adrs
    .filter((a) => a.state === 'active' && a.crossCutting)
    .map((a) => `- ${a.summary} [${a.slug}](${urlPath(a.path)})`)
  return [
    BEGIN_MARKER,
    '<!-- Generated by `npm run docs:gen` from cross-cutting decisions. Do not edit. -->',
    '',
    ...(entries.length > 0 ? entries : ['- No cross-cutting decisions yet.']),
    '',
    END_MARKER,
  ].join('\n')
}

/**
 * Replaces the generated block in `text` with `block`, or removes it, markers and all, when `block`
 * is null. With `append`, a file without markers gets the block at its end.
 */
function spliceBlock(
  text: string,
  block: string | null,
  file: string,
  append: boolean,
  errors: Problem[],
): string | null {
  const lines = text.split('\n')
  const begins = lines.flatMap((l, i) => (l.trim() === BEGIN_MARKER ? [i] : []))
  const ends = lines.flatMap((l, i) => (l.trim() === END_MARKER ? [i] : []))
  if (append && block !== null && begins.length === 0 && ends.length === 0) {
    return `${text.trimEnd()}\n\n${block}\n`
  }
  if (begins.length !== 1 || ends.length !== 1 || begins[0] > ends[0]) {
    errors.push({
      file,
      message: `needs exactly one ${BEGIN_MARKER} line followed by one ${END_MARKER} line; restore them and ${REGENERATE}`,
    })
    return null
  }
  if (block !== null) {
    return [...lines.slice(0, begins[0]), block, ...lines.slice(ends[0] + 1)].join('\n')
  }
  const before = lines.slice(0, begins[0]).join('\n').trimEnd()
  // Only blank lines go: the first line after the block may be indented code.
  const after = lines
    .slice(ends[0] + 1)
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd()
  return `${[before, after].filter(Boolean).join('\n\n')}\n`
}

/** Each generated file's intended content (null when it can't be rendered), and files to delete. */
interface OutputPlan {
  outputs: [file: string, content: string | null][]
  removals: string[]
}

/** The listed ADRs scoped to each directory; reports scopes that are not directories. */
function scopeAdrs(ws: Workspace, adrs: Adr[], errors: Problem[]): Map<string, Adr[]> {
  const { dirs } = ws.index
  const scoped = new Map<string, Adr[]>()
  for (const adr of adrs) {
    for (const dir of adr.scope) {
      if (!dirs.has(dir)) {
        errors.push({
          file: adr.path,
          message: `scope ${dir} is not a directory in the repository; update scope`,
        })
      } else if (isListed(adr)) {
        scoped.set(dir, [...(scoped.get(dir) ?? []), adr])
      }
    }
  }
  return scoped
}

function planOutputs(
  ws: Workspace,
  adrs: Adr[],
  tags: Map<string, string>,
  bySlug: Map<string, Adr>,
  errors: Problem[],
): OutputPlan {
  const scoped = scopeAdrs(ws, adrs, errors)
  const plan: OutputPlan = {
    outputs: [
      [README, renderReadme(adrs, tags, bySlug)],
      [AGENTS, rootAgents(ws, adrs, errors)],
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
    planScopedAgents(ws, dir, scoped.get(dir), bySlug, plan, errors)
  }
  return plan
}

function rootAgents(ws: Workspace, adrs: Adr[], errors: Problem[]): string | null {
  const block = renderAgentsBlock(adrs)
  const blockLines = block.split('\n').length - 2
  if (blockLines > AGENTS_BLOCK_MAX_LINES) {
    errors.push({
      file: AGENTS,
      message: `the generated block is ${blockLines} lines, over the budget of ${AGENTS_BLOCK_MAX_LINES}; set cross-cutting: false on decisions not every change needs`,
    })
  }
  const current = ws.readIfExists(AGENTS)
  if (current === null) {
    errors.push({
      file: AGENTS,
      message: `missing; create it with the ${BEGIN_MARKER} and ${END_MARKER} lines`,
    })
    return null
  }
  return spliceBlock(current, block, AGENTS, false, errors)
}

/** The AGENTS.md in `dir`: its block for `entries`, or, with none, the file without its block. */
function planScopedAgents(
  ws: Workspace,
  dir: string,
  entries: Adr[] | undefined,
  bySlug: Map<string, Adr>,
  plan: OutputPlan,
  errors: Problem[],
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
        : spliceBlock(current, block, file, true, errors),
    ])
    return
  }
  if (current === null) return
  const rest = spliceBlock(current, null, file, false, errors)
  if (rest === null) return
  // Only what --write itself created is deleted; any hand-written text keeps the file.
  if (rest.trim() === heading || rest.trim() === '') plan.removals.push(file)
  else plan.outputs.push([file, rest])
}

/** Writes and removes what `plan` says with `write`, and reports each stale file without it. */
function applyOutputs(
  ws: Workspace,
  plan: OutputPlan,
  write: boolean,
  errors: Problem[],
): { written: string[]; removed: string[] } {
  const written: string[] = []
  const removed: string[] = []
  for (const [file, content] of plan.outputs) {
    if (content === null || ws.readIfExists(file) === content) continue
    if (write) {
      writeFileSync(path.join(ws.root, file), content)
      written.push(file)
    } else {
      errors.push({ file, message: `stale or was edited by hand; ${REGENERATE}` })
    }
  }
  for (const file of plan.removals) {
    if (write) {
      unlinkSync(path.join(ws.root, file))
      removed.push(file)
    } else {
      errors.push({
        file,
        message: `holds only a generated block that no ADR scopes any more; ${REGENERATE}`,
      })
    }
  }
  return { written, removed }
}

/** What was already merged: the ADRs and migrations at HEAD's merge-base with `base`. */
interface Merged {
  base: string
  mergeBase: string
  adrs: string[]
  migrations: Set<string>
}

function readMerged(root: string, base: string, report: (message: string) => void): Merged | null {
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
function checkMergedSummaries(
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

interface Link {
  target: string
  error?: string
}

/** Resolves `href` from the file `from`; null for an external link. */
type Resolve = (from: string, href: string) => Link | null

/** A {@link Resolve} over `ws`, collecting each Markdown target's headings once. */
function linkResolver(ws: Workspace): Resolve {
  const slugCache = new Map<string, Set<string>>()
  const headingSlugsOf = (file: string) => {
    let slugs = slugCache.get(file)
    if (!slugs) slugCache.set(file, (slugs = headingSlugs(ws.markdown(file))))
    return slugs
  }
  return (from, href) => resolveLink(from, href, ws.index, headingSlugsOf)
}

function resolveLink(
  from: string,
  href: string,
  index: Workspace['index'],
  headingSlugsOf: (file: string) => Set<string>,
): Link | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null
  const hash = href.indexOf('#')
  const pathPart = (hash === -1 ? href : href.slice(0, hash)).split('?')[0]
  const fragment = hash === -1 ? '' : safeDecode(href.slice(hash + 1))
  const decoded = safeDecode(pathPart)
  const target = (
    decoded === ''
      ? from
      : decoded.startsWith('/')
        ? path.posix.normalize(decoded.slice(1))
        : path.posix.join(path.posix.dirname(from), decoded)
  ).replace(/\/$|^\.$/, '')

  if (target.startsWith('..')) return { target, error: `${href} points outside the repository` }
  if (!index.files.has(target) && !index.dirs.has(target)) {
    return { target, error: `${href} does not exist` }
  }
  if (fragment && index.files.has(target) && target.endsWith('.md')) {
    if (!headingSlugsOf(target).has(fragment)) {
      return { target, error: `${href}: ${target} has no heading or anchor "#${fragment}"` }
    }
  }
  return { target }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** Reports broken links in Markdown files, and returns the evidence ADRs link to. */
function checkMarkdownLinks(ws: Workspace, resolve: Resolve, errors: Problem[]): string[] {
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
function scanSource(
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
    if (SCAN_SKIP.has(file)) continue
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

function markdownLinks(tokens: Token[]): string[] {
  const hrefs: string[] = []
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'link' || token.type === 'image') hrefs.push(token.href)
  })
  return hrefs
}

function headingSlugs(tokens: Token[]): Set<string> {
  const slugs = new Set<string>()
  // As github-slugger does, a suffix that would repeat an earlier slug is skipped.
  const occurrences = new Map<string, number>()
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'html') {
      for (const [, id] of token.raw.matchAll(HTML_ID)) slugs.add(id)
    }
    if (token.type !== 'heading') return
    const base = slugify(plainText(token.tokens))
    let slug = base
    while (occurrences.has(slug)) {
      const n = (occurrences.get(base) ?? 0) + 1
      occurrences.set(base, n)
      slug = `${base}-${n}`
    }
    occurrences.set(slug, 0)
    slugs.add(slug)
  })
  return slugs
}

/** GitHub's heading anchor, without the duplicate suffix. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-')
}

function plainText(tokens: Token[] | undefined): string {
  return (tokens ?? [])
    .map((t) => {
      if (t.type === 'html') return ''
      if ('tokens' in t && t.tokens) return plainText(t.tokens)
      if (t.type === 'text') return decodeEntities(t.text)
      return 'text' in t && typeof t.text === 'string' ? t.text : ''
    })
    .join('')
}

// marked decodes numeric references in text but leaves named ones; a code span keeps both.
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
}

function decodeEntities(text: string): string {
  return text.replace(
    /&([a-z]+);/gi,
    (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole,
  )
}

function splitFrontmatter(text: string): { data: string | null; body: string } {
  if (!text.startsWith('---\n')) return { data: null, body: text }
  const end = text.indexOf('\n---', 3)
  if (end === -1 || !/^\n---(\n|$)/.test(text.slice(end, end + 5))) {
    return { data: null, body: text }
  }
  return { data: text.slice(4, end + 1), body: text.slice(end + 4) }
}

/** An ADR's frontmatter fields; with a problem, which says why, there are none. */
function readFrontmatter(text: string): { front: YamlMap; problem?: string } {
  const { data } = splitFrontmatter(text)
  if (data === null) {
    return { front: {}, problem: 'missing frontmatter; copy it from docs/adr-template.md' }
  }
  const front = parseYamlMap(data, 'a map of fields')
  return typeof front === 'string' ? { front: {}, problem: `frontmatter ${front}` } : { front }
}

/** `text` as a YAML map, empty when `text` is, or why it is not `expected`. */
function parseYamlMap(text: string, expected: string): YamlMap | string {
  let value: unknown
  try {
    value = parseYaml(text) ?? {}
  } catch (error) {
    const message = Error.isError(error) ? error.message : String(error)
    return `is not valid YAML: ${message.split('\n')[0]}`
  }
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as YamlMap)
    : `must be ${expected}`
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function byFilename(a: Adr, b: Adr): number {
  const x = path.posix.basename(a.path)
  const y = path.posix.basename(b.path)
  if (x !== y) return x < y ? -1 : 1
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  )
}

function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

function checkEvidence(files: string[], evidenceLinks: string[], warnings: Problem[]): void {
  for (const file of files.filter((f) => f.startsWith(EVIDENCE_DIR))) {
    const covered = evidenceLinks.some((t) => file === t || file.startsWith(`${t}/`))
    if (!covered) {
      warnings.push({
        file,
        message: 'no ADR links to this evidence; link it or its folder from an ADR, or delete it',
      })
    }
  }
}

function checkReachability(
  adrs: Adr[],
  anchored: Set<string>,
  warnings: Problem[],
  notices: Problem[],
): void {
  for (const adr of adrs) {
    if (adr.tags.length > 0 || adr.scope.length > 0 || anchored.has(adr.slug)) continue
    if (adr.state === 'active' && !adr.crossCutting) {
      warnings.push({
        file: adr.path,
        message: `no tag, no scope and no ADR(${adr.slug}) anchor, so nothing leads here; tag it, scope it to the directory it governs, or anchor it in the code`,
      })
    } else if (adr.state === 'deprecated') {
      notices.push({
        file: adr.path,
        message:
          'deprecated, and no code anchors it any more; if nothing still follows it, set active: false',
      })
    }
  }
}

function checkSectionSizes(adrs: Adr[], tags: Map<string, string>, notices: Problem[]): void {
  const listed = adrs.filter(isListed)
  for (const tag of tags.keys()) {
    const count = listed.filter((a) => a.tags.includes(tag)).length
    if (count > SECTION_MAX) {
      notices.push({
        file: README,
        message: `${tag} lists ${count} decisions, over ${SECTION_MAX}; split it in ${TAGS_FILE}`,
      })
    }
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
