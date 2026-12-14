import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import {
  __addTestUiLanguage,
  __resetUiLanguages,
  appliedUiLanguage,
  bundledUiLanguages,
  rebuildInUiLanguage,
  t,
  type UiLanguage,
  UiLanguageRebuildRoot,
} from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import type { DbBridge, DbProxyQuery } from '@/types/db-bridge'

import { LanguagePicker } from './language-picker'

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
  beforeEach: () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    return () => {
      __resetUiLanguages()
    }
  },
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

// Storybook has no bridge, so a write whose rejection is caught would pass unseen; this one
// records each call and resolves as the real one would.
function recordingBridge() {
  return {
    query: fn(async () => ({ rows: [] })),
    exec: fn(async () => {}),
    transaction: fn(async () => ({ ok: true as const })),
    batch: fn(async (queries: DbProxyQuery[]) => queries.map(() => ({ rows: [] }))),
  } satisfies DbBridge
}

let bridge: ReturnType<typeof recordingBridge>

/** A pick reaches `onChange` and nothing else: no database call, no store change. */
export const PickReachesOnChangeOnly: Story = {
  beforeEach: () => {
    const previous = window.aventurasDb
    bridge = recordingBridge()
    window.aventurasDb = bridge
    return () => {
      if (previous) window.aventurasDb = previous
      else delete window.aventurasDb
    }
  },
  play: async ({ args }) => {
    const before = appSettingsStore.getAppSettings().uiLanguage
    await userEvent.click(trigger())
    await userEvent.click(await screen.findByRole('option', { name: 'English (en)' }))
    await waitFor(() => expect(args.onChange).toHaveBeenCalledWith('en'))
    expect(args.onChange).toHaveBeenCalledTimes(1)
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe(before)
    expect(bridge.transaction).not.toHaveBeenCalled()
    expect(bridge.batch).not.toHaveBeenCalled()
    expect(bridge.query).not.toHaveBeenCalled()
    expect(bridge.exec).not.toHaveBeenCalled()
  },
}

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
