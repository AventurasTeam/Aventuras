import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

function readJson(relativePath: string): unknown {
  return JSON.parse(
    readFileSync(fileURLToPath(new URL(relativePath, import.meta.url).href), 'utf8'),
  )
}

describe('the app version', () => {
  // About and Android's versionName read app.json; electron-builder labels the desktop build from
  // package.json.
  it('is the same in app.json and package.json', () => {
    const appVersion = (readJson('../app.json') as { expo: { version?: unknown } }).expo.version
    const packageVersion = (readJson('../package.json') as { version?: unknown }).version
    expect(appVersion).toMatch(/^\d+\.\d+\.\d+/)
    expect(appVersion).toBe(packageVersion)
  })
})
