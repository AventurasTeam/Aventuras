import { describe, expect, it } from 'vitest'

import {
  importSetProblem as mainImportSetProblem,
  isValidModelId as mainIsValidModelId,
} from '@/electron/embedder/import-rules'

import { isValidModelId } from './hf-model'
import { importSetProblem, type ImportSetProblem } from './import-set'

const SET = ['model_quantized.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']

const named = (names: readonly string[]): { name: string }[] => names.map((name) => ({ name }))

const SET_CASES: [string, string[], ImportSetProblem | null][] = [
  ['a complete set', SET, null],
  [
    'a set with a sidecar and a numbered shard',
    [...SET, 'model_quantized.onnx_data', 'model_quantized.onnx_data_1'],
    null,
  ],
  [
    'a graph whose own name main could not write: it lands as model.onnx',
    ['my model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    null,
  ],
  ['no graph', SET.slice(1), { kind: 'graph-count', count: 0 }],
  ['two graphs', [...SET, 'model.onnx'], { kind: 'graph-count', count: 2 }],
  [
    'two graphs and a missing JSON file: the graph count comes first',
    ['model.onnx', 'model_fp16.onnx', 'config.json'],
    { kind: 'graph-count', count: 2 },
  ],
  [
    'a missing tokenizer.json',
    SET.filter((name) => name !== 'tokenizer.json'),
    { kind: 'missing', files: ['tokenizer.json'] },
  ],
  [
    'two missing JSON files',
    ['model.onnx', 'config.json'],
    { kind: 'missing', files: ['tokenizer.json', 'tokenizer_config.json'] },
  ],
  [
    'a file an install cannot use',
    [...SET, 'README.md'],
    { kind: 'unexpected', files: ['README.md'] },
  ],
  [
    'a sidecar whose name main cannot write',
    [...SET, 'my model.onnx_data'],
    { kind: 'unexpected', files: ['my model.onnx_data'] },
  ],
  [
    'a JSON file picked twice',
    [...SET, 'config.json'],
    { kind: 'unexpected', files: ['config.json'] },
  ],
]

describe('importSetProblem', () => {
  it.each(SET_CASES)('reads %s', (_label, names, expected) => {
    expect(importSetProblem(named(names))).toEqual(expected)
  })

  // electron/ and lib/ share no imports, so main refuses a stage by its own copy.
  it.each(SET_CASES)("agrees with main's copy on %s", (_label, names, expected) => {
    expect(mainImportSetProblem(named(names))).toEqual(expected)
  })
})

const ID_CASES: [string, boolean][] = [
  ['acme/model', true],
  ['Xenova/all-MiniLM-L6-v2', true],
  ['a.b/c_d-1', true],
  ['../escape', false],
  ['acme/..', false],
  ['acme/mo..del', false],
  ['.acme/model', false],
  ['acme/model.', false],
  ['acme/a/b', false],
  ['acme/my model', false],
  ['acme', false],
  ['', false],
  ['..', false],
  ['a--b/c', false],
  ['a/b--c', false],
  ['a-/b', false],
  ['a/-b', false],
  ['-a/b', false],
  ['a/b-', false],
  ['a/b.', false],
  ['a-b/c-d', true],
]

describe("main's model-id rule", () => {
  it.each(ID_CASES)('reads %s as %s, as the renderer does', (id, valid) => {
    expect(mainIsValidModelId(id)).toBe(valid)
    expect(isValidModelId(id)).toBe(valid)
  })
})
