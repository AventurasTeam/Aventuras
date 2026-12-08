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
}

function run(root: string, args: string[], { stderr = 'pipe' }: RunOptions = {}): Buffer {
  return execFileSync('git', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', stderr],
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
