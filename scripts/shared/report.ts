export interface Problem {
  /** A repository path, which a GitHub annotation attaches to. */
  file?: string
  line?: number
  message: string
}

export type Level = 'error' | 'warning' | 'notice'

export function problemText({ file, line, message }: Problem): string {
  if (!file) return message
  return `${file}${line ? `:${line}` : ''}: ${message}`
}

// Escaping as in @actions/core's escapeData and escapeProperty.
const escapeData = (s: string) =>
  s.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
const escapeProperty = (s: string) => escapeData(s).replaceAll(':', '%3A').replaceAll(',', '%2C')

/** A GitHub workflow command. Its data repeats the file: past the per-step cap, the log keeps only the data. */
export function annotation(level: Level, problem: Problem): string {
  const properties = [
    ...(problem.file ? [`file=${escapeProperty(problem.file)}`] : []),
    ...(problem.file && problem.line ? [`line=${problem.line}`] : []),
  ]
  const head = properties.length > 0 ? `${level} ${properties.join(',')}` : level
  return `::${head}::${escapeData(problemText(problem))}`
}

/** Prints `problem` as an annotation on GitHub Actions, and as plain text on stderr elsewhere. */
export function report(level: Level, problem: Problem): void {
  if (process.env.GITHUB_ACTIONS) console.log(annotation(level, problem))
  else console.error(`${level}: ${problemText(problem)}`)
}
