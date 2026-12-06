import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

import { __setMainPlatformForTest } from './execution-providers'
import { embed } from './service'

const transformers = vi.hoisted(() => ({
  env: { allowRemoteModels: true },
  pipeline: vi.fn(),
}))

// Its own file: this replaces transformers.js for every test here, which service.test.ts's
// counted-factory tests must not see.
vi.mock('@huggingface/transformers', () => transformers)
vi.mock('electron', () => ({ app: { getPath: () => '/unused-userdata' } }))

const ROOT = mkdtempSync(join(tmpdir(), 'ave-service-options-'))

function fakePipeline() {
  return Object.assign(
    async (texts: string[]) => ({ tolist: () => texts.map(() => [1, 0]), dims: [texts.length, 2] }),
    { tokenizer: (text: string) => ({ input_ids: { dims: [1, text.length] } }) },
  )
}

function modelFolder(name: string, runtime?: string): string {
  const dir = join(ROOT, name)
  mkdirSync(dir, { recursive: true })
  if (runtime !== undefined) writeFileSync(join(dir, 'runtime.json'), runtime)
  return dir
}

afterEach(() => {
  __setMainPlatformForTest(null)
  transformers.pipeline.mockReset()
})

afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

describe('the options every pipeline is built with', () => {
  it('loads the flat layout as fp32, local only, with the CPU arena off and the CPU EP', async () => {
    const dir = modelFolder('acme--cpu-model')
    transformers.pipeline.mockResolvedValue(fakePipeline())

    await expect(embed({ modelDir: dir, texts: ['a'] })).resolves.toMatchObject({ ok: true })

    expect(transformers.pipeline).toHaveBeenCalledTimes(1)
    expect(transformers.pipeline).toHaveBeenCalledWith('feature-extraction', dir, {
      local_files_only: true,
      subfolder: '',
      model_file_name: 'model',
      use_external_data_format: false,
      dtype: 'fp32',
      session_options: { enableCpuMemArena: false, executionProviders: ['cpu'] },
    })
    expect(transformers.env.allowRemoteModels).toBe(false)
  })

  it('keeps the arena off and leaves device unset under a non-CPU EP from runtime.json', async () => {
    __setMainPlatformForTest('darwin')
    const dir = modelFolder('acme--coreml-model', JSON.stringify({ ep: 'coreml', source: 'user' }))
    transformers.pipeline.mockResolvedValue(fakePipeline())

    await embed({ modelDir: dir, texts: ['a'] })

    expect(transformers.pipeline).toHaveBeenCalledWith(
      'feature-extraction',
      dir,
      expect.objectContaining({
        dtype: 'fp32',
        session_options: { enableCpuMemArena: false, executionProviders: ['coreml'] },
      }),
    )
    expect(transformers.pipeline.mock.calls[0]?.[2]).not.toHaveProperty('device')
  })
})
