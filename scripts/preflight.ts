/**
 * Runs the checks of our own code that a pull request has to pass, as checks.yml lists them:
 *
 *   node scripts/preflight.ts
 *
 * Jobs run at the same time, and a job's stages in order, as in CI. A failure stops nothing, so one
 * run finds everything. Slow checks this branch can't have affected are skipped (SKIP_UNLESS_CHANGED).
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { styleText } from 'node:util'
import { parse } from 'yaml'
import { commandFor, detectPackageManager } from './package-manager.js'
import { parseCommandLine, REPO_ROOT } from './shared/cli.ts'
import { DEFAULT_BASE, tryGit } from './shared/git.ts'

const CHECKS_WORKFLOW = path.join(REPO_ROOT, '.github/workflows/checks.yml')

/** Checks that only run when the branch changes one of these paths. CI always runs them. */
const SKIP_UNLESS_CHANGED: Record<string, string[]> = {
  // They start git hundreds of times, which is slow on Windows.
  'npm run test:scripts': [
    'scripts',
    '.github/workflows/checks.yml',
    'package.json',
    'vitest.config.ts',
  ],
}

interface Step {
  name?: string
  run?: string
  parallel?: Step[]
}

export interface Check {
  name: string
  command: string
}

export interface Preflight {
  /** Per job, the stages to run in order. The checks in a stage run side by side. */
  jobs: Check[][][]
  /** The `run` steps left out, because they only set up the runner. */
  skipped: string[]
}

export interface Result {
  passed: boolean
  output: string
}

// One plain command: nothing here goes through a shell that could read quotes or operators.
const CHECK_COMMAND = /^(npm run|node scripts\/|cargo)[\w ./:=-]+$/

export function readPreflight(workflow: string): Preflight {
  const { jobs } = parse(workflow) as { jobs: Record<string, { name: string; steps: Step[] }> }
  const skipped: string[] = []

  const toChecks = (job: string, steps: Step[]): Check[] =>
    steps.flatMap(({ name, run }) => {
      if (run === undefined) return []
      const label = `${job} / ${name ?? run}`
      const command = run.trim()
      if (CHECK_COMMAND.test(command)) return [{ name: label, command }]
      skipped.push(label)
      return []
    })

  return {
    jobs: Object.values(jobs).map(({ name, steps }) =>
      steps
        .map((step) => toChecks(name, step.parallel ?? [step]))
        .filter((stage) => stage.length > 0),
    ),
    skipped,
  }
}

/**
 * Whether the branch or the working tree changes anything under `paths`, compared with where the
 * branch left `base`. True when git can't tell.
 */
export function hasChanges(root: string, paths: string[], base = DEFAULT_BASE): boolean {
  const mergeBase = tryGit(root, 'merge-base', 'HEAD', base)?.trim()
  if (!mergeBase) return true
  // --quiet exits 1 on a difference, which tryGit turns into null.
  if (tryGit(root, 'diff', '--quiet', mergeBase, '--', ...paths) === null) return true
  return tryGit(root, 'ls-files', '--others', '--exclude-standard', '--', ...paths) !== ''
}

/** Runs every check, whatever fails, and returns the names of the failed ones. */
export async function runPreflight(
  jobs: Check[][][],
  run: (check: Check) => Promise<Result>,
  onResult: (check: Check, result: Result, seconds: number) => void,
): Promise<string[]> {
  const failed: string[] = []
  const runCheck = async (check: Check) => {
    const start = performance.now()
    const result = await run(check)
    if (!result.passed) failed.push(check.name)
    onResult(check, result, Math.round((performance.now() - start) / 1000))
  }
  await Promise.all(
    jobs.map(async (stages) => {
      for (const stage of stages) await Promise.all(stage.map(runCheck))
    }),
  )
  return failed
}

function runCommand({ command }: Check, packageManager: string): Promise<Result> {
  const [program, ...args] = command.split(/ +/)
  const [file, fileArgs]: [string, string[]] =
    program === 'npm'
      ? commandFor(packageManager, args)
      : [program === 'node' ? process.execPath : program, args]
  const color = process.stdout.isTTY ? { FORCE_COLOR: '1', CARGO_TERM_COLOR: 'always' } : {}

  const { promise, resolve } = Promise.withResolvers<Result>()
  const child = spawn(file, fileArgs, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...color },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => (output += text))
  }
  child.on('error', (error) => resolve({ passed: false, output: `${output}${error.message}\n` }))
  child.on('close', (code) => resolve({ passed: code === 0, output }))
  return promise
}

function printResult({ name, command }: Check, { passed, output }: Result, seconds: number) {
  if (passed) {
    console.log(`${styleText('green', 'pass')}  ${name} (${seconds}s)`)
    return
  }
  console.log(`${styleText('red', 'FAIL')}  ${name} (${seconds}s)\n\n> ${command}\n`)
  console.log(`${output.trimEnd()}\n`)
}

if (import.meta.main) {
  parseCommandLine('preflight', 'preflight', { options: {} })
  const { jobs: allJobs, skipped } = readPreflight(readFileSync(CHECKS_WORKFLOW, 'utf8'))
  const unaffected = allJobs.flat(2).filter(({ command }) => {
    const paths = SKIP_UNLESS_CHANGED[command]
    return paths && !hasChanges(REPO_ROOT, paths)
  })
  const jobs = allJobs.map((stages) =>
    stages.map((stage) => stage.filter((check) => !unaffected.includes(check))),
  )
  const packageManager = detectPackageManager(REPO_ROOT)
  const total = jobs.flat(2).length
  console.log(`Running ${total} checks from checks.yml. Only in CI: ${skipped.join(', ')}.\n`)
  for (const { name, command } of unaffected) {
    console.log(
      `${styleText('yellow', 'skip')}  ${name}: no changes to ${SKIP_UNLESS_CHANGED[command].join(', ')}`,
    )
  }

  const failed = await runPreflight(jobs, (check) => runCommand(check, packageManager), printResult)
  if (failed.length > 0) {
    console.log(`\n${failed.length} of ${total} checks failed:`)
    for (const name of failed) console.log(`  ${name}`)
    process.exitCode = 1
  } else {
    console.log(`\nAll ${total} checks passed.`)
  }
}
