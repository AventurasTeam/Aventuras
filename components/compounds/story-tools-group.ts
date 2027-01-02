import type { ActionEntry, ActionGroup } from '@/components/compounds/actions-menu'
import { t } from '@/lib/i18n'
import type { CloseModalRequest, LeadPickerRequest } from '@/lib/stores'

export type StoryToolsInput = {
  branchId: string
  /** The run gate's reason while it holds; every entry disables with it. */
  gateReason: string | undefined
  hasCharacter: boolean
  openLeadPicker: (request: LeadPickerRequest) => void
  /** Omitted for a story that isn't open, which has no chapter to close here. */
  close?: {
    branchId: string
    canClose: boolean
    openCloseModal: (request: CloseModalRequest) => void
  }
}

/** actions-menu.md → Curated core; undefined when no entry applies here. */
export function buildStoryToolsGroup(input: StoryToolsInput): ActionGroup | undefined {
  const { branchId, gateReason, hasCharacter, openLeadPicker, close } = input
  const gate = { disabled: gateReason != null, disabledReason: gateReason }
  // actions-menu.md → Gating: nothing to act on hides an entry; a run in flight disables it.
  const entries: ActionEntry[] = []
  if (hasCharacter)
    entries.push({
      id: 'set-lead',
      label: t('chrome.storyTools.setLead'),
      ...gate,
      opensSheet: true,
      onActivate: () => openLeadPicker({ branchId }),
    })
  if (close?.canClose === true)
    entries.push({
      id: 'close-chapter',
      label: t('chrome.storyTools.closeChapter'),
      ...gate,
      onActivate: () => close.openCloseModal({ branchId: close.branchId }),
    })
  if (entries.length === 0) return undefined
  return { id: 'story-tools', header: t('chrome.storyTools.header'), entries }
}
