/**
 * Create a release: bump every file that carries the version, commit it on `master`, tag it,
 * and push the branch and tag together. Refuses to run from any other branch.
 *
 * Usage:
 *   node scripts/release.js <major|minor|patch|prerelease|X.Y.Z> [--dry-run]
 *
 * ADR(releases-run-in-actions): create-release.yml runs this. GitHub rejects the push from anyone
 * else, so only `--dry-run` is useful locally.
 *
 * Every precondition, including the ones that need the network, is checked before anything
 * is written; a failure after that point resets the branch to where it started and deletes
 * the tag.
 */

import fs from 'fs'
import { execFileSync } from 'child_process'
import path from 'path'
import { bumpVersion, isValidVersion, compareVersions } from './version.js'
import { pickReleaseRemote } from './remote.js'
import { commandFor } from './package-manager.js'

const rootDir = process.cwd()

const RELEASE_BRANCH = 'master'

const KNOWN_FLAGS = ['--dry-run']

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('-')))
const positionals = args.filter((a) => !a.startsWith('-'))
const unknownArgs = [
  ...[...flags].filter((f) => !KNOWN_FLAGS.includes(f)),
  // A second bump type is a typo, not a request. Ignoring it releases the wrong version.
  ...positionals.slice(1),
]
const inputArg = positionals[0]
const dryRun = flags.has('--dry-run')

/** Run a command without a shell, so no argument can be interpolated into one. */
function run(cmd, cmdArgs, opts = {}) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', ...opts })
}

function git(...gitArgs) {
  return run('git', gitArgs).trim()
}

/**
 * Run npm. `aube version` only bumps `package.json`, not `package-lock.json`, so the version
 * bump stays on npm regardless of which package manager installed `node_modules`.
 */
function npm(npmArgs, opts = {}) {
  return run(...commandFor('npm', npmArgs), opts)
}

/**
 * A git command whose failure is an answer, not an error. stderr is piped because most of
 * these ask "does this ref exist?", which git answers with `fatal: ...` on the way to no.
 */
