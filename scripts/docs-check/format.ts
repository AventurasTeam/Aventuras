import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { format, resolveConfig } from 'prettier'
import type { Findings } from '../shared/findings.ts'
import { isDecision } from './adr.ts'
import { README, REGENERATE } from './constants.ts'
import type { Workspace } from './files.ts'
import { readFrontmatter } from './frontmatter.ts'

/**
 * `text` as Prettier formats it at `file`, with the settings `.prettierrc` resolves there, so an
 * editor's format-on-save and docs:gen agree.
 */
export async function formatMarkdown(root: string, file: string, text: string): Promise<string> {
  const filepath = path.join(root, file)
  const config = await resolveConfig(filepath, { editorconfig: true })
  return format(text, { ...config, filepath })
}

/** `formatMarkdown`'s result, or the reason Prettier gave for failing, without its code frame. */
export async function tryFormat(
  root: string,
  file: string,
  text: string,
): Promise<{ formatted: string } | { failure: string }> {
  try {
    return { formatted: await formatMarkdown(root, file, text) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { failure: `Prettier cannot format it: ${message.split('\n')[0]}` }
  }
}

/**
 * With `write`, formats every tracked Markdown file in docs/ but the generated index and returns
 * the ones it changed. Without, reports each ADR that isn't formatted; other docs go unchecked.
 * Either way, it reports and leaves alone an ADR whose frontmatter formatting would break.
 */
export async function formatDocs(
  ws: Workspace,
  write: boolean,
  found: Findings,
): Promise<string[]> {
  const files = ws.files.filter(
    (f) => f.startsWith('docs/') && f.endsWith('.md') && f !== README && (write || isDecision(f)),
  )
  const results = await Promise.all(files.map((f) => tryFormat(ws.root, f, ws.read(f))))
  const written: string[] = []
  for (const [i, file] of files.entries()) {
    const result = results[i]
    const text = ws.read(file)
    if ('failure' in result) {
      found.error(file, result.failure)
      continue
    }
    if (result.formatted === text) continue
    const broken = isDecision(file) ? breaksFrontmatter(text, result.formatted) : null
    if (broken) {
      found.error(file, `formatting it would break it: ${broken}`)
    } else if (write) {
      writeFileSync(path.join(ws.root, file), result.formatted)
      written.push(file)
    } else {
      found.error(file, `not formatted; ${REGENERATE}`)
    }
  }
  return written
}

/** What formatting broke in a valid frontmatter; null if it was invalid already or still parses. */
function breaksFrontmatter(before: string, after: string): string | null {
  if (readFrontmatter(before).problem) return null
  return readFrontmatter(after).problem ?? null
}
