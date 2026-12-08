/**
 * Checks migrations, which `sqlx` checksums: once a database has applied one, its text can't change.
 *
 *   node scripts/check_migrations.js [file…]               fail on CRLF line endings (all, or these)
 *   node scripts/check_migrations.js --guard [--base <ref>] fail on a change to a migration in a
 *                                                           release tag, warn on one only in master
 *
 * The guard compares HEAD with its merge-base with <ref> (origin/master). A base or release tag git
 * cannot find fails the run when --base is given, and warns when it is the default.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

const MIGRATIONS_DIR = 'src-tauri/migrations'

/** @param {string[]} files */
export function findCrlf(files) {
  return files.filter((file) => readFileSync(file, 'utf8').includes('\r'))
}

/**
 * @typedef {{ file?: string, message: string }} Problem
 * @param {string} root
 * @param {{ base?: string, requireBase?: boolean }} [options]
 * @returns {{ errors: Problem[], warnings: Problem[] }}
 */
export function guardMigrations(root, { base = 'origin/master', requireBase = false } = {}) {
  /** @type {Problem[]} */
  const errors = []
  /** @type {Problem[]} */
  const warnings = []
  const unresolved = requireBase ? errors : warnings
  const git = (/** @type {string[]} */ ...args) =>
    execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim()

  let mergeBase
  try {
    mergeBase = git('merge-base', 'HEAD', base)
  } catch {
    unresolved.push({
      message: `no merge-base with ${base}, so migrations were not checked; fetch ${base}`,
    })
    return { errors, warnings }
  }

  // Without rename detection a rename is a delete plus an add, so the delete is caught.
  const fields = git(
    'diff',
    '--no-renames',
    '--name-status',
    '-z',
    mergeBase,
    'HEAD',
    '--',
    `${MIGRATIONS_DIR}/*.sql`,
  )
    .split('\0')
    .filter(Boolean)
  const changed = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (fields[i] !== 'A') changed.push({ status: fields[i], file: fields[i + 1] })
  }
  if (changed.length === 0) return { errors, warnings }

  // The latest release on the base, not the merge-base: one cut after the branch forked counts.
  let tag = null
  try {
    tag = git('describe', '--tags', '--abbrev=0', '--match', 'v*', base)
  } catch {
    unresolved.push({
      message: `no release tag (v*) on ${base}, so every changed migration is treated as unreleased; fetch tags`,
    })
  }
  const released = (/** @type {string} */ file) => {
    try {
      git('cat-file', '-e', `${tag}:${file}`)
      return true
    } catch {
      return false
    }
  }

  for (const { status, file } of changed) {
    const change = status === 'D' ? 'deleted or renamed' : 'edited'
    if (tag && released(file)) {
      // Break glass, untested: if a released migration truly must change, add its version with the
      // old and new checksums to the fixups in src-tauri/src/migration_patch.rs, loosen that
      // function's gate (it only runs on databases with no more migrations than fixups), and merge
      // over this check. Databases that already ran the old text keep its effects.
      errors.push({
        file,
        message: `${change}, but it shipped in ${tag}, so its checksum is in users' databases; restore it and add a new migration instead`,
      })
    } else {
      warnings.push({
        file,
        message: `${change}, but it is in ${base}, so master builds have already applied it; prefer restoring it and adding a new migration`,
      })
    }
  }
  return { errors, warnings }
}

if (import.meta.main) {
  /** @type {(message: string) => never} */
  const usage = (message) => {
    console.error(
      `check_migrations: ${message}\nusage: check_migrations [file…] | --guard [--base <ref>]`,
    )
    process.exit(2)
  }
  const parse = () => {
    try {
      return parseArgs({
        strict: true,
        allowPositionals: true,
        options: { guard: { type: 'boolean' }, base: { type: 'string' } },
      })
    } catch (error) {
      return usage(String(error instanceof Error ? error.message : error).split('\n')[0])
    }
  }
  const { values, positionals } = parse()
  const root = path.resolve(import.meta.dirname, '..')

  if (values.guard) {
    if (positionals.length > 0) usage('--guard takes no files')
    if (values.base === '') usage('--base needs a ref, such as --base origin/master')
    const { errors, warnings } = guardMigrations(root, {
      base: values.base ?? 'origin/master',
      requireBase: values.base !== undefined,
    })
    const annotate = !!process.env.GITHUB_ACTIONS
    const report = (/** @type {string} */ level, /** @type {Problem} */ { file, message }) => {
      if (annotate) console.log(`::${level}${file ? ` file=${file}` : ''}::${message}`)
      else console.error(`${level}: ${file ? `${file}: ` : ''}${message}`)
    }
    for (const problem of errors) report('error', problem)
    for (const problem of warnings) report('warning', problem)
    if (errors.length > 0) process.exitCode = 1
  } else {
    if (values.base !== undefined) usage('--base needs --guard')
    const dir = path.join(root, MIGRATIONS_DIR)
    const files =
      positionals.length > 0
        ? positionals
        : readdirSync(dir)
            .filter((f) => f.endsWith('.sql'))
            .map((f) => path.join(dir, f))
    const crlf = findCrlf(files)
    for (const file of crlf) console.error(`CRLF line endings detected: ${file}`)
    if (crlf.length > 0) process.exitCode = 1
  }
}
