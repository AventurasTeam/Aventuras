import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, within } from 'storybook/test'

import { EMBEDDER_CATALOG } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { CuratedModelPicker } from './curated-model-picker'

const [LIGHTWEIGHT, MULTILINGUAL] = EMBEDDER_CATALOG.models
const WAIT = { timeout: 5000 }

const meta: Meta<typeof CuratedModelPicker> = {
  title: 'Compounds/CuratedModelPicker',
  component: CuratedModelPicker,
  parameters: { layout: 'padded' },
  args: {
    open: true,
    onOpenChange: fn(),
    entries: [LIGHTWEIGHT, MULTILINGUAL],
    getDisabled: false,
    onGet: fn(),
  },
}

export default meta
type Story = StoryObj<typeof CuratedModelPicker>

const picker = () =>
  screen.findByRole('dialog', { name: t('settings:embedding.curatedTitle') }, WAIT)
const getName = (displayName: string) => t('settings:embedding.getA11y', { model: displayName })

export const ListsEntries: Story = {
  play: async ({ args }) => {
    const dialog = await picker()
    expect(within(dialog).getByText('MiniLM-L6 (lightweight)')).toBeInTheDocument()
    expect(within(dialog).getByText('24 MB · dim 384')).toBeInTheDocument()
    expect(within(dialog).getByText('up to 512 tokens')).toBeInTheDocument()
    expect(within(dialog).getByText('EmbeddingGemma 300m (multilingual)')).toBeInTheDocument()
    expect(within(dialog).getByText('331 MB · dim 768')).toBeInTheDocument()
    expect(within(dialog).getByText('up to 2,048 tokens')).toBeInTheDocument()

    await userEvent.click(
      within(dialog).getByRole('button', { name: getName('EmbeddingGemma 300m (multilingual)') }),
    )
    expect(args.onGet).toHaveBeenCalledWith(MULTILINGUAL)
  },
}

export const GetDisabled: Story = {
  args: { getDisabled: true },
  play: async () => {
    const dialog = await picker()
    for (const name of ['MiniLM-L6 (lightweight)', 'EmbeddingGemma 300m (multilingual)']) {
      expect(within(dialog).getByRole('button', { name: getName(name) })).toHaveAttribute(
        'aria-disabled',
        'true',
      )
    }
  },
}

export const EverythingInstalled: Story = {
  args: { entries: [] },
  play: async () => {
    const dialog = await picker()
    expect(within(dialog).getByText('Every curated model is installed.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /^Download / })).toBeNull()
  },
}
