import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { EMBEDDER_CATALOG, sanitizeModelDirName, type InstalledModelInfo } from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { installedModelsStore } from '@/lib/stores'

import { EmbeddingModelsPanel } from './embedding-models-panel'

const [LIGHTWEIGHT, MULTILINGUAL] = EMBEDDER_CATALOG.models

const noneInstalled = () => Promise.resolve([])
const oneInstalled = (): Promise<InstalledModelInfo[]> =>
  Promise.resolve([
    {
      id: LIGHTWEIGHT.id,
      dirName: sanitizeModelDirName(LIGHTWEIGHT.id),
      sizeBytes: LIGHTWEIGHT.size_bytes,
      corruptMeta: false,
      source: 'catalog',
      installedAt: 0,
      dim: LIGHTWEIGHT.dim,
      files: Object.keys(LIGHTWEIGHT.files),
      missingFiles: [],
    },
  ])
// createEmbedderDownloadDriver isn't exercised by these stories (no story
// drives the download dialog open) — a never-resolving stub keeps the type
// contract without pulling in the real desktop/native bridge.
const stubDriver = () => ({
  fetchModelCard: () => new Promise<never>(() => {}),
  resolveHfModel: () => new Promise<never>(() => {}),
  downloadFile: () => new Promise<never>(() => {}),
  computeSha256: () => new Promise<never>(() => {}),
  cancelDownload: () => Promise.resolve(),
  smokeTestEmbed: () => new Promise<never>(() => {}),
  persistInstall: () => new Promise<never>(() => {}),
  deletePartial: () => new Promise<never>(() => {}),
})

const meta: Meta<typeof EmbeddingModelsPanel> = {
  title: 'Compounds/EmbeddingModelsPanel',
  component: EmbeddingModelsPanel,
  parameters: { layout: 'padded' },
  // The installed-models store is shared; a prior story's listing would show until this one's lands.
  beforeEach: () => {
    installedModelsStore.__reset()
  },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View style={{ width: 560 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof EmbeddingModelsPanel>

export const AllUninstalled: Story = {
  args: {
    listInstalled: noneInstalled,
    createDriver: stubDriver,
  },
}

export const MixedInstalled: Story = {
  args: {
    listInstalled: oneInstalled,
    createDriver: stubDriver,
  },
}

export const TestSuccess: Story = {
  args: {
    listInstalled: oneInstalled,
    createDriver: stubDriver,
    runTest: () => Promise.resolve({ ok: true, dim: LIGHTWEIGHT.dim, ms: 42 }),
  },
  play: async () => {
    await userEvent.click(await screen.findByText(LIGHTWEIGHT.displayName))
    await userEvent.click(
      await screen.findByRole('button', { name: `Test ${LIGHTWEIGHT.displayName}` }),
    )
    await waitFor(() =>
      expect(screen.getByText(`OK · dim ${LIGHTWEIGHT.dim} · 42 ms`)).toBeTruthy(),
    )
  },
}

export const TestFailure: Story = {
  args: {
    listInstalled: oneInstalled,
    createDriver: stubDriver,
    runTest: () =>
      Promise.resolve({ ok: false, kind: 'init', message: 'ONNX runtime init failed' }),
  },
  play: async () => {
    await userEvent.click(await screen.findByText(LIGHTWEIGHT.displayName))
    await userEvent.click(
      await screen.findByRole('button', { name: `Test ${LIGHTWEIGHT.displayName}` }),
    )
    await waitFor(() => expect(screen.getByText('ONNX runtime init failed')).toBeTruthy())
  },
}

// Sanity check the second catalog entry (multilingual, larger, uninstalled)
// renders its tags/size correctly alongside the first.
export const BothEntries: Story = {
  args: {
    listInstalled: noneInstalled,
    createDriver: stubDriver,
  },
  play: async () => {
    await expect(screen.findByText(LIGHTWEIGHT.displayName)).resolves.toBeTruthy()
    await expect(screen.findByText(MULTILINGUAL.displayName)).resolves.toBeTruthy()
  },
}

// Gemma's prefixes are non-empty, so a config that drops them can't match.
const GEMMA_READY_INSTALL: InstalledModelInfo = {
  id: MULTILINGUAL.id,
  dirName: 'onnx-community--embeddinggemma-300m-onnx',
  sizeBytes: MULTILINGUAL.size_bytes,
  corruptMeta: false,
  source: 'catalog',
  installedAt: 1_700_000_000_000,
  dim: 768,
  files: Object.keys(MULTILINGUAL.files),
  missingFiles: [],
}

const MINILM_MISSING_TOKENIZER: InstalledModelInfo = {
  id: LIGHTWEIGHT.id,
  dirName: 'xenova--all-minilm-l6-v2',
  sizeBytes: LIGHTWEIGHT.size_bytes,
  corruptMeta: false,
  source: 'catalog',
  installedAt: 1_700_000_000_000,
  dim: 384,
  files: Object.keys(LIGHTWEIGHT.files),
  missingFiles: ['tokenizer.json'],
}

export const TestRunsOnTheInstall: Story = {
  args: {
    listInstalled: () => Promise.resolve([GEMMA_READY_INSTALL]),
    createDriver: stubDriver,
    runTest: fn(async () => ({ ok: true as const, dim: 768, ms: 7 })),
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByText(MULTILINGUAL.displayName))
    await userEvent.click(
      await screen.findByRole('button', {
        name: t('settings:embedding.testA11y', { model: MULTILINGUAL.displayName }),
      }),
    )
    await waitFor(() => expect(args.runTest).toHaveBeenCalledTimes(1))
    expect(args.runTest).toHaveBeenCalledWith({
      backend: 'local',
      modelId: 'onnx-community/embeddinggemma-300m-ONNX',
      dim: 768,
      documentPrefix: 'title: none | text: ',
      queryPrefix: 'task: search result | query: ',
    })
  },
}

export const TestRefusesADamagedInstall: Story = {
  args: {
    listInstalled: () => Promise.resolve([MINILM_MISSING_TOKENIZER]),
    createDriver: stubDriver,
    runTest: fn(async () => ({ ok: true as const, dim: 384, ms: 1 })),
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByText(LIGHTWEIGHT.displayName))
    await userEvent.click(
      await screen.findByRole('button', {
        name: t('settings:embedding.testA11y', { model: LIGHTWEIGHT.displayName }),
      }),
    )
    await waitFor(() =>
      expect(
        screen.getByText('Model "Xenova/all-MiniLM-L6-v2" is not a ready install'),
      ).toBeTruthy(),
    )
    expect(args.runTest).not.toHaveBeenCalled()
  },
}
