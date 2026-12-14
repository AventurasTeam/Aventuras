import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen } from 'storybook/test'

import { t, type UiLanguage } from '@/lib/i18n'

import { LanguageSettingsPanel } from './language-settings-panel'

const meta: Meta<typeof LanguageSettingsPanel> = {
  title: 'Compounds/LanguageSettingsPanel',
  component: LanguageSettingsPanel,
  parameters: { layout: 'centered' },
  args: { value: 'en' as UiLanguage, appliedLanguage: 'en' as UiLanguage, onChange: fn() },
  // Wider than FormRow's 640 px stacking point, so its first-frame guess and its measure agree.
  decorators: [
    (Story) => (
      <View style={{ width: 720 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof LanguageSettingsPanel>

/** The stored language is the one on screen: the note, and no restart line. */
export const StoredIsApplied: Story = {
  play: async () => {
    expect(await screen.findByText(t('settings:language.note'))).toBeVisible()
    expect(
      screen.getByRole('button', { name: t('common:languagePicker.label') }),
    ).toHaveTextContent(/English \(en\)/)
    expect(screen.queryByText(t('settings:language.restartNotice'))).toBeNull()
  },
}

/** A stored language the app isn't showing yet: the line says it shows at the next start. */
export const StoredDiffersFromApplied: Story = {
  // `zz` on screen stands for any other language, so no second locale is needed.
  args: { value: 'en' as UiLanguage, appliedLanguage: 'zz' as UiLanguage },
  play: async () => {
    expect(await screen.findByText(t('settings:language.restartNotice'))).toBeVisible()
    expect(
      screen.getByRole('button', { name: t('common:languagePicker.label') }),
    ).toHaveTextContent(/English \(en\)/)
  },
}
