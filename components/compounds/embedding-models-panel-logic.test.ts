import { describe, expect, it } from 'vitest'

import {
  keepListedFolders,
  keepUnsettledListed,
  type EpChanges,
} from './embedding-models-panel-logic'

const LISTED = [{ dirName: 'acme--a' }, { dirName: 'acme--b' }]

describe('keepUnsettledListed', () => {
  it('keeps a saved pick through a listing whose scan began before the write', () => {
    const changes: EpChanges = { 'acme--a': { status: 'saved', ep: 'nnapi', refresh: 7 } }

    expect(keepUnsettledListed(changes, LISTED, 6)).toBe(changes)
  })

  it('drops a saved pick once the scan begun after the write, or a later one, lands', () => {
    const changes: EpChanges = { 'acme--a': { status: 'saved', ep: 'nnapi', refresh: 7 } }

    expect(keepUnsettledListed(changes, LISTED, 7)).toEqual({})
    expect(keepUnsettledListed(changes, LISTED, 9)).toEqual({})
  })

  it('keeps a change under test and a refusal while their folder is listed', () => {
    const changes: EpChanges = {
      'acme--a': { status: 'testing', ep: 'xnnpack' },
      'acme--b': { status: 'refused', message: 'refused' },
    }

    expect(keepUnsettledListed(changes, LISTED, 50)).toBe(changes)
  })

  it('drops every change of a folder the listing no longer holds', () => {
    const changes: EpChanges = {
      'acme--a': { status: 'testing', ep: 'xnnpack' },
      'acme--gone': { status: 'refused', message: 'refused' },
      'acme--gone-too': { status: 'saved', ep: 'nnapi', refresh: 9 },
    }

    expect(keepUnsettledListed(changes, LISTED, 1)).toEqual({
      'acme--a': { status: 'testing', ep: 'xnnpack' },
    })
  })
})

describe('keepListedFolders', () => {
  it('drops the entries of folders the listing no longer holds', () => {
    expect(keepListedFolders({ 'acme--a': 'running', 'acme--gone': 'running' }, LISTED)).toEqual({
      'acme--a': 'running',
    })
  })

  it('returns its input when every folder is still listed', () => {
    const entries = { 'acme--a': 'running', 'acme--b': 'done' }

    expect(keepListedFolders(entries, LISTED)).toBe(entries)
  })
})
