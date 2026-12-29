import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint({ cwd: process.cwd() })

async function flagged(code: string, filePath: string): Promise<boolean> {
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages.some((m) => m.ruleId === 'no-restricted-properties')
}

// docs/code-conventions.md → Syncing a store after a write: a mirror's value setter has one owner.
describe('saved-settings mutator lint', () => {
  const code =
    "import { storiesStore } from '@/lib/stores'\nexport const x = () => storiesStore.applySettings('s', {} as never)\n"

  it('flags storiesStore.applySettings outside the Story Settings save', async () => {
    expect(await flagged(code, 'components/story-settings/__mutator-fixture.ts')).toBe(true)
    expect(await flagged(code, 'lib/actions/stories/reset-settings.ts')).toBe(true)
    expect(await flagged(code, 'lib/actions/stories/delete-story.ts')).toBe(true)
  })

  it('leaves the Story Settings save alone', async () => {
    expect(await flagged(code, 'lib/actions/stories/update-story-settings.ts')).toBe(false)
  })
})
