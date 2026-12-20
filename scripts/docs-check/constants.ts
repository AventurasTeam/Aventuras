export const DECISIONS_DIR = 'docs/decisions/'
export const EVIDENCE_DIR = 'docs/evidence/'
export const README = 'docs/README.md'
export const AGENTS = 'AGENTS.md'
export const TAGS_FILE = 'docs/decision-tags.yml'
export const BEGIN_MARKER = '<!-- BEGIN GENERATED: decisions -->'
export const END_MARKER = '<!-- END GENERATED: decisions -->'
export const REGENERATE = 'run `npm run docs:gen` and commit the result'

// Entries, not lines, so wrapping a long summary doesn't use up the budget.
export const AGENTS_BLOCK_MAX_ENTRIES = 40

export const FILENAME = /^(\d{4})-(\d{2})-(\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
