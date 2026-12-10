import path from 'node:path'
import type { Token, Tokens } from 'marked'
import type { Problem } from '../shared/report.ts'
import { DECISIONS_DIR, FILENAME, SLUG, TAGS_FILE } from './constants.ts'
import type { Workspace } from './files.ts'
import { isStringList, oneLine, readFrontmatter } from './frontmatter.ts'
import { plainText } from './markdown.ts'

type State = 'active' | 'deprecated' | 'superseded' | 'retired'

export interface Adr {
  path: string
  slug: string
  summary: string
  tags: string[]
  scope: string[]
  crossCutting: boolean
  supersededBy: string | undefined
  state: State
}

// A summary should fit one 120-column line of the generated list after its `- `; a second,
// indented line is fine. Past two it draws a notice, and past the maximum it is a paragraph.
const SUMMARY_AIM = 118
const SUMMARY_WARN = 236
const SUMMARY_MAX = 512

const FRONTMATTER_KEYS = ['summary', 'tags', 'scope', 'cross-cutting', 'active', 'superseded-by']
const REQUIRED_HEADINGS = [
  'Context and Problem Statement',
  'Considered Options',
  'Decision Outcome',
  'Consequences',
]
const GLOB = /[*?[\]{}!\\]/

type Fail = (message: string) => void

export function isDecision(file: string): boolean {
  return file.startsWith(DECISIONS_DIR) && file.endsWith('.md')
}

/** Every ADR under docs/decisions/ that has a valid name, in filename order. */
export function parseAdrs(
  ws: Workspace,
  tags: Map<string, string>,
  errors: Problem[],
  notices: Problem[],
): Adr[] {
  return ws.files
    .filter(isDecision)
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
export function indexAdrs(adrs: Adr[], errors: Problem[]): Map<string, Adr> {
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
export function anchorProblem(slug: string, bySlug: Map<string, Adr>): string | null {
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

export function isListed(adr: Adr): boolean {
  return adr.state === 'active' || adr.state === 'deprecated'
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
