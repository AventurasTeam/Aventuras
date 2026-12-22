import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import {
  __withTestUiLanguage,
  appliedUiLanguage,
  bundledUiLanguages,
  rebuildInUiLanguage,
  t,
  type UiLanguage,
  UiLanguageRebuildRoot,
} from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { LanguagePicker } from './language-picker'
import { pickReachesOnChangeOnly } from './picker-story-fixtures'

const trigger = () => screen.getByRole('button', { name: t('common:languagePicker.label') })
const optionNames = async () =>
  (await screen.findAllByRole('option')).map((option) => option.textContent?.trim())

const meta: Meta<typeof LanguagePicker> = {
  title: 'Compounds/LanguagePicker',
  component: LanguagePicker,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  // On `de`, so picking English is a change `Select` reports.
  args: { value: 'de' as UiLanguage, onChange: fn() },
  // A second language through the test seam: only `en` ships.
  beforeEach: () =>
    __withTestUiLanguage('de', { common: { languageName: 'Deutsch' } }, { apply: false }),
  decorators: [
    (Story) => (
      <View style={{ width: 320 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof LanguagePicker>

/** Each language by its own name and code: a user who can't read the current one finds theirs. */
export const ListsEachLanguageByItsOwnName: Story = {
  play: async () => {
    await userEvent.click(trigger())
    const names = await optionNames()
    // Containment plus one option per bundled language, so another bundled locale doesn't break it.
    expect(names).toEqual(expect.arrayContaining(['Deutsch (de)', 'English (en)']))
    expect(names).toHaveLength(bundledUiLanguages().length)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument())
  },
}

/** The closed trigger names the value the same way. */
export const ShowsTheValueByItsOwnName: Story = {
  play: async () => {
    expect(trigger()).toHaveTextContent(/^\s*Deutsch \(de\)\s*$/)
  },
}

/** A pick reaches `onChange` and nothing else: no database call, no store change. */
export const PickReachesOnChangeOnly: Story = pickReachesOnChangeOnly({
  trigger,
  option: 'English (en)',
  value: 'en',
  stored: () => appSettingsStore.getAppSettings().uiLanguage,
})

// Reads the applied language at its own render, so the remount hands it the new one, as
// onboarding's Step 1 will (M7.13).
function PickerOnApplied() {
  return <LanguagePicker value={appliedUiLanguage()} onChange={rebuildInUiLanguage} />
}

// What Radix's open dropdown sets on the page: the outside-pointer lock, the scroll lock, the
// aria-hidden marks on everything else, and its focus guards.
function overlayMarks() {
  return {
    bodyPointerEvents: document.body.style.pointerEvents,
    scrollLocked: document.body.hasAttribute('data-scroll-locked'),
    ariaHiddenMarks: document.querySelectorAll('[data-aria-hidden]').length,
    hiddenBodyChildren: Array.from(document.body.children).filter(
      (element) => element.getAttribute('aria-hidden') === 'true',
    ).length,
    focusGuards: document.querySelectorAll('[data-radix-focus-guard]').length,
  }
}

/** A pick in the open dropdown remounts it mid-close: nothing the overlay set is left behind. */
export const RebuildFromOpenPicker: Story = {
  render: () => (
    <UiLanguageRebuildRoot>
      <PickerOnApplied />
    </UiLanguageRebuildRoot>
  ),
  play: async () => {
    const before = overlayMarks()
    await userEvent.click(trigger())
    const german = await screen.findByRole('option', { name: 'Deutsch (de)' })
    // The open dropdown has locked the page, so the checks below can fail.
    await waitFor(() => expect(document.body.style.pointerEvents).toBe('none'))

    await userEvent.click(german)

    await waitFor(() => expect(trigger()).toHaveTextContent(/Deutsch \(de\)/))
    expect(appliedUiLanguage()).toBe('de')
    expect(screen.queryByRole('option')).toBeNull()
    await waitFor(() => expect(overlayMarks()).toEqual(before))

    await userEvent.click(trigger())
    expect(await optionNames()).toHaveLength(bundledUiLanguages().length)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument())
    await waitFor(() => expect(overlayMarks()).toEqual(before))
  },
}
