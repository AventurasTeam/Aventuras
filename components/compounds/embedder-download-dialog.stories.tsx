import { PortalHost } from '@rn-primitives/portal'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { fn } from 'storybook/test'

import { Text } from '@/components/ui/text'
import type { HfGraphOption } from '@/lib/embedder'
import { themes } from '@/lib/themes'

import { EmbedderDownloadDialogView } from './embedder-download-dialog'
import type {
  DialogState,
  FailReason,
  HfSeed,
  ImportBundle,
  ModelMeta,
} from './embedder-download-dialog-machine'

const sampleMeta: ModelMeta = {
  displayName: 'MiniLM-L6 (lightweight)',
  source: 'huggingface.co/Xenova/all-MiniLM-L6-v2-q8',
  revision: 'abc123def456',
  sizeBytes: 25_000_000,
  fileCount: 3,
}

const sampleBundle: ImportBundle = {
  handle: 'pick-1',
  files: [
    { name: 'model.onnx', sizeBytes: 42_000_000 },
    { name: 'tokenizer.json', sizeBytes: 1_200_000 },
    { name: 'tokenizer_config.json', sizeBytes: 3_000 },
  ],
}

const HF_ID = 'acme/tiny-embedder'
const HF_SHA = '5090578d9565bb06545b4552f76e6bc2c93e4a66'

const quantizedGraph: HfGraphOption = {
  repoPath: 'onnx/model_quantized.onnx',
  sizeBytes: 22_972_370,
  sidecars: [],
  graph: {
    url: `https://huggingface.co/${HF_ID}/resolve/${HF_SHA}/onnx/model_quantized.onnx`,
    fileName: 'model.onnx',
    repoPath: 'onnx/model_quantized.onnx',
    expectedSha256: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
    sizeBytes: 22_972_370,
  },
}

const sampleHfSeed: HfSeed = {
  modelId: HF_ID,
  graphs: [quantizedGraph],
  coreBytes: 712_677,
  coreFileCount: 3,
  options: {
    ep: 'cpu',
    documentPrefix: '',
    queryPrefix: '',
    graphRepoPath: quantizedGraph.repoPath,
  },
}

const APACHE_2 = `Apache License
Version 2.0, January 2004

http://www.apache.org/licenses/

TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION
…`

const LONG_LICENSE = APACHE_2.repeat(20)

const handlers = {
  onAcceptLicense: fn(),
  onDeclineLicense: fn(),
  onSubmitHfInput: fn(),
  onContinueEp: fn(),
  onConfirmImport: fn(),
  onCancel: fn(),
  onRetry: fn(),
  onClose: fn(),
  onOpenChange: fn(),
}

// No `tags: ['autodocs']` — every story sets `open: true` to show
// the modal state directly, so autodocs would render N overlapping
// modals on the docs page. The Canvas view (one story at a time) is
// the intended consumption mode for this compound.
const meta: Meta<typeof EmbedderDownloadDialogView> = {
  title: 'Compounds/EmbedderDownloadDialog',
  component: EmbedderDownloadDialogView,
  parameters: { layout: 'centered' },
}
export default meta
type Story = StoryObj<typeof EmbedderDownloadDialogView>

const story = (state: DialogState): Story => ({
  args: { open: true, state, ...handlers },
})

export const HfInput = story({ kind: 'hf-input' })
export const Resolving = story({ kind: 'resolving', input: 'Xenova/all-MiniLM-L6-v2' })
export const CardFetch = story({ kind: 'card-fetch', meta: sampleMeta })
export const License_Apache = story({
  kind: 'license',
  meta: sampleMeta,
  licenseText: APACHE_2,
  licenseName: 'Apache 2.0',
  licenseKind: 'license',
  variant: 'catalog',
})
export const License_NoLicense = story({
  kind: 'license',
  meta: sampleMeta,
  licenseText: '(no license text was found in the model card)',
  licenseName: '',
  licenseKind: 'model-card',
  variant: 'catalog',
})
export const License_LongText = story({
  kind: 'license',
  meta: sampleMeta,
  licenseText: LONG_LICENSE,
  licenseName: 'Apache 2.0',
  licenseKind: 'license',
  variant: 'catalog',
})
export const License_ModelCardFallback = story({
  kind: 'license',
  meta: sampleMeta,
  licenseText:
    '# EmbeddingGemma\n\nModel card body shown when no standard license text exists.\n\n' +
    '| Metric | Score |\n| --- | --- |\n| MTEB | 61.2 |\n| Params | 300M |\n\n' +
    'Embedded HTML also renders:\n\n' +
    '<table><tr><th>Dim</th><th>Storage</th></tr><tr><td>768</td><td>3 KB/row</td></tr></table>\n\n' +
    '[Terms link](https://ai.google.dev/gemma/terms) routes through the host.',
  licenseName: 'gemma',
  licenseKind: 'model-card',
  licenseLink: 'https://ai.google.dev/gemma/terms',
  variant: 'catalog',
})
export const EpPicker = story({ kind: 'ep-picker', meta: sampleMeta, hf: sampleHfSeed })
export const ImportConfirm = story({
  kind: 'import-confirm',
  bundle: sampleBundle,
  values: {
    modelId: '',
    options: { ep: 'cpu', documentPrefix: '', queryPrefix: '', graphRepoPath: null },
  },
  failure: null,
})

