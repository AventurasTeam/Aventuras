import { parse as parseYaml } from 'yaml'

type YamlMap = Record<string, unknown>

export function splitFrontmatter(text: string): { data: string | null; body: string } {
  if (!text.startsWith('---\n')) return { data: null, body: text }
  const end = text.indexOf('\n---', 3)
  if (end === -1 || !/^\n---(\n|$)/.test(text.slice(end, end + 5))) {
    return { data: null, body: text }
  }
  return { data: text.slice(4, end + 1), body: text.slice(end + 4) }
}

/** An ADR's frontmatter fields; with a problem, which says why, there are none. */
export function readFrontmatter(text: string): { front: YamlMap; problem?: string } {
  const { data } = splitFrontmatter(text)
  if (data === null) {
    return { front: {}, problem: 'missing frontmatter; copy it from docs/adr-template.md' }
  }
  const front = parseYamlMap(data, 'a map of fields')
  return typeof front === 'string' ? { front: {}, problem: `frontmatter ${front}` } : { front }
}

/** `text` as a YAML map, empty when `text` is, or why it is not `expected`. */
export function parseYamlMap(text: string, expected: string): YamlMap | string {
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

export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}
