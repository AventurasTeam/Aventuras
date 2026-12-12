import { report, type Problem } from './report.ts'

/**
 * A problem that ends the unit `Findings.recover` wraps, such as a whole ADR or output file. Throw
 * it only when nothing else in that unit is worth checking; otherwise report and carry on.
 */
export class Invalid extends Error {
  override name = 'Invalid'
}

export class Findings {
  readonly errors: Problem[] = []
  readonly warnings: Problem[] = []
  /** Warnings that fail nothing, even under `strict`. */
  readonly notices: Problem[] = []

  error(file: string | undefined, message: string, line?: number): void {
    this.errors.push(problem(file, message, line))
  }

  warning(file: string | undefined, message: string, line?: number): void {
    this.warnings.push(problem(file, message, line))
  }

  notice(file: string | undefined, message: string, line?: number): void {
    this.notices.push(problem(file, message, line))
  }

  /** Whether the problems fail the run: any error, or under `strict` any warning. */
  failed(strict = false): boolean {
    return this.errors.length > 0 || (strict && this.warnings.length > 0)
  }

  /** Prints every problem, warnings as errors under `strict`. */
  print(strict = false): void {
    for (const problem of this.errors) report('error', problem)
    for (const problem of this.warnings) report(strict ? 'error' : 'warning', problem)
    for (const problem of this.notices) report('notice', problem)
  }

  /** What `check` returns, or `fallback` after reporting the `Invalid` it threw against `file`. */
  recover<T>(file: string, check: () => T, fallback: T): T {
    try {
      return check()
    } catch (error) {
      if (!(error instanceof Invalid)) throw error
      this.error(file, error.message)
      return fallback
    }
  }
}

function problem(file: string | undefined, message: string, line?: number): Problem {
  return { ...(file !== undefined && { file }), ...(line !== undefined && { line }), message }
}
