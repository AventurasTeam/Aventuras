import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint({ cwd: process.cwd() })

async function flagged(code: string, filePath: string): Promise<boolean> {
  const [result] = await eslint.lintText(code, { filePath })
  return result.messages.some((m) => m.ruleId === 'no-restricted-properties')
}

// docs/code-conventions.md → Syncing a store after a write: a mirror's value setter has one owner.
describe('saved-settings mutator lint', () => {
  const setters = [
    [
      'storiesStore.applySettings',
      'lib/actions/stories/update-story-settings.ts',
      "import { storiesStore } from '@/lib/stores'\nexport const x = () => storiesStore.applySettings('s', {} as never)\n",
    ],
    [
      'appSettingsStore.applyDiagnostics',
      'lib/actions/settings/diagnostics.ts',
      "import { appSettingsStore } from '@/lib/stores'\nexport const x = () => appSettingsStore.applyDiagnostics({})\n",
    ],
  ] as const

  it.each(setters)('flags %s outside its save', async (_setter, _owner, code) => {
    expect(await flagged(code, 'components/story-settings/__mutator-fixture.ts')).toBe(true)
    expect(await flagged(code, 'lib/actions/stories/reset-settings.ts')).toBe(true)
    expect(await flagged(code, 'lib/actions/stories/delete-story.ts')).toBe(true)
  })

  it.each(setters)('leaves %s alone in %s', async (_setter, owner, code) => {
    expect(await flagged(code, owner)).toBe(false)
  })
})
