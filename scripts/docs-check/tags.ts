import { Invalid, type Findings } from '../shared/findings.ts'
import { SLUG, TAGS_FILE } from './constants.ts'
import type { Workspace } from './files.ts'
import { oneLine, parseYamlMap } from './frontmatter.ts'

/** The tag vocabulary, in file order: tag to one-line description. */
export function loadTags(ws: Workspace, found: Findings): Map<string, string> {
  return found.recover(TAGS_FILE, () => readTags(ws, found), new Map())
}

function readTags(ws: Workspace, found: Findings): Map<string, string> {
  if (!ws.files.includes(TAGS_FILE)) {
    throw new Invalid('missing; create it as a map of tag to one-line description')
  }
  const data = parseYamlMap(ws.read(TAGS_FILE), 'a map of tag to one-line description')
  const tags = new Map<string, string>()
  for (const [tag, description] of Object.entries(data)) {
    if (!SLUG.test(tag)) found.error(TAGS_FILE, `tag "${tag}" must be lowercase kebab-case`)
    if (typeof description !== 'string' || !description.trim()) {
      found.error(TAGS_FILE, `tag "${tag}" needs a one-line description`)
    }
    tags.set(tag, typeof description === 'string' ? oneLine(description) : '')
  }
  return tags
}
