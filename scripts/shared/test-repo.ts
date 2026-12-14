import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { onTestFinished } from 'vitest'

const CONFIG = ['user.name=t', 'user.email=t@t', 'commit.gpgsign=false', 'tag.gpgSign=false']

export function git(root: string, ...args: string[]): string {
  return execFileSync('git', [...CONFIG.flatMap((c) => ['-c', c]), ...args], {
    cwd: root,
    encoding: 'utf8',
  })
}

/** A directory deleted when the current test finishes. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** An empty repository on `master`, deleted when the current test finishes. */
export function tempRepo(prefix: string): string {
  const root = tempDir(prefix)
  git(root, 'init', '-q', '-b', 'master')
  return root
}

export function write(root: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), content)
}

export function commit(root: string): void {
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'c')
}

/** Runs the script at `file` in its own node process. */
export function runScript(file: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [file, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
}
