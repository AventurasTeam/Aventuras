import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import type { ExecutionProviderName } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { ExecutionProviderSelect } from './execution-provider-select'

const ANDROID_EPS: readonly ExecutionProviderName[] = ['cpu', 'xnnpack', 'nnapi']
const LABEL = t('embedder:executionProvider.label')
const REFUSAL = "Can't use Xenova/all-MiniLM-L6-v2: a remove of this model is under way."

const epName = (ep: ExecutionProviderName) => t(`embedder:executionProvider.option.${ep}` as const)
const trigger = () => screen.getByRole('button', { name: LABEL })

function Picking({ onChange }: { onChange: (ep: ExecutionProviderName) => void }) {
  const [value, setValue] = useState<ExecutionProviderName>('cpu')
  return (
    <ExecutionProviderSelect
      value={value}
      options={ANDROID_EPS}
      onChange={(ep) => {
        setValue(ep)
        onChange(ep)
      }}
    />
  )
}

const meta: Meta<typeof ExecutionProviderSelect> = {
  title: 'Compounds/ExecutionProviderSelect',
  component: ExecutionProviderSelect,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View style={{ width: 360 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof ExecutionProviderSelect>

export const Default: Story = {
  args: { value: 'cpu', options: ANDROID_EPS, onChange: fn() },
  play: async () => {
    expect(trigger()).toHaveTextContent(epName('cpu'))
    expect(screen.getByText(t('embedder:executionProvider.warning'))).toBeInTheDocument()
    expect(screen.queryByText(t('embedder:executionProvider.changeFailed'))).not.toBeInTheDocument()
  },
}

export const Disabled: Story = {
  args: { value: 'nnapi', options: ANDROID_EPS, onChange: fn(), disabled: true },
  play: async () => {
    expect(trigger()).toHaveTextContent(epName('nnapi'))
    expect(trigger()).toHaveAttribute('aria-disabled', 'true')
  },
}

export const WithError: Story = {
  args: { value: 'cpu', options: ANDROID_EPS, onChange: fn(), error: REFUSAL },
  play: async () => {
    expect(screen.getByText(t('embedder:executionProvider.changeFailed'))).toBeInTheDocument()
    expect(screen.getByText(REFUSAL)).toBeInTheDocument()
  },
}

export const CarriesTheTestId: Story = {
  args: { value: 'cpu', options: ANDROID_EPS, onChange: fn(), testID: 'ep-select' },
  play: async () => {
    expect(
      within(screen.getByTestId('ep-select')).getByRole('button', { name: LABEL }),
    ).toBeInTheDocument()
  },
}

export const PicksAnOption: Story = {
  args: { onChange: fn() },
  render: (args) => <Picking onChange={args.onChange} />,
  play: async ({ args }) => {
    await userEvent.click(trigger())
    for (const ep of ANDROID_EPS) {
      expect(await screen.findByRole('option', { name: epName(ep) })).toBeInTheDocument()
    }
    await userEvent.click(screen.getByRole('option', { name: epName('xnnpack') }))
    expect(args.onChange).toHaveBeenCalledWith('xnnpack')
    await waitFor(() => expect(trigger()).toHaveTextContent(epName('xnnpack')))
  },
}
