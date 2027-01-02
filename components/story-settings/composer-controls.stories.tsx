import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { t } from '@/lib/i18n'

import { ComposerControls, type ComposerControlsProps } from './composer-controls'
import type { ComposerPrefs } from './composer-prefs'

const PREFS: ComposerPrefs = {
  composerModesEnabled: true,
  composerWrapPov: 'first',
  suggestionsEnabled: true,
  suggestionCount: 3,
}

/** Holds the value between changes, as a host's draft does. */
function Harness({ value: initial, onChange, ...props }: ComposerControlsProps) {
  const [value, setValue] = useState(initial)
  return (
    <View className="gap-4 rounded-md bg-bg-base p-4" style={{ width: 720 }}>
      <ComposerControls
        {...props}
        value={value}
        onChange={(next) => {
          onChange(next)
          setValue(next)
        }}
      />
    </View>
  )
}

const COPY = {
  modes: t('storySettings:generation.composerModes'),
  modesHint: t('storySettings:generation.composerModesHint'),
  creativeHint: t('storySettings:generation.composerModesCreative'),
  missingHint: t('storySettings:generation.composerModesUnavailable.missing'),
  unrecognizedHint: t('storySettings:generation.composerModesUnavailable.unrecognized'),
  wrapHint: t('storySettings:generation.composerWrapPovHint'),
  wrapNewStories: t('storySettings:generation.composerWrapPovNewStories'),
  wrapInert: t('storySettings:generation.composerWrapPovInert'),
  first: t('storySettings:generation.wrapPov.first'),
  third: t('storySettings:generation.wrapPov.third'),
  suggestions: t('storySettings:generation.suggestions'),
  increment: t('storySettings:generation.countIncrement'),
  inFlight: t('generationGate.inFlight'),
}

const modesSwitch = () => screen.getByRole('switch', { name: COPY.modes })
const suggestionsSwitch = () => screen.getByRole('switch', { name: COPY.suggestions })
const wrapRadio = (name: string) => screen.getByRole('radio', { name })
const countButtons = () => within(screen.getByTestId('suggestion-count')).getAllByRole('button')

function expectInert(element: HTMLElement): void {
  expect(element).toHaveAttribute('aria-disabled', 'true')
}

function expectLive(element: HTMLElement): void {
  expect(element).not.toHaveAttribute('aria-disabled', 'true')
}

function expectWrapPovInert(): void {
  expectInert(wrapRadio(COPY.first))
  expectInert(wrapRadio(COPY.third))
  expect(screen.getByText(COPY.wrapInert)).toBeInTheDocument()
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/ComposerControls',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { value: PREFS, onChange: fn(), mode: 'new-stories' },
}

export default meta
type Story = StoryObj<typeof Harness>

// App Settings' Story Defaults: no story, so no mode to gate on.
export const NewStories: Story = {
  play: async () => {
    expectLive(modesSwitch())
    expect(screen.getByText(COPY.modesHint)).toBeInTheDocument()
    expectLive(wrapRadio(COPY.first))
    expectLive(wrapRadio(COPY.third))
    expect(wrapRadio(COPY.first)).toBeChecked()
    expect(screen.getByText(COPY.wrapNewStories)).toBeInTheDocument()
    expect(screen.queryByText(COPY.wrapHint)).not.toBeInTheDocument()
  },
}

export const Adventure: Story = {
  args: { mode: 'adventure' },
  play: async () => {
    expectLive(modesSwitch())
    expect(screen.getByText(COPY.modesHint)).toBeInTheDocument()
    expectLive(wrapRadio(COPY.first))
    expect(screen.getByText(COPY.wrapHint)).toBeInTheDocument()
    expect(screen.queryByText(COPY.wrapNewStories)).not.toBeInTheDocument()
  },
}

