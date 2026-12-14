import { readdirSync } from 'node:fs'
import path from 'node:path'

/** sqlx checksums each migration here: once a database has applied one, its text can't change. */
export const MIGRATIONS_DIR = 'src-tauri/migrations'

export function isMigration(file: string): boolean {
  return path.posix.dirname(file) === MIGRATIONS_DIR && file.endsWith('.sql')
}

/** The migrations in the working tree, as repository paths. */
export function listMigrations(root: string): string[] {
  return readdirSync(path.join(root, MIGRATIONS_DIR))
    .map((file) => `${MIGRATIONS_DIR}/${file}`)
    .filter(isMigration)
    .sort()
}
