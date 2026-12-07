// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { installedModelRunsStore } from './installed-model-runs'

const LISTED = [{ dirName: 'acme--a' }, { dirName: 'acme--b' }]
const PASSED = { ok: true, dim: 384, ms: 5 } as const

const runs = () => installedModelRunsStore.getState()

describe('installedModelRunsStore — a provider change', () => {
  beforeEach(() => {
    installedModelRunsStore.__reset()
  })

  it('settles onto the change it started', () => {
    const settle = installedModelRunsStore.startEpChange('acme--a', 'nnapi')
    expect(runs().epChanges).toEqual({ 'acme--a': { status: 'testing', ep: 'nnapi' } })

    settle({ status: 'refused', message: 'refused' })

    expect(runs().epChanges).toEqual({ 'acme--a': { status: 'refused', message: 'refused' } })
  })

  it("doesn't settle onto a later change of the folder", () => {
    const settleFirst = installedModelRunsStore.startEpChange('acme--a', 'nnapi')
    installedModelRunsStore.startEpChange('acme--a', 'cpu')

    settleFirst({ status: 'refused', message: 'refused' })

    expect(runs().epChanges).toEqual({ 'acme--a': { status: 'testing', ep: 'cpu' } })
  })

  it("doesn't bring back a change a listing dropped", () => {
    const settle = installedModelRunsStore.startEpChange('acme--gone', 'nnapi')
    installedModelRunsStore.keepListed(LISTED, 1)

    settle({ status: 'saved', ep: 'nnapi', refresh: 2 })

    expect(runs().epChanges).toEqual({})
  })

  it('keeps a saved pick through a listing whose scan began before the write', () => {
    installedModelRunsStore.startEpChange(
      'acme--a',
      'nnapi',
    )({
      status: 'saved',
      ep: 'nnapi',
      refresh: 7,
    })
    const before = runs()

    installedModelRunsStore.keepListed(LISTED, 6)

    expect(runs()).toBe(before)
  })

  it.each([7, 9])('drops a saved pick of scan 7 once scan %i lands', (landed) => {
    installedModelRunsStore.startEpChange(
      'acme--a',
      'nnapi',
    )({
      status: 'saved',
      ep: 'nnapi',
      refresh: 7,
    })

    installedModelRunsStore.keepListed(LISTED, landed)

    expect(runs().epChanges).toEqual({})
  })

  it('keeps a change under test and a refusal while their folder is listed', () => {
    installedModelRunsStore.startEpChange('acme--a', 'nnapi')
    installedModelRunsStore.startEpChange(
      'acme--b',
      'nnapi',
    )({
      status: 'refused',
      message: 'refused',
    })
    const before = runs()

    installedModelRunsStore.keepListed(LISTED, 50)

    expect(runs()).toBe(before)
  })

  it('drops every change of a folder the listing no longer holds', () => {
    installedModelRunsStore.startEpChange('acme--a', 'nnapi')
    installedModelRunsStore.startEpChange(
      'acme--gone',
      'nnapi',
    )({
      status: 'refused',
      message: 'refused',
    })
    installedModelRunsStore.startEpChange(
      'acme--gone-too',
      'nnapi',
    )({
      status: 'saved',
      ep: 'nnapi',
      refresh: 9,
    })

    installedModelRunsStore.keepListed(LISTED, 1)

    expect(runs().epChanges).toEqual({ 'acme--a': { status: 'testing', ep: 'nnapi' } })
  })
})

describe('installedModelRunsStore — a Test', () => {
  beforeEach(() => {
    installedModelRunsStore.__reset()
  })

  it('settles onto the run it started', () => {
    const settle = installedModelRunsStore.startTest('acme--a')
    expect(runs().testRuns).toEqual({ 'acme--a': { status: 'running' } })

    settle(PASSED)

    expect(runs().testRuns).toEqual({ 'acme--a': { status: 'done', result: PASSED } })
  })

  it("doesn't settle onto a later run of the folder", () => {
    const settleFirst = installedModelRunsStore.startTest('acme--a')
    installedModelRunsStore.startTest('acme--a')

    settleFirst(PASSED)

    expect(runs().testRuns).toEqual({ 'acme--a': { status: 'running' } })
  })

  it('drops the runs of folders the listing no longer holds', () => {
    installedModelRunsStore.startTest('acme--a')
    installedModelRunsStore.startTest('acme--gone')(PASSED)

    installedModelRunsStore.keepListed(LISTED, 1)

    expect(runs().testRuns).toEqual({ 'acme--a': { status: 'running' } })
  })

  it("doesn't bring back a run a listing dropped", () => {
    const settle = installedModelRunsStore.startTest('acme--gone')
    installedModelRunsStore.keepListed(LISTED, 1)

    settle(PASSED)

    expect(runs().testRuns).toEqual({})
  })

  it('keeps its state when every folder is still listed', () => {
    installedModelRunsStore.startTest('acme--a')(PASSED)
    installedModelRunsStore.startTest('acme--b')
    const before = runs()

    installedModelRunsStore.keepListed(LISTED, 1)

    expect(runs()).toBe(before)
  })
})

describe("installedModelRunsStore — a row's reads", () => {
  beforeEach(() => {
    installedModelRunsStore.__reset()
  })
  afterEach(() => {
    cleanup()
  })

  it("follows the folder's change and Test", () => {
    const { result } = renderHook(() => ({
      epChange: installedModelRunsStore.useEpChange('acme--a'),
      testRun: installedModelRunsStore.useTestRun('acme--a'),
    }))
    expect(result.current).toEqual({ epChange: undefined, testRun: undefined })

    act(() => {
      installedModelRunsStore.startEpChange('acme--a', 'nnapi')
      installedModelRunsStore.startTest('acme--b')
    })

    expect(result.current).toEqual({
      epChange: { status: 'testing', ep: 'nnapi' },
      testRun: undefined,
    })
  })

  // A folder name is the key: one named like an Object.prototype member reads as no entry.
  it.each(['constructor', 'toString', '__proto__'])(
    'reads nothing for a folder named %s',
    (dir) => {
      const { result } = renderHook(() => ({
        epChange: installedModelRunsStore.useEpChange(dir),
        testRun: installedModelRunsStore.useTestRun(dir),
      }))

      expect(result.current).toEqual({ epChange: undefined, testRun: undefined })
    },
  )
})
