// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  failedWalks,
  type HeldEditsWalk,
  type Values,
  type WalkedSection,
} from '@/components/settings/__tests__/held-edits-walk'
import { editsToSave } from '@/components/settings/use-held-edits'
import type { ModelProfile, ProviderInstance } from '@/lib/db'

import type { HeldCard } from './use-card-edits'
import { useProfileDrafts } from './use-profile-drafts'
import { useProviderDrafts } from './use-provider-drafts'

const session = vi.hoisted(() => ({ saving: false }))
vi.mock('./save-session', () => ({ useAppSettingsSaveSession: () => session }))

const RUNS = 400

const CLOUD: ProviderInstance = {
  id: 'prov_cloud',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-0001',
  favoriteModelIds: [],
}
const FAST: ModelProfile = { id: 'prof_fast', kind: 'agent', name: 'Fast tasks' }

afterEach(cleanup)

const walk = (fields: string[], mount: HeldEditsWalk['mount']) =>
  failedWalks(RUNS, { fields, mount, savesAs: (value) => value.trim() })

type Drafts<TCard, TDraft, TFields extends object> = {
  held: ReadonlyMap<string, HeldCard<TCard, TFields>>
  draftFor: (card: TCard) => TDraft
  setDraft: (card: TCard, next: TDraft) => void
  resetDraft: (cardId: string) => void
}

/** One card's drafts as a walk drives them, over `cardOf` each render's stored values. */
function mountCard<TCard extends { id: string }, TDraft, TFields extends object>(
  useDrafts: (stored: readonly TCard[]) => Drafts<TCard, TDraft, TFields>,
  cardOf: (stored: Values) => TCard,
  shownOf: (draft: TDraft) => Values,
) {
  return (stored: Values): WalkedSection => {
    session.saving = false
    let card = cardOf(stored)
    const view = renderHook(({ cards }) => useDrafts(cards), { initialProps: { cards: [card] } })
    const drafts = () => view.result.current
    return {
      draft: () => shownOf(drafts().draftFor(card)),
      snapshot: () => {
        const held = drafts().held.get(card.id)
        return held === undefined ? {} : (editsToSave(held) as Values)
      },
      edit: (field, value) =>
        drafts().setDraft(card, { ...drafts().draftFor(card), [field]: value }),
      reset: () => drafts().resetDraft(card.id),
      render: (next, saving) => {
        session.saving = saving
        card = cardOf(next)
        view.rerender({ cards: [card] })
      },
    }
  }
}

describe('random edits of one card, Saves and writes from elsewhere', () => {
  it('leave what was typed or what is stored on a provider card', () => {
    const mount = mountCard(
      useProviderDrafts,
      (stored): ProviderInstance => ({ ...CLOUD, ...stored }),
      ({ displayName, endpoint }) => ({ displayName, endpoint }),
    )

    expect(walk(['displayName', 'endpoint'], mount)).toEqual([])
  })

  it('leave what was typed or what is stored on a profile card', () => {
    const mount = mountCard(
      useProfileDrafts,
      (stored): ModelProfile => ({ ...FAST, ...stored }),
      ({ name, description }) => ({ name, description }),
    )

    expect(walk(['name', 'description'], mount)).toEqual([])
  })
})
