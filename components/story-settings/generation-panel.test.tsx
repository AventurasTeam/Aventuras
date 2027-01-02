// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Textarea } from '@/components/ui/textarea'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'

import { GenerationPanel } from './generation-panel'
import { StorySettingsSaveSessionProvider } from './save-session'

type FieldProps = Pick<ComponentProps<typeof Textarea>, 'accessibilityHint' | 'editable'>

const fields = vi.hoisted(() => new Map<string, unknown>())
const Nothing = vi.hoisted(() => () => null)
const Field = vi.hoisted(() => (props: { testID?: string }) => {
  fields.set(props.testID ?? '', props)
  return null
})

// RN Web drops `accessibilityHint`, so this pins what each text field is handed.
vi.mock('@/components/ui/input', () => ({ Input: Field }))
vi.mock('@/components/ui/textarea', () => ({ Textarea: Field }))
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/hooks/use-branch-lead', () => ({
  useBranchLead: () => ({ status: 'ready', lead: null, characters: [], retry: () => {} }),
  useRefetchBranchLeadOnFocus: () => {},
}))
vi.mock('./use-leadless-branch-count', () => ({ useLeadlessBranchCount: () => null }))
// Stubbed: these can't load here, and none is under test.
vi.mock('@/components/compounds/preset-browser', () => ({ PresetBrowser: Nothing }))
vi.mock('@/components/ui/alert-dialog', () => ({
  AlertDialog: Nothing,
  AlertDialogCancel: Nothing,
  AlertDialogContent: Nothing,
  AlertDialogDescription: Nothing,
  AlertDialogFooter: Nothing,
  AlertDialogHeader: Nothing,
  AlertDialogTitle: Nothing,
}))
vi.mock('@/components/ui/button', () => ({ Button: Nothing }))
vi.mock('@/components/ui/heading', () => ({ Heading: Nothing }))
vi.mock('@/components/ui/select', () => ({ Select: Nothing }))
vi.mock('@/components/ui/text', () => ({ Text: Nothing }))
vi.mock('./authoring-aids-panel', () => ({ AuthoringAidsPanel: Nothing }))
vi.mock('./lead-field', () => ({ LeadField: Nothing }))
vi.mock('./warn-box', () => ({ WarnBox: Nothing }))

const TEXT_FIELDS = [
  'definition-genre-label',
  'definition-genre-body',
  'definition-tone-label',
  'definition-tone-body',
  'definition-setting',
]

function mountPanel(held: boolean) {
  render(
    <StorySettingsSaveSessionProvider onCommit={async () => {}} confirmFlagged={false}>
      <GenerationPanel
        storyId="s1"
        branchId="b1"
        settings={STORY_SETTINGS_DEFAULTS}
        definition={{
          status: 'ok',
          definition: {
            mode: 'creative',
            narration: 'third',
            genre: { label: 'Noir', promptBody: 'Rain.' },
            tone: { label: 'Bleak', promptBody: 'Losses.' },
            setting: 'A harbour city.',
            calendarSystemId: 'gregorian',
            worldTimeOrigin: { year: 1948 },
          },
        }}
        storyStatus="active"
        hasTurns={false}
        active
        disabled={held}
        disabledReason={held ? 'A turn is running' : undefined}
      />
    </StorySettingsSaveSessionProvider>,
  )
  return TEXT_FIELDS.map((testID) => {
    const { editable, accessibilityHint } = fields.get(testID) as FieldProps
    return { testID, editable, accessibilityHint }
  })
}

afterEach(() => {
  cleanup()
  fields.clear()
})

describe("the definition's text fields", () => {
  it('speak why a run holds them, as a hint', () => {
    expect(mountPanel(true)).toEqual(
      TEXT_FIELDS.map((testID) => ({
        testID,
        editable: false,
        accessibilityHint: 'A turn is running',
      })),
    )
  })

  it('have no hint while they are live', () => {
    expect(mountPanel(false)).toEqual(
      TEXT_FIELDS.map((testID) => ({ testID, editable: true, accessibilityHint: undefined })),
    )
  })
})
