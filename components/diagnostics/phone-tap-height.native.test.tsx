// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ProbeSectionView } from '@/components/story-settings/probe-section'
import { JSONBlock } from '@/components/ui/json-block'
import type { Tier } from '@/hooks/use-tier'
import type { DensityValue } from '@/lib/density'
import { PROBE_VIEW_DEFAULTS } from '@/lib/stores'

import { RunAgedOut, EditUnplaced } from './inspector/detail-states'
import { CaptureCard } from './probe/capture-card'
import { CaptureFilterRow } from './probe/capture-filter-row'
import { CaptureHeaderView } from './probe/capture-header'
import { EmptyWithAction } from './probe/empty-with-action'
import { captureRow } from './probe/fixtures/capture-rows'
import { CAPTURES } from './probe/fixtures/captures'
import { QueriesSection } from './probe/sections/queries-section'
import { ValuesPanel } from './probe/simulate/values-panel'
import { storyDelta } from './stories/delta-fixtures'

// Yoga leaves a min-height over a shorter height out of the parent's size. RN Web drops
// className before the DOM, so the stubs below keep what each control is handed.
const layout = vi.hoisted(() => ({ tier: 'phone' as Tier, density: 'regular' as DensityValue }))
const handed = vi.hoisted(() => ({ classes: [] as string[] }))
const { none, through } = vi.hoisted(() => ({
  none: () => null,
  through: ({ children }: { children?: ReactNode }) => children,
}))

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android', select: () => undefined } }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => layout.tier }))
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: layout.density }) }))
vi.mock('@/components/ui/button', () => ({
  Button: ({ size, className }: { size?: string; className?: string }) => {
    handed.classes.push(`${size}: ${className ?? ''}`)
    return null
  },
}))
vi.mock('@/components/compounds/number-input', () => ({
  NumberInput: ({ className }: { className?: string }) => {
    handed.classes.push(`md: ${className ?? ''}`)
    return null
  },
}))
// Stubbed: chrome that ships JSX or Flow the unit bundler can't load, none of it under test.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('lucide-react-native', () => new Proxy({}, { get: () => null, has: () => true }))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/lib/clipboard', () => ({ copyText: none }))
vi.mock('expo-router', () => ({ useRouter: none }))
vi.mock('@/components/compounds/text-link', () => ({ TextLink: none }))
vi.mock('@/components/ui/inline-link', () => ({ InlineLink: none }))
vi.mock('@/components/ui/text', () => ({ Text: through }))
vi.mock('@/components/ui/tag', () => ({ Tag: through }))
vi.mock('@/components/ui/chip', () => ({ Chip: through }))
vi.mock('@/components/ui/heading', () => ({ Heading: none }))
vi.mock('@/components/ui/icon', () => ({ Icon: none }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: none }))
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: none }))
vi.mock('@/components/ui/scroll-component', () => ({ ContextScrollView: through }))
vi.mock('@/components/compounds/toolbar', () => ({ Toolbar: { Sort: none } }))
vi.mock('@/components/compounds/switch-row', () => ({ SwitchRow: none }))
vi.mock('@/components/compounds/disclosure', () => ({ Disclosure: through }))
vi.mock('./branch-picker', () => ({ HubBranchPicker: none }))
vi.mock('./action-id-chip', () => ({ ActionIdChip: none }))
vi.mock('./entry-ref', () => ({ EntryRef: none }))
vi.mock('./delta-log/use-entry-link', () => ({ useEntryLink: none }))
vi.mock('./probe/use-story-settings-link', () => ({ useStorySettingsLink: none }))
vi.mock('./probe/sections', () => ({ isExpanded: () => false, toggleExpanded: none }))
vi.mock('./probe/capture-confirms', () => ({
  DeleteCaptureConfirm: none,
  ClearCapturesConfirm: none,
}))
vi.mock('./probe/export-capture-confirm', () => ({ ExportCaptureConfirm: none }))
vi.mock('./probe/simulate/settings-line', () => ({ SETTINGS_KEY: 'settings', SettingsLine: none }))

afterEach(() => {
  cleanup()
  layout.tier = 'phone'
  layout.density = 'regular'
  handed.classes = []
})

