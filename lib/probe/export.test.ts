import { describe, expect, it } from 'vitest'

import { retrievalPartial } from '@/lib/retrieval/__tests__/outcome'

import { captureInput, failureCapture, successCapture } from './__tests__/fixtures'
import { compressPayload } from './compress'
import { CAPTURE_EXPORT_VERSION, captureExportFile } from './export'
import { buildCapturePayload } from './payload'
import { decodeCapture, type StoredCapture } from './read'

const FIRST_TAKE = 'pc_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const SECOND_TAKE = 'pc_92c41f07-0d1e-4a3b-8c5d-6e7f8091a2b3'

/** The capture as a view opens it: built, packed and unpacked again. */
function openedCapture(over: Parameters<typeof captureInput>[0] = {}): StoredCapture {
  const input = captureInput({ id: FIRST_TAKE, entryNumber: 46, ...over })
  const payload = buildCapturePayload(input)
  const bytes = compressPayload(payload)
  return decodeCapture([
    input.id,
    input.branchId,
    input.capturedAt,
    payload.capture_mode,
    payload.failure_reason,
    bytes.byteLength,
    bytes,
    null,
    input.actionId,
    input.targetEntryId,
  ])
}

const LIGHT = () => openedCapture()
const DEEP = () => openedCapture({ outcome: successCapture(undefined, 'deep') })
const FAILED = () =>
  openedCapture({
    outcome: failureCapture(
      { reason: 'call', detail: 'provider unreachable' },
      retrievalPartial({ stage: 'query_embed' }),
    ),
  })

describe('captureExportFile', () => {
  it("holds canon's five keys and no other", () => {
    const file: unknown = JSON.parse(captureExportFile(LIGHT()).contents)
    expect(Object.keys(file as object)).toEqual([
      'version',
      'id',
      'branch_id',
      'captured_at',
      'payload',
    ])
    expect(file).toMatchObject({
      version: CAPTURE_EXPORT_VERSION,
      id: FIRST_TAKE,
      branch_id: 'br_a',
      captured_at: 1000,
    })
    expect(CAPTURE_EXPORT_VERSION).toBe(1)
  })

  it.each([
    ['a light', LIGHT],
    ['a deep', DEEP],
    ["a failed retrieval's", FAILED],
  ])('carries %s capture whole', (_kind, open) => {
    const capture = open()
    const file = JSON.parse(captureExportFile(capture).contents) as { payload: unknown }
    expect(file.payload).toStrictEqual(capture.payload)
  })

  it("leaves a deep capture's vectors as the strings they are stored as", () => {
    const { payload } = JSON.parse(captureExportFile(DEEP()).contents) as Pick<
      StoredCapture,
      'payload'
    >
    expect(payload.capture_mode).toBe('deep')
    expect(payload.pools.lore[0].vector).toEqual(expect.any(String))
  })

  it('indents by two spaces', () => {
    const { contents } = captureExportFile(DEEP())
    expect(contents.startsWith('{\n  "version": 1,\n  "id": ')).toBe(true)
    expect(contents).toBe(JSON.stringify(JSON.parse(contents), null, 2))
  })

  it("is named after the capture's entry and the start of its id", () => {
    expect(captureExportFile(LIGHT()).fileName).toBe('probe-capture-46-3f9a2c11.json')
  })

  it('gives two takes of one action a name each', () => {
    const second = openedCapture({ id: SECOND_TAKE })
    expect(captureExportFile(second).fileName).toBe('probe-capture-46-92c41f07.json')
  })
})
