/**
 * Checks migrations, which `sqlx` checksums: once a database has applied one, its text can't change.
 * A changed released migration needs a fixup shipped in the app, as migration_patch.rs is.
 *
 *   node scripts/check-migrations.ts [file…]               fail on CRLF line endings (all, or these)
 *   node scripts/check-migrations.ts --guard [--base <ref>] fail on a change to a migration in a
 *                                                           release tag, warn on one only in master
 *
 * The guard compares HEAD with its merge-base with <ref> (origin/master). A base or release tag git
 * cannot find fails the run when --base is given, and warns when it is the default.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { baseOption, parseCommandLine, REPO_ROOT, type Usage } from './shared/cli.ts'
import { DEFAULT_BASE, findMergeBase, git, lsTree, tryGit, type BaseOptions } from './shared/git.ts'
import { isMigration, listMigrations, MIGRATIONS_DIR } from './shared/migrations.ts'
import { Findings } from './shared/findings.ts'

interface Change {
  status: string
  file: string
}

export function findCrlf(files: string[]): string[] {
  return files.filter((file) => readFileSync(file, 'utf8').includes('\r'))
}

export function guardMigrations(
  root: string,
  { base = DEFAULT_BASE, requireBase = false }: BaseOptions = {},
): Findings {
  const findings = new Findings()
  const unresolved = (message: string) =>
    requireBase ? findings.error(undefined, message) : findings.warning(undefined, message)

  const mergeBase = findMergeBase(root, base, 'migrations', unresolved)
  if (!mergeBase) return findings
  const changed = changedMigrations(root, mergeBase)
  if (changed.length === 0) return findings

  const tag = latestRelease(root, base)
  if (!tag) {
    unresolved(
      `no release tag (v*) on ${base}, so every changed migration is treated as unreleased; fetch tags`,
    )
  }
  const released = new Set(tag ? lsTree(root, tag, MIGRATIONS_DIR) : [])

  for (const { status, file } of changed) {
    const change = status === 'D' ? 'deleted or renamed' : 'edited'
    if (released.has(file)) {
      // Break glass, untested: if a released migration truly must change, add its version with the
      // old and new checksums to the fixups in src-tauri/src/migration_patch.rs, loosen that
      // function's gate (it only runs on databases with no more migrations than fixups), and merge
      // over this check. Databases that already ran the old text keep its effects.
      findings.error(
        file,
        `${change}, but it shipped in ${tag}, so its checksum is in users' databases; restore it and add a new migration instead`,
      )
    } else {
      // Only contributors and people who build master themselves have applied it: a small,
      // skilled audience that can repair its own database if the migration turns out wrong.
      findings.warning(
        file,
        `${change}, but it is in ${base}, so master builds have already applied it; prefer restoring it and adding a new migration`,
      )
    }
  }
  return findings
}

/** The migrations HEAD changed since `mergeBase`, other than new ones. */
function changedMigrations(root: string, mergeBase: string): Change[] {
  // Without rename detection a rename is a delete plus an add, so the delete is caught. sqlx
  // matches by the version in lib.rs, not the filename, but a rename can come with a renumbering,
  // which breaks every database, and a later edit at the new path would only warn.
  const fields = git(
    root,
    'diff',
    '--no-renames',
    '--name-status',
    '-z',
    mergeBase,
    'HEAD',
    '--',
    MIGRATIONS_DIR,
  )
    .split('\0')
    .filter(Boolean)
  const changed: Change[] = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [status, file] = [fields[i], fields[i + 1]]
    if (status !== 'A' && isMigration(file)) changed.push({ status, file })
  }
  return changed
}

/** The latest release on the base, not the merge-base: one cut after the branch forked counts. */
function latestRelease(root: string, base: string): string | null {
  return tryGit(root, 'describe', '--tags', '--abbrev=0', '--match', 'v*', base)?.trim() ?? null
}

function runGuard(files: string[], base: string | undefined, usage: Usage): void {
  if (files.length > 0) usage('--guard takes no files')
  const findings = guardMigrations(REPO_ROOT, baseOption(base, usage))
  findings.print()
  if (findings.failed()) process.exitCode = 1
}

function runCrlfCheck(files: string[], base: string | undefined, usage: Usage): void {
  if (base !== undefined) usage('--base needs --guard')
  const crlf = findCrlf(
    files.length > 0 ? files : listMigrations(REPO_ROOT).map((file) => path.join(REPO_ROOT, file)),
  )
  for (const file of crlf) console.error(`CRLF line endings detected: ${file}`)
  if (crlf.length > 0) process.exitCode = 1
}

if (import.meta.main) {
  const { values, positionals, usage } = parseCommandLine(
    'check-migrations',
    'check-migrations [file…] | --guard [--base <ref>]',
    {
      allowPositionals: true,
      options: { guard: { type: 'boolean' }, base: { type: 'string' } },
    },
  )
  if (values.guard) runGuard(positionals, values.base, usage)
  else runCrlfCheck(positionals, values.base, usage)
}