const press = () => {}
const simulation = CAPTURES.deep()

const header = (simulating: boolean) => (
  <CaptureHeaderView
    fields={{
      chapterNumber: 4,
      entryNumber: 46,
      excerpt: null,
      capturedAt: null,
      captureMode: null,
      storedSize: null,
      actionId: null,
      targetEntryId: null,
    }}
    branchName={null}
    tagged={false}
    entryOpen={null}
    nowMs={0}
    onRunPress={press}
    simulate={simulating ? null : { disabledReason: null, onPress: press }}
    simulating={
      simulating ? { onDone: press, ready: { onOpenSettings: press, onOpenValues: press } } : null
    }
    onExport={press}
    onDelete={press}
    settings={null}
  />
)

// Each control's `size: className` as handed on phone, in document order.
const CASES: [string, () => ReactElement, string[]][] = [
  ['the JSON block', () => <JSONBlock data={{ a: 1 }} />, ['sm: h-touch']],
  [
    "an empty state's one action",
    () => <EmptyWithAction title="t" label="l" onPress={press} />,
    ['sm: h-touch'],
  ],
  [
    'an aged-out turn',
    () => <RunAgedOut actionId="act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f" />,
    ['sm: h-touch', 'sm: h-touch', 'sm: h-touch'],
  ],
  ['an unplaced edit', () => <EditUnplaced delta={storyDelta()} />, ['sm: h-touch']],
  [
    'the capture filters',
    () => (
      <CaptureFilterRow
        filter="all"
        onFilter={press}
        sort="newest"
        onSort={press}
        clearDisabled={false}
        onClear={press}
      />
    ),
    ['sm: ml-auto h-touch'],
  ],
  [
    'an unreadable capture card',
    () => (
      <CaptureCard
        row={captureRow({ summary: { state: 'damaged', reason: 'bad-json' } })}
        nowMs={0}
        tagged={false}
        onOpen={press}
        onDelete={press}
      />
    ),
    ['sm: h-touch'],
  ],
  ["the capture header's row", () => header(false), ['sm: h-touch', 'sm: h-touch', 'sm: h-touch']],
  [
    "the capture header's row under Simulate",
    () => header(true),
    ['sm: h-touch', 'sm: h-touch ml-auto'],
  ],
  [
    'the Probe section of Story Settings',
    () => (
      <ProbeSectionView
        probeOn
        onProbeChange={press}
        gateOn
        disabled={false}
        onOpenDiagnosticsSettings={press}
        totals={null}
        totalsFailed={false}
        failedWrites={0}
        onOpenProbe={press}
        onClear={press}
      />
    ),
    ['sm: h-touch', 'sm: h-touch'],
  ],
]

describe('a control of a set height on phone', () => {
  it.each(CASES)('takes the tap floor as that height: %s', (_name, draw, expected) => {
    render(draw())

    expect(handed.classes).toEqual(expected)
  })

  it("takes it on each query's Copy", () => {
    render(<QueriesSection payload={simulation} view={PROBE_VIEW_DEFAULTS} onViewChange={press} />)

    expect(handed.classes.length).toBeGreaterThan(1)
    expect(new Set(handed.classes)).toEqual(new Set(['sm: h-touch']))
  })

  // A `md` field reaches the floor by itself at the other densities, and passes it at comfortable.
  it.each<[DensityValue, string]>([
    ['compact', 'md: relative ml-2 w-20 shrink-0 h-touch'],
    ['regular', 'md: relative ml-2 w-20 shrink-0'],
    ['comfortable', 'md: relative ml-2 w-20 shrink-0'],
  ])("takes it on the panel's fields at %s density: %s", (density, field) => {
    layout.density = density
    render(
      <ValuesPanel
        mode={simulation.capture_mode}
        params={simulation.params}
        draft={{}}
        problems={{}}
        deepOffered
        onSet={press}
        onRestore={press}
        onUseCurrentBudgets={press}
      />,
    )

    const [button, ...fields] = handed.classes
    expect(button).toBe('sm: self-start h-touch')
    expect(fields.length).toBeGreaterThan(1)
    expect(new Set(fields)).toEqual(new Set([field]))
  })
})
