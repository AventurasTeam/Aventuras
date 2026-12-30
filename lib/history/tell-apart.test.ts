import { describe, expect, it } from 'vitest'

import { tellRefsApart, tellViewersApart, type Named } from './tell-apart'

const live = (name: string): Named => ({ name, deleted: false, standIn: false })
const deleted = (name: string): Named => ({ name, deleted: true, standIn: false })
const unresolved = (name: string): Named => ({ name, deleted: false, standIn: true })

const told = (named: Record<string, Named>) =>
  Object.fromEntries(tellRefsApart(new Map(Object.entries(named))))

describe('tellRefsApart', () => {
  it('leaves names that read differently as they are, case included', () => {
    expect(told({ fac_aaaa: live('Iron Pact'), fac_bbbb: live('Iron pact') })).toEqual({
      fac_aaaa: 'Iron Pact',
      fac_bbbb: 'Iron pact',
    })
  })

  it('gives names that differ only in spacing or Unicode form their ids', () => {
    expect(told({ fac_aaaa: live('Iron Pact'), fac_bbbb: live('Iron  Pact') })).toEqual({
      fac_aaaa: 'Iron Pact (#aaaa)',
      fac_bbbb: 'Iron  Pact (#bbbb)',
    })
    expect(told({ char_aaaa: live('Eldr\u00e1'), char_bbbb: live('Eldra\u0301') })).toEqual({
      char_aaaa: 'Eldr\u00e1 (#aaaa)',
      char_bbbb: 'Eldra\u0301 (#bbbb)',
    })
  })

  it.each(['none', 'Unknown row', 'Top level', 'Unknown', ' Top  level '])(
    'gives a name that reads as the stand-in word %j its id, alone',
    (name) => {
      expect(told({ loc_aaaa: live(name) })).toEqual({ loc_aaaa: `${name} (#aaaa)` })
    },
  )

  it('leaves the stand-in of one unresolved id bare', () => {
    expect(told({ fac_aaaa: unresolved('Unknown row'), fac_bbbb: live('Iron Pact') })).toEqual({
      fac_aaaa: 'Unknown row',
      fac_bbbb: 'Iron Pact',
    })
  })

  it('tells a deleted name from a live one spelled like its deleted form', () => {
    expect(told({ item_aaaa: deleted('Rope'), item_bbbb: live('Rope (deleted)') })).toEqual({
      item_aaaa: 'Rope (deleted, #aaaa)',
      item_bbbb: 'Rope (deleted) (#bbbb)',
    })
  })

  it("repeats until a name ending in another's short id differs, and one ending in that", () => {
    expect(
      told({
        item_a1b2: live('Silver coin'),
        item_c3d4: live('Silver coin'),
        item_e5f6: live('Silver coin (#a1b2)'),
        item_g7h8: live('Silver coin (#a1b2) (#e5f6)'),
      }),
    ).toEqual({
      item_a1b2: 'Silver coin (#a1b2)',
      item_c3d4: 'Silver coin (#c3d4)',
      item_e5f6: 'Silver coin (#a1b2) (#e5f6)',
      item_g7h8: 'Silver coin (#a1b2) (#e5f6) (#g7h8)',
    })
  })
})

describe('tellViewersApart', () => {
  const IDS = ['char_aaaa', 'char_bbbb'] as const

  it('gives two ends of one name their ids', () => {
    expect(tellViewersApart(IDS, { a: 'Kael', b: 'Kael' })).toEqual({
      a: 'Kael (#aaaa)',
      b: 'Kael (#bbbb)',
    })
  })

  it('leaves two names that differ, and an unnamed end', () => {
    expect(tellViewersApart(IDS, { a: 'Aria', b: 'Kael' })).toEqual({ a: 'Aria', b: 'Kael' })
    expect(tellViewersApart(IDS, { a: null, b: 'Kael' })).toEqual({ a: null, b: 'Kael' })
    expect(tellViewersApart(IDS, { a: null, b: null })).toEqual({ a: null, b: null })
  })

  it("gives an end named like an unnamed end's stand-in its id", () => {
    expect(tellViewersApart(IDS, { a: 'Character B', b: null })).toEqual({
      a: 'Character B (#aaaa)',
      b: null,
    })
    expect(tellViewersApart(IDS, { a: null, b: 'Character A' })).toEqual({
      a: null,
      b: 'Character A (#bbbb)',
    })
  })
})
