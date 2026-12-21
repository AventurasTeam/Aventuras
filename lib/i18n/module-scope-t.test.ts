import { readFileSync } from 'node:fs'

import fg from 'fast-glob'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// A t() evaluated at module load resolves once, in the language the bundle loaded under, so it
// stays English under a stored language and across a rebuild (code-conventions.md → i18n
// discipline).
function isTranslateCall(node: ts.CallExpression): boolean {
  const callee = node.expression
  if (ts.isIdentifier(callee)) return callee.text === 't'
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 't' &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === 'i18n'
  )
}

const isStatic = (node: ts.PropertyDeclaration): boolean =>
  ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword) ?? false

function isCalledInPlace(fn: ts.Node): boolean {
  let callee = fn
  while (ts.isParenthesizedExpression(callee.parent)) callee = callee.parent
  const { parent } = callee
  return (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === callee
}

// Called in place, a generator still runs its body only on next(); its parameter defaults run at
// the call.
function runsInPlace(fn: ts.Node, child: ts.Node): boolean {
  if (!isCalledInPlace(fn)) return false
  return !(ts.isFunctionExpression(fn) && fn.asteriskToken !== undefined && fn.body === child)
}

// A function body runs when called, unless it is called where it is defined; an instance field's
// initializer runs per instance; a computed name runs with its declaration. A callback handed to a
// call at module scope (`KEYS.map((k) => t(k))`) still reads as deferred: telling it from a
// deferred one (`memo(() => …)`) needs the callee's semantics.
function runsAtModuleLoad(node: ts.Node): boolean {
  let child = node
  for (let parent = node.parent; parent != null; child = parent, parent = parent.parent) {
    const isName = 'name' in parent && parent.name === child
    if (ts.isFunctionLike(parent) && !isName && !runsInPlace(parent, child)) return false
    if (ts.isPropertyDeclaration(parent) && !isStatic(parent) && !isName) return false
  }
  return true
}

export function findModuleScopeTranslations(files: { path: string; src: string }[]): string[] {
  const offenders: string[] = []
  for (const { path, src } of files) {
    const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const source = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, kind)
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && isTranslateCall(node) && runsAtModuleLoad(node)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
        offenders.push(`${path}:${line + 1}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return offenders
}

const DEFERRED = `
const LABELS = { cancel: () => t('common:cancel') }
function label() { return t('common:cancel') }
const Row = () => <Text>{i18n.t('common:cancel')}</Text>
class Form { label = t('common:cancel') }
const LAZY = (function* () { yield t('common:cancel') })()
`
const AT_LOAD = `
const CANCEL = t('common:cancel')
export const OPTIONS = [{ label: i18n.t('common:cancel') }]
class Form { static label = t('common:cancel') }
const LABEL = (() => t('common:cancel'))()
const BY_LABEL = { [t('common:cancel')]() {} }
class Keyed { [t('common:cancel')] = 1 }
const EAGER = (function* (label = t('common:cancel')) { yield label })()
`
// No `t(` text anywhere: a comment sits between the callee and its arguments.
const SPACED = "const SPACED = t /* label */ ('common:cancel')\n"

describe('no t() runs at module load', () => {
  it('reads scope, not position (detector is not vacuous)', () => {
    expect(
      findModuleScopeTranslations([
        { path: 'deferred.tsx', src: DEFERRED },
        { path: 'at-load.tsx', src: AT_LOAD },
        { path: 'spaced.ts', src: SPACED },
      ]),
    ).toEqual([
      'at-load.tsx:2',
      'at-load.tsx:3',
      'at-load.tsx:4',
      'at-load.tsx:5',
      'at-load.tsx:6',
      'at-load.tsx:7',
      'at-load.tsx:8',
      'spaced.ts:1',
    ])
  })

  it('no shipped module calls t() outside a function', async () => {
    const paths = await fg(['{app,components,hooks,lib}/**/*.{ts,tsx}'], {
      ignore: ['**/node_modules/**', '**/*.test.{ts,tsx}', '**/*.stories.tsx', '**/__tests__/**'],
      cwd: process.cwd(),
    })
    const files = paths.map((path) => ({ path, src: readFileSync(path, 'utf8') }))
    expect(
      findModuleScopeTranslations(files),
      'call t() at render or inside a function: at module scope it resolves once, in the language the bundle loaded under',
    ).toEqual([])
  })
})
