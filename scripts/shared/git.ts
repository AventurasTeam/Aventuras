import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import path from 'node:path'

export const DEFAULT_BASE = 'origin/master'

export interface BaseOptions {
  /** The ref whose merge-base with HEAD the checks compare against. */
  base?: string
  /** A `base` git cannot resolve is an error, not a warning: the caller named it. */
  requireBase?: boolean
}

interface RunOptions {
  stderr?: 'pipe' | 'inherit'
  input?: string
}

function run(root: string, args: string[], { stderr = 'pipe', input }: RunOptions = {}): Buffer {
  return execFileSync('git', args, {
    cwd: root,
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', stderr],
    maxBuffer: 64 * 1024 * 1024,
  })
}

/** Runs git in `root` and returns its stdout, untrimmed. Stderr stays in the thrown error. */
export function git(root: string, ...args: string[]): string {
  return run(root, args).toString('utf8')
}

/** {@link git}, or null when it fails. */
export function tryGit(root: string, ...args: string[]): string | null {
  try {
    return git(root, ...args)
  } catch {
    return null
  }
}

/** HEAD's merge-base with `base`, or null after reporting that `skipped` went unchecked. */
export function findMergeBase(
  root: string,
  base: string,
  skipped: string,
  report: (message: string) => void,
): string | null {
  const mergeBase = tryGit(root, 'merge-base', 'HEAD', base)?.trim()
  if (mergeBase) return mergeBase
  report(`no merge-base with ${base}, so ${skipped} were not checked; fetch ${base}`)
  return null
}

/** Tracked and untracked files, without ignored ones. Git's stderr reaches the console. */
export function listFiles(root: string): string[] {
  const out = run(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    stderr: 'inherit',
  })
  const files = new Set(
    out
      .toString('utf8')
      .split('\0')
      .filter((f) => f && statSync(path.join(root, f), { throwIfNoEntry: false })?.isFile()),
  )
  return [...files].sort()
}

/** The files under `paths` at `ref`. */
export function lsTree(root: string, ref: string, ...paths: string[]): string[] {
  return git(root, 'ls-tree', '-r', '-z', '--name-only', ref, '--', ...paths)
    .split('\0')
    .filter(Boolean)
}

/** The text of each `ref:path` in `specs`, read in one git call. */
export function readBlobs(root: string, specs: string[]): string[] {
  if (specs.length === 0) return []
  const out = run(root, ['cat-file', '--batch'], { input: `${specs.join('\n')}\n` })
  const blobs: string[] = []
  let at = 0
  for (const spec of specs) {
    const eol = out.indexOf('\n', at)
    // `<oid> blob <size>`, or `<spec> missing`; the size counts bytes, so `out` stays a Buffer.
    const [, type, size] = out.toString('utf8', at, eol).split(' ')
    if (type !== 'blob') throw new Error(`git cat-file: ${spec} is not a file`)
    const end = eol + 1 + Number(size)
    blobs.push(out.toString('utf8', eol + 1, end))
    at = end + 1
  }
  return blobs
}

/** The working tree's text files, untracked ones included, that contain any of `strings`. */
export function grepFiles(root: string, ...strings: string[]): string[] {
  // color.ui=always would wrap each name in escape codes, even with -z.
  const args = ['grep', '--no-color', '--untracked', '-I', '-l', '-z', '-F']
  args.push(...strings.flatMap((s) => ['-e', s]))
  try {
    return run(root, args).toString('utf8').split('\0').filter(Boolean)
  } catch (error) {
    // git grep exits 1 when nothing matches.
    if ((error as { status?: unknown }).status === 1) return []
    throw error
  }
}
