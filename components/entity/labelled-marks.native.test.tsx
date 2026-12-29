// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BranchNavigator } from '@/components/reader/branch-navigator'
import { HappeningPeekBody } from '@/components/reader/peek/happening-peek-body'
import { ScreenShell } from '@/components/shells/screen-shell'
import type { ChapterProgress } from '@/lib/chapters'
import type { Happening } from '@/lib/db'
import { t } from '@/lib/i18n'

import { EntityKindIcon } from './entity-kind-icon'

// What Android gets and a story can't see: RN Web drops these props before the DOM.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  type Props = {
    children?: ReactNode
    accessibilityRole?: string
    role?: string
    accessible?: boolean
    collapsable?: boolean
    accessibilityLabel?: string
    'aria-label'?: string
  }
  const element = (props: Props) => (
    <div
      role={props.role ?? props.accessibilityRole?.replace('image', 'img')}
      aria-label={props['aria-label'] ?? props.accessibilityLabel}
      data-accessible={props.accessible}
      data-collapsable={props.collapsable}
    >
      {props.children}
    </div>
  )
  return { ...rn, View: element, Pressable: element }
})
vi.mock('react-native-gesture-handler', () => ({ ScrollView: null }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
// Stubbed: these ship JSX or native code the unit bundler can't load, and none is under test.
vi.mock('lucide-react-native', () => new Proxy({}, { get: () => null, has: () => true }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/reason-tooltip', () => ({
  ReasonTooltip: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/popover', () => ({
  Popover: null,
  PopoverContent: null,
  PopoverTrigger: null,
}))
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ children }: { children: ReactNode }) => children,
  SheetContent: ({ children }: { children: ReactNode }) => children,
  SheetTrigger: () => null,
}))
vi.mock('@/components/ui/tag', () => ({
  Tag: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('@/components/compounds/memory-run-banner', () => ({ MemoryRunBanner: () => null }))
vi.mock('@/components/compounds/chapter-progress-bar', () => ({
  ChapterProgressBar: () => null,
  clampPercent: (percent: number) => percent,
}))
vi.mock('@/components/reader/branch-chip', () => ({
  BranchChip: () => null,
  BranchNavigatorAnchor: () => null,
}))
vi.mock('@/components/reader/branch-rename-input', () => ({ BranchRenameInput: () => null }))

afterEach(cleanup)

const HAPPENING = {
  id: 'hap_1',
  title: 'The ford at dusk',
  commonKnowledge: 1,
} as Happening

const PROGRESS: ChapterProgress = {
  tokens: 400,
  threshold: 1000,
  percent: 40,
  tone: 'success',
  canClose: false,
  startEntryId: null,
}

// lessons-learned/android-flattens-labelled-views.md
describe('a mark inside a pressable', () => {
  // `accessible` would make it a stop of its own and take it out of the press's name.
  function expectReadByItsPress(mark: HTMLElement) {
    expect(mark.dataset.collapsable).toBe('false')
    expect(mark.dataset.accessible).toBeUndefined()
  }

  it('keeps an entity kind for the row to read', () => {
    render(<EntityKindIcon kind="location" />)
    expectReadByItsPress(screen.getByRole('img', { name: t('kinds.location') }))
  })

  it("keeps the current branch's mark for its row to read", () => {
    render(
      <BranchNavigator
        rows={[
          { id: 'br_main', name: 'Main' },
          { id: 'br_fork', name: 'The road not taken' },
        ]}
        currentBranchId="br_fork"
        chip={null}
        paused={false}
        onSwitch={() => {}}
        onRename={async () => {}}
      />,
    )
    const mark = screen.getByRole('img', { name: t('reader:branches.current') })
    expectReadByItsPress(mark)
    const press = mark.closest<HTMLElement>('[role="button"]')!
    expect(within(press).getByText('The road not taken')).toBeTruthy()
    expect(press.getAttribute('aria-label')).toBeNull()
  })
})

describe('a mark that stands alone', () => {
  it("is a stop of its own on a happening's peek", () => {
    render(
      <HappeningPeekBody
        happening={HAPPENING}
        involved={0}
        aware={0}
        entryIndex={{ state: 'reading' }}
      />,
    )
    const mark = screen.getByRole('img', { name: t('plot:commonKnowledgeMarker') })
    expect(mark.dataset.accessible).toBe('true')
  })

  it("is a stop of its own as the reader's chapter progress", () => {
    render(
      <ScreenShell variant="in-story" chapterProgress={PROGRESS}>
        {null}
      </ScreenShell>,
    )
    const bar = screen.getByRole('progressbar', { name: t('chrome.chapterProgress') })
    expect(bar.dataset.accessible).toBe('true')
  })
})