function tryGit(...gitArgs) {
  try {
    return { ok: true, out: run('git', gitArgs, { stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
  } catch (error) {
    return { ok: false, error }
  }
}

function fail(message, hint) {
  console.error(`\n✗ ${message}`)
  if (hint) console.error(`  ${hint}`)
  process.exit(1)
}

/**
 * Where the release is pushed. A configured remote pointing at the release repository when
 * there is one, so the push uses the transport and credentials that remote already has --
 * otherwise the canonical HTTPS URL. See `remote.js` for why this is not simply `origin`,
 * and not a hardcoded URL either.
 */
const { ref: REMOTE, label: REMOTE_LABEL } = pickReleaseRemote(tryGit('remote', '-v').out)

// ---------------------------------------------------------------------------
// Pre-flight. Nothing below this block writes anything.
// ---------------------------------------------------------------------------

// Rejected rather than ignored: a typo in `--dry-run` runs a real release against a
// repository the author believed was untouched.
if (unknownArgs.length > 0) {
  fail(
    `Unrecognised argument${unknownArgs.length > 1 ? 's' : ''}: ${unknownArgs.join(', ')}`,
    `Usage: node scripts/release.js <major|minor|patch|prerelease|X.Y.Z> [${KNOWN_FLAGS.join('] [')}]`,
  )
}

const pkgPath = path.join(rootDir, 'package.json')
const currentVersion = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version

if (!inputArg) {
  fail(
    'No version or bump type given.',
    'Usage: node scripts/release.js <major|minor|patch|prerelease|X.Y.Z> [--dry-run]',
  )
}

if (!isValidVersion(currentVersion)) {
  fail(
    `package.json holds "${currentVersion}", which is not a version this project releases.`,
    'Expected X.Y.Z or X.Y.Z-pre.N.',
  )
}

const newVersion = bumpVersion(currentVersion, inputArg)

if (!isValidVersion(newVersion)) {
  fail(
    `"${inputArg}" is not a bump type or a releasable version.`,
    'Use major, minor, patch, prerelease, or a literal X.Y.Z / X.Y.Z-pre.N. Other pre-release ' +
      'shapes are rejected because no workflow builds them: release.yml triggers on ' +
      'v[0-9]+.[0-9]+.[0-9]+ and pre-release.yml on v*-pre*.',
  )
}

if (compareVersions(newVersion, currentVersion) <= 0) {
  fail(
    `${newVersion} does not follow the current version ${currentVersion}.`,
    'A release must move the version forward.',
  )
}

const tag = `v${newVersion}`

const status = git('status', '--porcelain')
if (status) {
  fail(
    'The working tree is not clean.',
    'Commit or stash your changes first — a failed release resets the branch and discards them.',
  )
}

const startBranch = git('rev-parse', '--abbrev-ref', 'HEAD')
if (startBranch !== RELEASE_BRANCH) {
  fail(
    startBranch === 'HEAD'
      ? 'HEAD is detached.'
      : `Releases are cut from ${RELEASE_BRANCH}, but this is ${startBranch}.`,
    `Check out ${RELEASE_BRANCH}, then retry.`,
  )
}
const startCommit = git('rev-parse', 'HEAD')

if (tryGit('rev-parse', '--verify', `refs/tags/${tag}`).ok) {
  fail(
    `Tag ${tag} already exists locally.`,
    `package.json is at ${currentVersion}, so this branch is behind the tags. Align it, or ` +
      'pass an explicit version.',
  )
}

// The network checks are here, with the cheap ones, because the whole point is that
// nothing is written until every answer is in.
console.log(`Checking ${REMOTE_LABEL} for ${tag}...`)
const remoteRefs = tryGit('ls-remote', REMOTE, `refs/tags/${tag}`, `refs/heads/${startBranch}`)
if (!remoteRefs.ok) {
  fail(
    'Could not reach the release remote.',
    `${REMOTE_LABEL} — check the network and your credentials. If no configured remote ` +
      'points at the release repository, this falls back to an HTTPS URL, which GitHub no ' +
      'longer accepts a password for.',
  )
}
const remoteShas = new Map()
for (const line of remoteRefs.out.split('\n')) {
  const [sha, ref] = line.split(/\s+/)
  if (sha && ref) remoteShas.set(ref, sha)
}
if (remoteShas.has(`refs/tags/${tag}`)) {
  fail(`Tag ${tag} already exists on the remote.`, 'That version has already been released.')
}
// A remote branch this checkout is not built on would reject the push after the bump is
// already committed and tagged.
const remoteBranchSha = remoteShas.get(`refs/heads/${startBranch}`)
if (remoteBranchSha && !tryGit('merge-base', '--is-ancestor', remoteBranchSha, 'HEAD').ok) {
  fail(
    `${startBranch} on the remote has commits this checkout lacks.`,
    `Pull them, then retry: git pull ${REMOTE} ${startBranch}`,
  )
}

console.log(`\n${currentVersion} → ${newVersion}`)
console.log(`  push:        ${startBranch} + ${tag}`)
console.log(`  remote:      ${REMOTE_LABEL}`)

if (dryRun) {
  console.log('\n--dry-run: every check passed, nothing was written.')
  process.exit(0)
}

// ---------------------------------------------------------------------------
// From here on the repository is being modified, and failure has to undo it.
// ---------------------------------------------------------------------------

const versionFiles = [
  { file: 'src-tauri/tauri.conf.json', pattern: /^( {2}"version": )"[^"]*"/m },
  { file: 'src-tauri/Cargo.toml', pattern: /^(version = )"[^"]*"/m },
]

let tagCreated = false

function rollback() {
  console.error('\nRolling back...')
  // The hard reset discards whatever the failed run had written into the tree.
  const reset = tryGit('reset', '--hard', startCommit).ok
  if (tagCreated) tryGit('tag', '-d', tag)
  if (!reset) console.error(`  could not reset ${startBranch}; left the tree as it is.`)
}

try {
  console.log('Updating package.json and package-lock.json...')
  npm(['version', newVersion, '--no-git-tag-version'], { stdio: 'inherit' })

  for (const { file, pattern } of versionFiles) {
    console.log(`Updating ${file}...`)
    const filePath = path.join(rootDir, file)
    const content = fs.readFileSync(filePath, 'utf8')
    if (!pattern.test(content)) {
      throw new Error(`No version line found in ${file} — the file's format has changed.`)
    }
    fs.writeFileSync(filePath, content.replace(pattern, `$1"${newVersion}"`))
  }

  console.log('Updating Cargo.lock...')
  run('cargo', ['update', '-p', 'aventura'], {
    cwd: path.join(rootDir, 'src-tauri'),
    stdio: 'inherit',
  })

  console.log('Committing...')
  git(
    'add',
    'package.json',
    'package-lock.json',
    'src-tauri/Cargo.lock',
    ...versionFiles.map(({ file }) => file),
  )
  git('commit', '-m', `chore: bump version to ${newVersion}`)

  console.log(`Tagging ${tag}...`)
  git('tag', tag)
  tagCreated = true

  console.log(`Pushing ${startBranch} and ${tag}...`)
  git('push', '--atomic', REMOTE, startBranch, tag)
} catch (error) {
  console.error(`\n✗ Release failed: ${error.message}`)
  rollback()
  process.exit(1)
}

console.log(`\n✓ Released ${tag}; ${startBranch} is at ${newVersion}`)
