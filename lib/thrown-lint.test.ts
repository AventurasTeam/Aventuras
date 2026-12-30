import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint({ cwd: process.cwd() })

async function idiomBans(expression: string, filePath: string) {
  const code = `export const read = (error: unknown, other: { cause: unknown }) => ${expression}\n`
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages.filter(
    (m) => m.ruleId === 'no-restricted-syntax' && m.message.includes('messageOf'),
  )
}

const IDIOM = 'error instanceof Error ? error.message : String(error)'

describe('the inline error-message ban', () => {
  // One path per config block that sets no-restricted-syntax: each replaces the others.
  it.each([
    'components/__idiom-fixture.tsx',
    'lib/pipeline/definitions/__idiom-fixture.ts',
    'lib/db/runtime/__idiom-fixture.ts',
    'lib/__idiom-fixture.test.ts',
    'scripts/__idiom-fixture.ts',
    'electron/__idiom-fixture.ts',
  ])('flags the idiom in %s', async (filePath) => {
    expect(await idiomBans(IDIOM, filePath)).toHaveLength(1)
  })

  it('flags it on a member too', async () => {
    const onCause = 'other.cause instanceof Error ? other.cause.message : String(other.cause)'
    expect(await idiomBans(onCause, 'components/__idiom-fixture.tsx')).toHaveLength(1)
  })

  it('names messageOf and what the inline form loses', async () => {
    const [ban] = await idiomBans(IDIOM, 'components/__idiom-fixture.tsx')
    expect(ban?.message).toContain('@/lib/thrown')
    expect(ban?.message).toContain('failed query')
  })

  it.each([
    "error instanceof Error ? error.message : 'failed'",
    'error instanceof Error ? (error.stack ?? error.message) : String(error)',
    'error instanceof Error ? error.message : error',
    'String(error)',
  ])('leaves %s alone', async (expression) => {
    expect(await idiomBans(expression, 'components/__idiom-fixture.tsx')).toHaveLength(0)
  })
})
