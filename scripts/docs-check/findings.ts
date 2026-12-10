import type { Problem } from '../shared/report.ts'

export class Findings {
  readonly errors: Problem[] = []
  readonly warnings: Problem[] = []
  /** Warnings that fail nothing, even under --strict. */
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
}

function problem(file: string | undefined, message: string, line?: number): Problem {
  return { ...(file !== undefined && { file }), ...(line !== undefined && { line }), message }
}
