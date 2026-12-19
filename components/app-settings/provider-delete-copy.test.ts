import { describe, expect, it } from 'vitest'

import type { ProviderDeletionBlockers, ProviderDeletionStory } from '@/lib/actions'

import { providerDeleteCopy } from './provider-delete-copy'

const NAME = 'Local llama.cpp'
const NO_BLOCKERS: ProviderDeletionBlockers = { isDefault: false, appEmbedder: false, stories: [] }

function stories(...titles: string[]): ProviderDeletionStory[] {
  return titles.map((title, index) => ({ id: `story_${index + 1}`, title }))
}

function blocked(blockers: Partial<ProviderDeletionBlockers>) {
  return providerDeleteCopy(NAME, { status: 'blocked', blockers: { ...NO_BLOCKERS, ...blockers } })
}

function clear(profileIds: string[], overriding: ProviderDeletionStory[]) {
  return providerDeleteCopy(NAME, {
    status: 'clear',
    impact: { profileIds, stories: overriding },
  })
}

describe('providerDeleteCopy — the blocker', () => {
  it('titles the dialog with the provider and names the default', () => {
    expect(blocked({ isDefault: true })).toEqual({
      kind: 'blocker',
      title: 'Can\'t delete "Local llama.cpp" yet',
      lines: [
        "It's the default provider. Pick a different default in App Settings → Providers → Default before deleting it.",
      ],
    })
  })

  it("names the app's embedder", () => {
    expect(blocked({ appEmbedder: true }).lines).toEqual([
      "It's the default embedder for new stories. Pick another in App Settings → Memory before deleting it.",
    ])
  })

  it('names a lone story embedding through it in the singular', () => {
    expect(blocked({ stories: stories('The Long Night') }).lines).toEqual([
      'The story "The Long Night" embeds through it. Switch its embedder in Story Settings → Memory before deleting it.',
    ])
  })

  it('yields one list for several blockers: the default, the embedder, then the stories', () => {
    expect(
      blocked({
        isDefault: true,
        appEmbedder: true,
        stories: stories('Ash and Ember', 'Far Shore'),
      }).lines,
    ).toEqual([
      "It's the default provider. Pick a different default in App Settings → Providers → Default before deleting it.",
      "It's the default embedder for new stories. Pick another in App Settings → Memory before deleting it.",
      '2 stories embed through it: "Ash and Ember", "Far Shore". Switch their embedders in Story Settings → Memory before deleting it.',
    ])
  })

  it('names three stories in the order the inspection gave, then counts the rest', () => {
    expect(
      blocked({
        stories: stories(
          'Salt Road',
          'Ash and Ember',
          'The Long Night',
          'Quiet Harbour',
          'Far Shore',
        ),
      }).lines,
    ).toEqual([
      '5 stories embed through it: "Salt Road", "Ash and Ember", "The Long Night", +2 more. Switch their embedders in Story Settings → Memory before deleting it.',
    ])
  })

  it('counts a fourth story as +1 more', () => {
    expect(blocked({ stories: stories('A', 'B', 'C', 'D') }).lines).toEqual([
      '4 stories embed through it: "A", "B", "C", +1 more. Switch their embedders in Story Settings → Memory before deleting it.',
    ])
  })

  it('reads a blank and a whitespace-only title as Untitled story', () => {
    expect(blocked({ stories: stories('', '   ') }).lines).toEqual([
      '2 stories embed through it: "Untitled story", "Untitled story". Switch their embedders in Story Settings → Memory before deleting it.',
    ])
  })
})

describe('providerDeleteCopy — the confirm', () => {
  it('titles the dialog as a question naming the provider', () => {
    expect(clear(['prof_a'], []).title).toBe('Delete provider "Local llama.cpp"?')
    expect(clear(['prof_a'], []).kind).toBe('confirm')
  })

  it('reads one profile and one story in the singular', () => {
    expect(clear(['prof_a'], stories('The Long Night')).lines).toEqual([
      '1 model profile uses this provider. Its model selection will fail at next use.',
      '1 story has model overrides on this provider: "The Long Night". Its overridden slots will fail at next use.',
    ])
  })

  it('names three of five stories in the order the inspection gave, then +2 more', () => {
    expect(
      clear(
        ['prof_a', 'prof_b'],
        stories('Salt Road', 'Ash and Ember', 'The Long Night', 'Quiet Harbour', 'Far Shore'),
      ).lines,
    ).toEqual([
      '2 model profiles use this provider. Their model selection will fail at next use.',
      '5 stories have model overrides on this provider: "Salt Road", "Ash and Ember", "The Long Night", +2 more. Their overridden slots will fail at next use.',
    ])
  })

  it('adds no count when exactly three stories override it', () => {
    expect(clear([], stories('A', 'B', 'C')).lines).toEqual([
      '3 stories have model overrides on this provider: "A", "B", "C". Their overridden slots will fail at next use.',
    ])
  })

  it('counts a fourth story as +1 more', () => {
    expect(clear([], stories('A', 'B', 'C', 'D')).lines).toEqual([
      '4 stories have model overrides on this provider: "A", "B", "C", +1 more. Their overridden slots will fail at next use.',
    ])
  })

  it('omits the profiles line when no profile names it', () => {
    expect(clear([], stories('The Long Night')).lines).toEqual([
      '1 story has model overrides on this provider: "The Long Night". Its overridden slots will fail at next use.',
    ])
  })

  it('omits the stories line when no story overrides it', () => {
    expect(clear(['prof_a', 'prof_b'], []).lines).toEqual([
      '2 model profiles use this provider. Their model selection will fail at next use.',
    ])
  })

  it("reads This can't be undone. alone when nothing names it", () => {
    expect(clear([], []).lines).toEqual(["This can't be undone."])
  })

  it('reads a whitespace-only title as Untitled story', () => {
    expect(clear([], stories('  ')).lines).toEqual([
      '1 story has model overrides on this provider: "Untitled story". Its overridden slots will fail at next use.',
    ])
  })
})
