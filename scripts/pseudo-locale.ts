import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SOURCE_LANGUAGE = 'en'
const LOCALES_DIR = fileURLToPath(new URL('../locales', import.meta.url).href)

// Letters with no Latin-1 / Latin Extended-A accented form stay plain; brackets mark every value.
const ACCENTED: Readonly<Record<string, string>> = {
  a: 'á',
  c: 'ç',
  d: 'ð',
  e: 'é',
  g: 'ĝ',
  h: 'ĥ',
  i: 'í',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  n: 'ñ',
  o: 'ó',
  p: 'þ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'ú',
  w: 'ŵ',
  y: 'ý',
  z: 'ž',
  A: 'Á',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Í',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  N: 'Ñ',
  O: 'Ó',
  P: 'Þ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Ú',
  W: 'Ŵ',
  Y: 'Ý',
  Z: 'Ž',
}

// i18next's interpolation and nesting tokens: i18next must receive them unchanged.
const PROTECTED = /(\{\{[^{}]*\}\}|\$t\([^()]*\))/

function accent(text: string): string {
  return Array.from(text, (char) => ACCENTED[char] ?? char).join('')
}

/** Brackets and accents a value; `{{…}}` placeholders and `$t(…)` references pass through. */
export function pseudoLocalize(value: string): string {
  const parts = value.split(PROTECTED)
  return `[${parts.map((part, index) => (index % 2 === 1 ? part : accent(part))).join('')}]`
}

/** Pseudo-localizes every string leaf; keys, plural suffixes and nesting stay as they are. */
export function pseudoLocalizeTree(tree: unknown): unknown {
  if (typeof tree === 'string') return pseudoLocalize(tree)
  if (Array.isArray(tree)) return tree.map(pseudoLocalizeTree)
  if (tree !== null && typeof tree === 'object') {
    return Object.fromEntries(
      Object.entries(tree).map(([key, value]) => [key, pseudoLocalizeTree(value)]),
    )
  }
  return tree
}

/**
 * Replaces `<localesDir>/<code>/` with a pseudo-localized copy of `<localesDir>/en/`, with
 * `common.languageName` set to `languageName` as given. Returns the written paths.
 */
export function writePseudoLocale(
  localesDir: string,
  code: string,
  languageName: string,
): string[] {
  if (!/^[a-z]{2}$/.test(code) || code === SOURCE_LANGUAGE) {
    throw new Error(
      `pseudo-locale: the code must be two lowercase letters other than '${SOURCE_LANGUAGE}', got '${code}'`,
    )
  }
  const sourceDir = join(localesDir, SOURCE_LANGUAGE)
  const targetDir = join(localesDir, code)
  rmSync(targetDir, { recursive: true, force: true })
  mkdirSync(targetDir, { recursive: true })
  const files = readdirSync(sourceDir)
    .filter((name) => name.endsWith('.json'))
    .sort()
  const written: string[] = []
  for (const file of files) {
    const tree = pseudoLocalizeTree(
      JSON.parse(readFileSync(join(sourceDir, file), 'utf8')),
    ) as Record<string, unknown>
    if (file === 'common.json') tree.languageName = languageName
    const target = join(targetDir, file)
    writeFileSync(target, `${JSON.stringify(tree, null, 2)}\n`)
    written.push(target)
  }
  return written
}

function main(): void {
  const [code, languageName] = process.argv.slice(2)
  if (code === undefined || languageName === undefined) {
    console.error('usage: tsx scripts/pseudo-locale.ts <code> <languageName>')
    process.exitCode = 1
    return
  }
  for (const file of writePseudoLocale(LOCALES_DIR, code, languageName)) {
    console.log(`wrote ${file}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
