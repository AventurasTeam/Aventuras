import path from 'node:path'
import type { Workspace } from './files.ts'
import { headingSlugs } from './markdown.ts'

interface Link {
  target: string
  error?: string
}

/** Resolves `href` from the file `from`; null for an external link. */
export type Resolve = (from: string, href: string) => Link | null

/** A {@link Resolve} over `ws`, collecting each Markdown target's headings once. */
export function linkResolver(ws: Workspace): Resolve {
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
