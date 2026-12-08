import { marked, type Token } from 'marked'

const HTML_ID = /<a\s(?:[^>]*\s)?(?:id|name)="([^"]+)"/g

export function markdownLinks(tokens: Token[]): string[] {
  const hrefs: string[] = []
  marked.walkTokens(tokens, (token) => {
    if (token.type === 'link' || token.type === 'image') hrefs.push(token.href)
  })
  return hrefs
}

export function headingSlugs(tokens: Token[]): Set<string> {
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

export function plainText(tokens: Token[] | undefined): string {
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
