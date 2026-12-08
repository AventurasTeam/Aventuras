import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, within } from 'storybook/test'

import {
  STORY_SETTINGS_DEFAULTS,
  type ProviderInstance,
  type StoryEmbeddingStatusRow,
  type StorySettings,
} from '@/lib/db'
import { EMBEDDER_CATALOG, sanitizeModelDirName, type InstalledModelInfo } from '@/lib/embedder'
import { t } from '@/lib/i18n'

import { EmbeddingStatusList } from './embedding-status-list'

const [LIGHTWEIGHT, MULTILINGUAL] = EMBEDDER_CATALOG.models

const MINILM_INSTALLED: InstalledModelInfo = {
  id: LIGHTWEIGHT.id,
  dirName: sanitizeModelDirName(LIGHTWEIGHT.id),
  sizeBytes: LIGHTWEIGHT.size_bytes,
  corruptMeta: false,
  source: 'catalog',
  installedAt: Date.UTC(2026, 0, 15),
  dim: LIGHTWEIGHT.dim,
  files: Object.keys(LIGHTWEIGHT.files),
  missingFiles: [],
}

const PROVIDERS: Pick<ProviderInstance, 'id' | 'type' | 'endpoint'>[] = [
  { id: 'prov-local', type: 'openai-compatible', endpoint: 'http://localhost:1234/v1' },
]

const local = (modelId: string, over: Partial<StorySettings> = {}): StorySettings => ({
  ...STORY_SETTINGS_DEFAULTS,
  embeddingBackend: 'local',
  embedding_model_id: modelId,
  ...over,
})

const viaProvider = (providerId: string): StorySettings => ({
  ...STORY_SETTINGS_DEFAULTS,
  embeddingBackend: 'provider',
  embedding_provider_id: providerId,
  embedding_model_id: 'text-embedding-3-small',
})

function row(
  storyId: string,
  title: string,
  staleTotal: number,
  settings: StorySettings | null,
): StoryEmbeddingStatusRow {
  return { storyId, title, status: 'active', staleTotal, settings }
}

const rowOf = (storyId: string) => screen.findByTestId(`embedding-status-row-${storyId}`)

const NOT_INSTALLED = "The current embedding model isn't installed on this device."

