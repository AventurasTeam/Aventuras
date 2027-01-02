import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, screen, within } from 'storybook/test'

import { __withTestUiLanguage } from '@/lib/i18n'
import { wizardStore } from '@/lib/stores'

import { StepFrame } from './step-frame'

// StepFrame reads the wizardStore singleton directly (no props) — each story
// reseeds the working-state in `beforeEach` so a prior story's picks never
// leak into the next one.
const meta: Meta<typeof StepFrame> = {
  title: 'Compounds/Wizard/StepFrame',
  component: StepFrame,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <View className="w-[640px] gap-4 rounded-md bg-bg-base p-6">
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof StepFrame>

export const CreativeThird: Story = {
  beforeEach: () => {
    wizardStore.reset()
  },
  play: async () => {
    expect(await screen.findByText('How is this story told?')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Creative/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Third/ })).toBeChecked()
    expect(
      screen.getByText('You can change the mode until the story has its first turn.'),
    ).toBeVisible()

    // Permissive default — no forward-pointer notice renders.
    expect(screen.queryByText(/require a lead character/)).not.toBeInTheDocument()
  },
}

export const AdventureFirst: Story = {
  beforeEach: () => {
    wizardStore.reset()
    wizardStore.patchDefinition({ mode: 'adventure', narration: 'first' })
  },
  play: async () => {
    expect(screen.getByRole('radio', { name: /Adventure/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /First/ })).toBeChecked()

    expect(
      await screen.findByText('This combination will require a lead character in Cast.'),
    ).toBeInTheDocument()
  },
}

export const ExplainsEachModeAndNarration: Story = {
  beforeEach: () => {
    wizardStore.reset()
  },
  play: async () => {
    expect(await screen.findByText('How is this story told?')).toBeInTheDocument()
    for (const [label, line] of [
      ['Adventure', 'You play a character. AI runs the world.'],
      ['Creative', 'You direct or write. AI continues the story.'],
      ['First', '"I drew…"'],
      ['Second', '"You drew…"'],
      ['Third', '"Aria drew…"'],
    ] as const) {
      const cell = screen.getByRole('radio', { name: `${label} ${line}` })
      expect(within(cell).getByText(label)).toBeVisible()
      expect(within(cell).getByText(line)).toBeVisible()
    }
  },
}

/** The option labels resolve in the applied language, not the one the module loaded under. */
export const OptionsInAppliedLanguage: Story = {
  beforeEach: () => {
    wizardStore.reset()
    return __withTestUiLanguage('de', {
      wizard: {
        frame: {
          mode: { adventure: { label: 'Abenteuer' } },
          narration: { first: { label: 'Ich-Erzähler' } },
        },
      },
    })
  },
  play: async () => {
    expect(await screen.findByRole('radio', { name: /Abenteuer/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Ich-Erzähler/ })).toBeInTheDocument()
  },
}