export const Creative: Story = {
  args: { mode: 'creative' },
  play: async () => {
    expectInert(modesSwitch())
    expect(screen.getByText(COPY.creativeHint)).toBeInTheDocument()
    expectWrapPovInert()
    // Suggestions run in creative too.
    expectLive(suggestionsSwitch())
  },
}

export const MissingMode: Story = {
  args: { mode: 'missing' },
  play: async () => {
    expectInert(modesSwitch())
    expect(screen.getByText(COPY.missingHint)).toBeInTheDocument()
    expect(screen.queryByText(COPY.creativeHint)).not.toBeInTheDocument()
    expectWrapPovInert()
  },
}

export const UnrecognizedMode: Story = {
  args: { mode: 'unrecognized' },
  play: async () => {
    expectInert(modesSwitch())
    expect(screen.getByText(COPY.unrecognizedHint)).toBeInTheDocument()
    expect(screen.queryByText(COPY.missingHint)).not.toBeInTheDocument()
    expectWrapPovInert()
  },
}

// Either of the two writes in the wrap person, so either one alone keeps it live.
export const WrapPovNeedsModesOrSuggestions: Story = {
  args: { value: { ...PREFS, composerModesEnabled: false, suggestionsEnabled: false } },
  play: async () => {
    expectWrapPovInert()
    expect(screen.queryByText(COPY.wrapNewStories)).not.toBeInTheDocument()

    await userEvent.click(modesSwitch())
    await waitFor(() => expectLive(wrapRadio(COPY.third)))
    expect(screen.getByText(COPY.wrapNewStories)).toBeInTheDocument()

    await userEvent.click(modesSwitch())
    await waitFor(expectWrapPovInert)

    await userEvent.click(suggestionsSwitch())
    await waitFor(() => expectLive(wrapRadio(COPY.third)))
  },
}

export const SuggestionsOff: Story = {
  args: { value: { ...PREFS, suggestionsEnabled: false } },
  play: async () => {
    const buttons = countButtons()
    expect(buttons).toHaveLength(2)
    for (const button of buttons) expect(button).toBeDisabled()
    expectLive(wrapRadio(COPY.first))
  },
}

// A run's gate covers all four, and isn't wrap POV's own rule: its hint stays.
export const HeldByTheHost: Story = {
  args: { mode: 'adventure', disabled: true, disabledReason: COPY.inFlight },
  play: async () => {
    expectInert(modesSwitch())
    expectInert(wrapRadio(COPY.first))
    expectInert(suggestionsSwitch())
    const buttons = countButtons()
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button).toBeDisabled()
      expect(button).toHaveAccessibleName(COPY.inFlight)
    }
    expect(screen.getByText(COPY.wrapHint)).toBeInTheDocument()
    expect(screen.queryByText(COPY.wrapInert)).not.toBeInTheDocument()
  },
}

export const EachChangeSendsTheWholeValue: Story = {
  args: { onChange: fn() },
  play: async ({ args }) => {
    const sent = async (value: ComposerPrefs) => {
      await waitFor(() => expect(args.onChange).toHaveBeenLastCalledWith(value))
    }

    await userEvent.click(modesSwitch())
    await sent({
      composerModesEnabled: false,
      composerWrapPov: 'first',
      suggestionsEnabled: true,
      suggestionCount: 3,
    })

    await userEvent.click(wrapRadio(COPY.third))
    await sent({
      composerModesEnabled: false,
      composerWrapPov: 'third',
      suggestionsEnabled: true,
      suggestionCount: 3,
    })

    await userEvent.click(screen.getByRole('button', { name: COPY.increment }))
    await sent({
      composerModesEnabled: false,
      composerWrapPov: 'third',
      suggestionsEnabled: true,
      suggestionCount: 4,
    })

    await userEvent.click(suggestionsSwitch())
    await sent({
      composerModesEnabled: false,
      composerWrapPov: 'third',
      suggestionsEnabled: false,
      suggestionCount: 4,
    })
  },
}
