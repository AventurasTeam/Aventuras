import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const MIGRATIONS_DIR = 'src-tauri/migrations'

/** @param {string[]} files */
export function findCrlf(files) {
  return files.filter((file) => readFileSync(file, 'utf8').includes('\r'))
}

if (import.meta.main) {
  const dir = path.resolve(import.meta.dirname, '..', MIGRATIONS_DIR)
  const files =
    process.argv.length > 2
      ? process.argv.slice(2)
      : readdirSync(dir)
          .filter((f) => f.endsWith('.sql'))
          .map((f) => path.join(dir, f))
  const crlf = findCrlf(files)
  for (const file of crlf) console.error(`CRLF line endings detected: ${file}`)
  if (crlf.length > 0) process.exitCode = 1
}