const meta: Meta<typeof EmbeddingStatusList> = {
  title: 'Compounds/EmbeddingStatusList',
  component: EmbeddingStatusList,
  parameters: { layout: 'padded' },
  args: { installed: [MINILM_INSTALLED], providers: PROVIDERS, onOpenStory: fn() },
  decorators: [
    (Story) => (
      <View style={{ width: 560 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof EmbeddingStatusList>

/** Count, model label and reason, the healthy rows reading where their re-embeds wait. */
export const RowsWithReasons: Story = {
  args: {
    rows: [
      row('s-ash', 'Ash and Ember', 12, local(LIGHTWEIGHT.id)),
      row('s-night', 'The Long Night', 1, local('acme/removed-embed')),
      row(
        's-winter',
        'Winter Court',
        4,
        local(LIGHTWEIGHT.id, { embedding_swap_target: MULTILINGUAL.id }),
      ),
    ],
  },
  play: async () => {
    const ash = await rowOf('s-ash')
    expect(within(ash).getByText('Ash and Ember')).toBeInTheDocument()
    expect(
      within(ash).getByText('12 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(within(ash).getByText("They embed before their branch's next turn.")).toBeInTheDocument()

    const night = await rowOf('s-night')
    expect(
      within(night).getByText('1 row pending re-embed under acme/removed-embed.'),
    ).toBeInTheDocument()
    expect(within(night).getByText(NOT_INSTALLED)).toBeInTheDocument()

    const winter = await rowOf('s-winter')
    expect(
      within(winter).getByText('4 rows pending re-embed under MiniLM-L6 (lightweight).'),
    ).toBeInTheDocument()
    expect(
      within(winter).getByText('They embed once the switch finishes or is cancelled.'),
    ).toBeInTheDocument()
  },
}

/** A broken embedder lists its story with no stale rows yet; a healthy one at zero isn't listed. */
export const BrokenAtZero: Story = {
  args: {
    rows: [
      row('s-gone', 'Provider Gone', 0, viaProvider('prov-deleted')),
      row('s-night', 'The Long Night', 0, local('acme/removed-embed')),
      row('s-fine', 'All Fine', 0, local(LIGHTWEIGHT.id)),
    ],
  },
  play: async () => {
    const gone = await rowOf('s-gone')
    expect(within(gone).getByText('Current embedder unavailable.')).toBeInTheDocument()
    expect(within(gone).getByText('The embedding provider was removed.')).toBeInTheDocument()
    const night = await rowOf('s-night')
    expect(within(night).getByText('Current embedder unavailable.')).toBeInTheDocument()
    expect(within(night).getByText(NOT_INSTALLED)).toBeInTheDocument()
    expect(screen.queryByTestId('embedding-status-row-s-fine')).toBeNull()
  },
}

export const Empty: Story = {
  args: { rows: [row('s-fine', 'All Fine', 0, local(LIGHTWEIGHT.id))] },
  play: async () => {
    expect(await screen.findByText('No stories have pending re-embeds.')).toBeInTheDocument()
    expect(screen.queryByTestId('embedding-status-row-s-fine')).toBeNull()
  },
}

/** While the inventory loads a local story's reason waits; a local story at zero isn't judged. */
export const InventoryLoading: Story = {
  args: {
    installed: null,
    rows: [
      row('s-ash', 'Ash and Ember', 12, local('acme/removed-embed')),
      row('s-quiet', 'Quiet Local', 0, local('acme/removed-embed')),
      row('s-gone', 'Provider Gone', 0, viaProvider('prov-deleted')),
    ],
  },
  play: async () => {
    const ash = await rowOf('s-ash')
    expect(
      within(ash).getByText('12 rows pending re-embed under acme/removed-embed.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(NOT_INSTALLED)).toBeNull()
    // A provider story never waits on the inventory.
    expect(
      within(await rowOf('s-gone')).getByText('The embedding provider was removed.'),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('embedding-status-row-s-quiet')).toBeNull()
  },
}

/** A failed listing never leaves a local story reasonless, and never reads as not installed. */
export const InventoryFailed: Story = {
  args: {
    installed: null,
    installedFailed: true,
    rows: [row('s-ash', 'Ash and Ember', 12, local('acme/removed-embed'))],
  },
  play: async () => {
    const ash = await rowOf('s-ash')
    expect(
      within(ash).getByText("Couldn't check whether this embedding model is installed."),
    ).toBeInTheDocument()
    expect(screen.queryByText(NOT_INSTALLED)).toBeNull()
  },
}

/** A failed read says so: no empty state, and the rows shown (if any) aren't taken as current. */
export const ReadFailed: Story = {
  args: { rows: null, readFailed: true },
  play: async () => {
    expect(await screen.findByText("Couldn't read stories' embedding status.")).toBeInTheDocument()
    expect(screen.queryByText('No stories have pending re-embeds.')).toBeNull()
  },
}

/** Present but empty list: a failure hides "no pending re-embeds", which it can't vouch for. */
export const ReadFailedOverEmpty: Story = {
  args: { rows: [], readFailed: true },
  play: async () => {
    expect(await screen.findByText("Couldn't read stories' embedding status.")).toBeInTheDocument()
    expect(screen.queryByText('No stories have pending re-embeds.')).toBeNull()
  },
}

export const ReadFailedAfterRows: Story = {
  args: {
    readFailed: true,
    rows: [row('s-ash', 'Ash and Ember', 12, local(LIGHTWEIGHT.id))],
  },
  play: async () => {
    expect(await screen.findByText("Couldn't read stories' embedding status.")).toBeInTheDocument()
    expect(within(await rowOf('s-ash')).getByText('Ash and Ember')).toBeInTheDocument()
  },
}

/** Unreadable settings list at any count, with no model label and a reason saying so. */
export const UnreadableSettings: Story = {
  args: {
    rows: [row('s-odd', 'Odd Settings', 3, null), row('s-odd-zero', 'Odd at Zero', 0, null)],
  },
  play: async () => {
    const odd = await rowOf('s-odd')
    expect(within(odd).getByText('3 rows pending re-embed.')).toBeInTheDocument()
    expect(within(odd).getByText("Its embedding settings can't be read.")).toBeInTheDocument()
    expect(within(odd).queryByText(/They embed|embedding model|embedding provider/)).toBeNull()
    const zero = await rowOf('s-odd-zero')
    expect(within(zero).getByText('Current embedder unavailable.')).toBeInTheDocument()
    expect(within(zero).getByText("Its embedding settings can't be read.")).toBeInTheDocument()
  },
}

/** Before the first read lands the section shows its heading only, never the empty state. */
export const NotReadYet: Story = {
  args: { rows: null },
  play: async () => {
    expect(await screen.findByText('Embedding status across stories')).toBeInTheDocument()
    expect(screen.queryByText('No stories have pending re-embeds.')).toBeNull()
  },
}

export const OpenStorySettings: Story = {
  args: { rows: [row('s-ash', 'Ash and Ember', 12, local(LIGHTWEIGHT.id))] },
  play: async ({ args }) => {
    const ash = await rowOf('s-ash')
    await userEvent.click(
      within(ash).getByRole('button', {
        name: t('settings:embedding.status.openStorySettingsA11y', { title: 'Ash and Ember' }),
      }),
    )
    expect(args.onOpenStory).toHaveBeenCalledWith('s-ash')
  },
}
