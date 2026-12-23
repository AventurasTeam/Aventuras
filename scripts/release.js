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
import { parseCommandLine, REPO_ROOT } from './shared/cli.ts'
import { git as runGit, tryGit as tryRunGit } from './shared/git.ts'

const RELEASE_BRANCH = 'master'

const { values, positionals, usage } = parseCommandLine(
  'release',
  'node scripts/release.js <major|minor|patch|prerelease|X.Y.Z> [--dry-run]',
  { allowPositionals: true, options: { 'dry-run': { type: 'boolean' } } },
)
// A second bump type is a typo, not a request. Ignoring it releases the wrong version.
if (positionals.length !== 1) usage('give one bump type or version')
const [bump] = positionals

const git = (...args) => runGit(REPO_ROOT, ...args).trim()
/** Null when git fails, which for most of these is an answer: "does this ref exist?" */
const tryGit = (...args) => tryRunGit(REPO_ROOT, ...args)?.trim() ?? null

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
const { ref: REMOTE, label: REMOTE_LABEL } = pickReleaseRemote(tryGit('remote', '-v'))

// ---------------------------------------------------------------------------
// Pre-flight. Nothing below this block writes anything.
// ---------------------------------------------------------------------------

const pkgPath = path.join(REPO_ROOT, 'package.json')
const currentVersion = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version

if (!isValidVersion(currentVersion)) {
  fail(
    `package.json holds "${currentVersion}", which is not a version this project releases.`,
    'Expected X.Y.Z or X.Y.Z-pre.N.',
  )
}

const newVersion = bumpVersion(currentVersion, bump)

if (!isValidVersion(newVersion)) {
  fail(
    `"${bump}" is not a bump type or a releasable version.`,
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
      : `Releases are created from ${RELEASE_BRANCH}, but this is ${startBranch}.`,
    `Check out ${RELEASE_BRANCH}, then retry.`,
  )
}
const startCommit = git('rev-parse', 'HEAD')

if (tryGit('rev-parse', '--verify', `refs/tags/${tag}`) !== null) {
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
if (remoteRefs === null) {
  fail(
    'Could not reach the release remote.',
    `${REMOTE_LABEL} — check the network and your credentials. If no configured remote ` +
      'points at the release repository, this falls back to an HTTPS URL, which GitHub no ' +
      'longer accepts a password for.',
  )
}
const remoteShas = new Map()
for (const line of remoteRefs.split('\n')) {
  const [sha, ref] = line.split(/\s+/)
  if (sha && ref) remoteShas.set(ref, sha)
}
if (remoteShas.has(`refs/tags/${tag}`)) {
  fail(`Tag ${tag} already exists on the remote.`, 'That version has already been released.')
}
// A remote branch this checkout is not built on would reject the push after the bump is
// already committed and tagged.
const remoteBranchSha = remoteShas.get(`refs/heads/${startBranch}`)
if (remoteBranchSha && tryGit('merge-base', '--is-ancestor', remoteBranchSha, 'HEAD') === null) {
  fail(
    `${startBranch} on the remote has commits this checkout lacks.`,
    `Pull them, then retry: git pull ${REMOTE} ${startBranch}`,
  )
}

console.log(`\n${currentVersion} → ${newVersion}`)
console.log(`  push:        ${startBranch} + ${tag}`)
console.log(`  remote:      ${REMOTE_LABEL}`)

if (values['dry-run']) {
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
  const reset = tryGit('reset', '--hard', startCommit) !== null
  if (tagCreated) tryGit('tag', '-d', tag)
  if (!reset) console.error(`  could not reset ${startBranch}; left the tree as it is.`)
}

try {
  console.log('Updating package.json and package-lock.json...')
  // Always npm: `aube version` doesn't bump package-lock.json.
  execFileSync(...commandFor('npm', ['version', newVersion, '--no-git-tag-version']), {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  })

  for (const { file, pattern } of versionFiles) {
    console.log(`Updating ${file}...`)
    const filePath = path.join(REPO_ROOT, file)
    const content = fs.readFileSync(filePath, 'utf8')
    if (!pattern.test(content)) {
      throw new Error(`No version line found in ${file} — the file's format has changed.`)
    }
    fs.writeFileSync(filePath, content.replace(pattern, `$1"${newVersion}"`))
  }

  console.log('Updating Cargo.lock...')
  execFileSync('cargo', ['update', '-p', 'aventura'], {
    cwd: path.join(REPO_ROOT, 'src-tauri'),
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