export const Downloading_Initial = story({
  kind: 'downloading',
  meta: sampleMeta,
  progressByFile: {
    'model.onnx': { kind: 'downloading', bytesReceived: 0, bytesTotal: 25_000_000 },
    'tokenizer.json': { kind: 'waiting' },
    'tokenizer_config.json': { kind: 'waiting' },
  },
})
export const Downloading_MidFlight = story({
  kind: 'downloading',
  meta: sampleMeta,
  progressByFile: {
    'model.onnx': { kind: 'downloading', bytesReceived: 18_000_000, bytesTotal: 25_000_000 },
    'tokenizer.json': { kind: 'waiting' },
    'tokenizer_config.json': { kind: 'waiting' },
  },
})
export const Downloading_Final = story({
  kind: 'downloading',
  meta: sampleMeta,
  progressByFile: {
    'model.onnx': { kind: 'done' },
    'tokenizer.json': { kind: 'done' },
    'tokenizer_config.json': { kind: 'downloading', bytesReceived: 2_000, bytesTotal: 3_000 },
  },
})

export const Verifying_AllPending = story({
  kind: 'verifying',
  meta: sampleMeta,
  verifyByFile: {
    'model.onnx': 'pending',
    'tokenizer.json': 'pending',
    'tokenizer_config.json': 'pending',
  },
})
export const Verifying_Partial = story({
  kind: 'verifying',
  meta: sampleMeta,
  verifyByFile: {
    'model.onnx': 'ok',
    'tokenizer.json': 'ok',
    'tokenizer_config.json': 'pending',
  },
})

export const Done = story({ kind: 'done', meta: sampleMeta, modelId: 'Xenova/all-MiniLM-L6-v2' })

const failed = (reason: FailReason): Story => story({ kind: 'failed', meta: sampleMeta, reason })

export const Failed_CardFetch = failed({
  kind: 'card-fetch-failed',
  message: 'Network unreachable (no response after 3 retries)',
})
export const Failed_Resolve = failed({
  kind: 'resolve-failed',
  cause: 'not-found',
  message: 'Model not found on huggingface.co',
})
export const Failed_Download = failed({
  kind: 'download-failed',
  failingFile: 'model.onnx',
  code: 'network',
  detail: 'connection reset by peer',
})
export const Failed_Validation = failed({
  kind: 'validation-failed',
  missingFiles: ['tokenizer.json', 'tokenizer_config.json'],
})
export const Failed_HashMismatch = failed({
  kind: 'hash-mismatch',
  failingFile: 'tokenizer.json',
})
export const Failed_SmokeTest = failed({
  kind: 'smoke-test-failed',
  ep: 'nnapi',
})
export const Failed_Persist = failed({
  kind: 'persist-failed',
  message: 'ENOSPC: no space left on device',
})

// ThemeMatrix routes each row's modal through a per-row PortalHost
// named after the theme id. The Dialog primitive normally portals
// to the app's default host (one global root, one theme via the
// Storybook toolbar). Per-row hosts keep each modal inside its
// themed wrapper so every theme paints simultaneously.
export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-6">
      {themes.map((t) => {
        const hostName = `embedder-download-theme-${t.id}`
        return (
          <View
            key={t.id}
            // @ts-expect-error — dataSet is RN-Web only.
            dataSet={{ theme: t.id }}
            className="rounded-md bg-bg-base p-4"
            style={{ width: 600, minHeight: 480 }}
          >
            <Text variant="muted" size="sm" className="mb-2">
              {t.name}
            </Text>
            <EmbedderDownloadDialogView
              open
              portalHost={hostName}
              state={{
                kind: 'license',
                meta: sampleMeta,
                licenseText: APACHE_2,
                licenseName: 'Apache 2.0',
                licenseKind: 'license',
                variant: 'catalog',
              }}
              {...handlers}
            />
            <PortalHost name={hostName} />
          </View>
        )
      })}
    </View>
  ),
}
