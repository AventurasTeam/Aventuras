import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, expect, it } from 'vitest'

// A one-node Identity graph (float[1] x -> y, opset 13), small enough to embed.
const IDENTITY_GRAPH = Buffer.from(
  'CAg6NwoQCgF4EgF5IghJZGVudGl0eRIBZ1oPCgF4EgoKCAgBEgQKAggBYg8KAXkSCgoICAESBAoCCAFCAhAN',
  'base64',
)

const dirs: string[] = []

function modelDir(graph: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'ave-transformers-session-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ model_type: 'bert' }))
  writeFileSync(join(dir, 'model.onnx'), graph)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

// Guards patches/@huggingface__transformers.patch. transformers.js caches the process's first session
// build module-wide, so the corrupt build must come first; vitest gives each file its own process.
it('builds a valid session after the first session build in the process failed', async () => {
  const transformers = await import('@huggingface/transformers')
  transformers.env.allowRemoteModels = false
  const options = {
    local_files_only: true,
    subfolder: '',
    model_file_name: 'model',
    dtype: 'fp32',
    device: 'cpu',
  } as const

  await expect(
    transformers.AutoModel.from_pretrained(modelDir(Buffer.from('not an onnx graph')), options),
  ).rejects.toThrow('Protobuf parsing failed')

  const model = await transformers.AutoModel.from_pretrained(modelDir(IDENTITY_GRAPH), options)
  expect(model.sessions.model.inputNames).toEqual(['x'])
  await model.dispose()
})
