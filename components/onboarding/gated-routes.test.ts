import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { GATED_ROOT_ROUTES } from './gated-routes'

const APP_DIR = join(process.cwd(), 'app')
const ROUTE_FILE = /\.(tsx|ts|jsx|js)$/
const PLATFORM_SUFFIX = /\.(web|native|ios|android)$/
const LAYOUT_FILE = /^_layout\.(tsx|ts|jsx|js)$/

// The names expo-router gives the root layout's children: a folder with its own _layout is one
// route; a folder without one lends its path to every file inside. `+`-prefixed files other than
// `+not-found` (`+native-intent`, `+html`) are config, not routes.
function rootRouteNames(dir: string, prefix = ''): string[] {
  const names = new Set<string>()
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (readdirSync(path).some((file) => LAYOUT_FILE.test(file))) {
        names.add(`${prefix}${entry.name}`)
      } else {
        for (const name of rootRouteNames(path, `${prefix}${entry.name}/`)) names.add(name)
      }
      continue
    }
    if (!ROUTE_FILE.test(entry.name)) continue
    const stem = entry.name.replace(ROUTE_FILE, '').replace(PLATFORM_SUFFIX, '')
    if (stem === '_layout') continue
    if (stem.startsWith('+') && stem !== '+not-found') continue
    names.add(`${prefix}${stem}`)
  }
  return [...names]
}

describe('GATED_ROOT_ROUTES', () => {
  it('declares every root route of app/ but onboarding, so no route the Stack adds goes unguarded', () => {
    const onDisk = rootRouteNames(APP_DIR).filter((name) => name !== 'onboarding')
    expect([...GATED_ROOT_ROUTES].sort()).toEqual(onDisk.sort())
  })

  it('leaves the wizard route out, which app/ holds', () => {
    expect(rootRouteNames(APP_DIR)).toContain('onboarding')
    expect(GATED_ROOT_ROUTES).not.toContain('onboarding')
  })

  // When onboarding ends, the stack drops `onboarding` and opens on the first route name it has.
  it('lists the story list first', () => {
    expect(GATED_ROOT_ROUTES[0]).toBe('index')
  })
})
