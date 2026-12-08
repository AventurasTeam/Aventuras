import type { Problem } from '../shared/report.ts'
import { SLUG, TAGS_FILE } from './constants.ts'
import type { Workspace } from './files.ts'
import { oneLine, parseYamlMap } from './frontmatter.ts'

/** The tag vocabulary, in file order: tag to one-line description. */
export function loadTags(ws: Workspace, errors: Problem[]): Map<string, string> {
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
