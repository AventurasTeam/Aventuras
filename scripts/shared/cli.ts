import path from 'node:path'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import { DEFAULT_BASE, type BaseOptions } from './git.ts'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../..')

/** Reports a command-line mistake with the usage line, and exits 2. */
export type Usage = (message: string) => never

/** Parses the command line strictly; anything it rejects is a usage error. */
export function parseCommandLine<T extends ParseArgsConfig>(
  name: string,
  synopsis: string,
  config: T,
) {
  const usage: Usage = (message) => {
    console.error(`${name}: ${message}\nusage: ${synopsis}`)
    process.exit(2)
  }
  try {
    return { ...parseArgs(config), usage }
  } catch (error) {
    return usage((Error.isError(error) ? error.message : String(error)).split('\n')[0])
  }
}

/** A `--base` the caller names must resolve; the default only warns when it doesn't. */
export function baseOption(base: string | undefined, usage: Usage): Required<BaseOptions> {
  if (base === '') usage('--base needs a ref, such as --base origin/master')
  return { base: base ?? DEFAULT_BASE, requireBase: base !== undefined }
}
