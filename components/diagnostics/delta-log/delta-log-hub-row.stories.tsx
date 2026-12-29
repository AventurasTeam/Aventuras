import { NavigationContext, NavigationRouteContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { router } from 'expo-router'
import { ExternalLink } from 'lucide-react-native'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { DiffLoaderProvider } from '@/components/history/diff-loader'
import { IconAction } from '@/components/ui/icon-action'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { registerAllDomains } from '@/lib/actions'
import { STORY_SETTINGS_DEFAULTS, storyDefinitionSchema, type Delta } from '@/lib/db'
import { configureDiagnosticsGate, turnCaptureSink } from '@/lib/diagnostics'
import { createDiffCache, type DeltaLookups } from '@/lib/history'
import { t } from '@/lib/i18n'
import { currentStoryStore, diagnosticsHubStore } from '@/lib/stores'

import { DeltaLogHubRow } from './delta-log-hub-row'
import type { HubStackRoute } from './readers-beneath'
import { __setDeltaLogReads } from './reads'
import { useDeltaRowViews, type DeltaRowView } from './use-delta-row-views'
import type { RowActionProps } from '../row-disclosure'
import { storyDelta, storyDeltaView } from '../stories/delta-fixtures'
import { createHubStoryReads, HUB_STORY_DB } from '../stories/hub-story-reads'
import { sheetAtRest } from '../stories/sheet-at-rest'
import { expectNoDialog, PHONE, resetHub, WAIT } from '../stories/tab-plays'

// The row's prose asks the table registry, which boot fills in the app.
registerAllDomains()

const DELTA_ROW = 'diagnostics-delta-row'
const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const CHIP_LABEL = `Turn ${ACTION_ID}`
const ROW_NAME = 'update Entity · Kael'
const TITLE = 'Delta · update · Entity · Kael · 2h ago'
const ENTRY = 'entry #47'
const ENTRY_LINK = 'entry #47 →'
const ACTION_LABEL = 'Open in Delta log'
const AGED_OUT = "This turn's diagnostic data has aged out — only its deltas remain"

const expandedSpy = fn()
const openEntry = fn()
const trailingPress = fn()
const sheetPress = fn()
const dispatch = fn()

const ROW_ACTION: RowActionProps = {
  trailingAction: <IconAction icon={ExternalLink} label={ACTION_LABEL} onPress={trailingPress} />,
  sheetAction: { label: ACTION_LABEL, onPress: sheetPress },
}
const PLAIN_VIEW = storyDeltaView()
const LINKED_VIEW = storyDeltaView({ entry: { label: ENTRY, open: openEntry } })

const LOOKUPS: DeltaLookups = {
  targetNames: new Map([['entities:ent_kael', 'Entity · Kael']]),
  viewers: new Map(),
  rowNames: new Map(),
  entryLabels: new Map([['entry_47', ENTRY]]),
  chapterLabels: new Map(),
  clock: null,
}
const HUB_FIXTURE = {
  stories: [{ id: 'story_1', currentBranchId: 'br_main' }],
  branches: [
    {
      id: 'br_main',
      name: 'main',
      parentBranchId: null,
      forkEntryId: null,
      createdAt: 1,
      storyId: 'story_1',
    },
    {
      id: 'br_fork',
      name: 'fork-1',
      parentBranchId: 'br_main',
      forkEntryId: 'entry_47',
      createdAt: 2,
      storyId: 'story_1',
    },
  ],
}

type HarnessProps = {
  view?: DeltaRowView
  showActionChip?: boolean
  rowAction?: RowActionProps
  /** False in a story's second harness: `waitForTier` reads the one mark. */
  tierMark?: boolean
}

function RowHarness({
  view = PLAIN_VIEW,
  showActionChip = true,
  rowAction,
  tierMark = true,
}: HarnessProps) {
  const [expanded, setExpanded] = useState(false)
  return (
    <View className="py-4">
      {tierMark ? <TierMark /> : null}
      <DeltaLogHubRow
        view={view}
        expanded={expanded}
        onExpandedChange={(next) => {
          expandedSpy(next)
          setExpanded(next)
        }}
        showActionChip={showActionChip}
        {...rowAction}
      />
    </View>
  )
}

const meta: Meta<typeof RowHarness> = {
  title: 'Compounds/Diagnostics/DeltaLogHubRow',
  component: RowHarness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    diagnosticsHubStore.__setReads(createHubStoryReads(HUB_FIXTURE))
    __setDeltaLogReads({ lookups: async () => LOOKUPS })
    for (const spy of [expandedSpy, openEntry, trailingPress, sheetPress, dispatch]) spy.mockClear()
    return () => {
      resetHub()
      currentStoryStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof RowHarness>

const findRow = () => screen.findByTestId(DELTA_ROW, {}, WAIT)
const pressOf = (row: HTMLElement, name = ROW_NAME) => within(row).getByRole('button', { name })
const findViewer = (name: string) => screen.findByRole('dialog', { name }, WAIT)

function midline(element: HTMLElement): number {
  const { top, height } = element.getBoundingClientRect()
  return top + height / 2
}

/** From the row's meta line down to `control`. */
function spaceAbove(row: HTMLElement, control: HTMLElement): number {
  const metaLine = within(row).getByText(/2h ago/)
  return control.getBoundingClientRect().top - metaLine.getBoundingClientRect().bottom
}

function footerLine(control: HTMLElement): DOMRect {
  for (let node = control.parentElement; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).flexWrap === 'wrap') return node.getBoundingClientRect()
  }
  throw new Error('the control is in no footer line')
}

/** The box that lays `control` out, past any `display: contents` wrapper web puts between them. */
function layoutParent(control: HTMLElement): DOMRect {
  for (let node = control.parentElement; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).display !== 'contents') return node.getBoundingClientRect()
  }
  throw new Error('the control has no parent box')
}

/** The chip, the entry link and the host's action on one line, none of them inside the row's button. */
export const FooterControls: Story = {
  args: { view: LINKED_VIEW, rowAction: ROW_ACTION },
  beforeEach: () => {
    turnCaptureSink.beginTurn({ actionId: ACTION_ID, kind: 'per-turn', branchId: 'br_main' })
  },
  play: async () => {
    const row = await findRow()
    const press = pressOf(row)
    const chip = within(row).getByRole('button', { name: CHIP_LABEL })
    const link = within(row).getByRole('link', { name: ENTRY_LINK })
    const action = within(row).getByRole('button', { name: ACTION_LABEL })
    await expect(link).toHaveClass('active:bg-tint-press')
    const controls = [chip, link, action]
    for (const control of controls) {
      await expect(press.contains(control)).toBe(false)
      await expect(control.contains(press)).toBe(false)
      await expect(Math.abs(midline(control) - midline(chip))).toBeLessThanOrEqual(1)
      await expect(midline(control)).toBeGreaterThan(press.getBoundingClientRect().bottom)
    }
    const lefts = controls.map((control) => control.getBoundingClientRect().left)
    await expect(lefts).toEqual([...lefts].sort((a, b) => a - b))
    await expect(spaceAbove(row, chip)).toBeCloseTo(6, 0)
    const lineEnd = link.parentElement!.getBoundingClientRect().right
    await expect(lineEnd - action.getBoundingClientRect().right).toBeLessThanOrEqual(1)

    for (const control of controls) await userEvent.click(control)
    await waitFor(
      () =>
        expect(diagnosticsHubStore.getHub().arrival).toMatchObject({
          tab: 'turns',
          actionId: ACTION_ID,
        }),
      WAIT,
    )
    await expect(openEntry).toHaveBeenCalledTimes(1)
    await expect(trailingPress).toHaveBeenCalledTimes(1)
    await expect(expandedSpy).not.toHaveBeenCalled()
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** Enter presses the link, as it does a browser's own. */
export const EnterPressesTheEntryLink: Story = {
  args: { view: LINKED_VIEW },
  play: async () => {
    const row = await findRow()
    within(row).getByRole('link', { name: ENTRY_LINK }).focus()
    await userEvent.keyboard('{Enter}')
    await expect(openEntry).toHaveBeenCalledTimes(1)
    await expect(expandedSpy).not.toHaveBeenCalled()
  },
}

/** The row's press opens the whole stored delta under its own title. */
export const PressOpensTheRecord: Story = {
  play: async () => {
    const row = await findRow()
    await expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(pressOf(row))
    await expect(expandedSpy.mock.calls).toEqual([[true]])
    const viewer = await findViewer(TITLE)
    await expect(viewer).not.toHaveTextContent(/Raw JSON/)
    const record = await within(viewer).findByText(/"undoPayload": \{/, {}, WAIT)
    await expect(record).toBeVisible()
    for (const field of ['"id": "delta_1"', '"branchId": "br_main"', '"logPosition": 12']) {
      await expect(record).toHaveTextContent(field)
    }
    await expect(within(viewer).queryByText(t('common:jsonViewer.editComingLater'))).toBeNull()
  },
}

/** A create stores no undo payload, and its record still shows. */
export const CreateOpensItsRecord: Story = {
  args: { view: storyDeltaView({ delta: storyDelta({ op: 'create', undoPayload: null }) }) },
  play: async () => {
    const row = await findRow()
    await userEvent.click(pressOf(row, 'create Entity · Kael'))
    const viewer = await findViewer('Delta · create · Entity · Kael · 2h ago')
    const record = await within(viewer).findByText(/"undoPayload": null/, {}, WAIT)
    await expect(record).toHaveTextContent('"targetId": "ent_kael"')
  },
}

/** The host's action in the viewer's header: a press closes the viewer, then acts. */
export const ViewerHeaderAction: Story = {
  args: { rowAction: ROW_ACTION },
  play: async () => {
    const row = await findRow()
    await userEvent.click(pressOf(row))
    const viewer = await findViewer(TITLE)
    await userEvent.click(within(viewer).getByRole('button', { name: ACTION_LABEL }))
    await expectNoDialog()
    await expect(sheetPress).toHaveBeenCalledTimes(1)
    await expect(expandedSpy).toHaveBeenLastCalledWith(false)
  },
}

/** A line too narrow for its controls wraps them inside the row. */
export const FooterWraps: Story = {
  render: () => (
    <View style={{ width: 220 }}>
      <RowHarness view={LINKED_VIEW} rowAction={ROW_ACTION} />
    </View>
  ),
  play: async () => {
    const row = await findRow()
    const chip = within(row).getByRole('button', { name: CHIP_LABEL })
    const link = within(row).getByRole('link', { name: ENTRY_LINK })
    const action = within(row).getByRole('button', { name: ACTION_LABEL })
    await expect(midline(action)).toBeGreaterThan(chip.getBoundingClientRect().bottom)
    for (const control of [chip, link, action]) {
      await expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(
        row.getBoundingClientRect().right,
      )
    }
  },
}

/** With no chip the footer keeps what else it has; with nothing to hold there is no footer. */
export const FooterWithoutTheChip: Story = {
  render: () => (
    <View>
      <RowHarness showActionChip={false} />
      <RowHarness showActionChip={false} view={storyDeltaView({ entry: null })} />
      <RowHarness
        showActionChip={false}
        view={storyDeltaView({ entry: null })}
        rowAction={ROW_ACTION}
      />
    </View>
  ),
  play: async () => {
    const [named, bare, acted] = await screen.findAllByTestId(DELTA_ROW, {}, WAIT)
    await expect(within(acted!).getByRole('button', { name: ACTION_LABEL })).toBeVisible()
    await expect(within(named!).getByText(ENTRY)).toBeVisible()
    // Muted, as the meta line above it.
    await expect(getComputedStyle(within(named!).getByText(ENTRY)).color).toBe('rgb(113, 113, 122)')
    await expect(within(named!).getAllByRole('button')).toEqual([pressOf(named!)])
    await expect(within(bare!).queryByText(ENTRY)).toBeNull()
    const line = within(bare!).getByTestId('delta-log-row')
    await expect(line.parentElement?.childElementCount).toBe(1)
  },
}

/** A run whose capture is gone says so on hover; a user edit has none to lose. */
export const AgedOutChipTitle: Story = {
  render: () => (
    <View>
      <RowHarness />
      <RowHarness view={storyDeltaView({ delta: storyDelta({ source: 'user_edit' }) })} />
    </View>
  ),
  play: async () => {
    const chips = await screen.findAllByRole('button', { name: CHIP_LABEL }, WAIT)
    await expect(chips[0]!.closest('[title]')).toHaveAttribute('title', AGED_OUT)
    await expect(chips[1]!.closest('[title]')).toBeNull()
  },
}

/** Phone: the link takes the touch floor, and the viewer is the same record in a bottom Sheet. */
export const PhoneFooterAndSheet: Story = {
  globals: PHONE,
  args: { view: LINKED_VIEW, rowAction: ROW_ACTION },
  play: async () => {
    await waitForTier('phone', WAIT)
    const row = await findRow()
    const link = within(row).getByRole('link', { name: ENTRY_LINK })
    await expect(link.offsetHeight).toBeGreaterThanOrEqual(44)
    await expect(within(row).getByRole('button', { name: ACTION_LABEL })).toBeVisible()
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)

    await userEvent.click(pressOf(row))
    const viewer = await findViewer(TITLE)
    await expect(await within(viewer).findByText(/"undoPayload": \{/, {}, WAIT)).toBeVisible()
    await expect(within(viewer).getByRole('button', { name: ACTION_LABEL })).toBeVisible()
    await sheetAtRest()
  },
}

/** Android clips the chip's hit slop to its box, so on phone the chip holds the touch floor even
 * with plain text or nothing beside it. */
export const PhoneChipHasTheTouchFloor: Story = {
  globals: PHONE,
  render: () => (
    <View>
      <RowHarness />
      <RowHarness view={storyDeltaView({ entry: null })} tierMark={false} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const rows = await screen.findAllByTestId(DELTA_ROW, {}, WAIT)
    await expect(rows).toHaveLength(2)
    for (const row of rows) {
      const chip = within(row).getByRole('button', { name: CHIP_LABEL })
      const line = footerLine(chip)
      await expect(midline(chip) - line.top).toBeGreaterThanOrEqual(22)
      await expect(line.bottom - midline(chip)).toBeGreaterThanOrEqual(22)
      // The floor is the space above the chip too: no more is added on phone.
      await expect(spaceAbove(row, chip)).toBeCloseTo(6, 0)
    }
  },
}

/** Wrapped, with nothing 44 px high beside it, the chip would stand at the line's top edge. */
export const PhoneWrappedFooterKeepsTheChipsFloor: Story = {
  globals: PHONE,
  // A resident run: an aged-out chip's web tooltip is a box of its own, which Android has none of.
  beforeEach: () => {
    turnCaptureSink.beginTurn({ actionId: ACTION_ID, kind: 'per-turn', branchId: 'br_main' })
  },
  render: () => (
    <View style={{ width: 150 }}>
      <RowHarness view={LINKED_VIEW} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const row = await findRow()
    const chip = within(row).getByRole('button', { name: CHIP_LABEL })
    const link = within(row).getByRole('link', { name: ENTRY_LINK })
    await expect(midline(link)).toBeGreaterThan(chip.getBoundingClientRect().bottom)
    // The box Android clips the chip's hit slop to.
    const box = layoutParent(chip)
    await expect(midline(chip) - box.top).toBeGreaterThanOrEqual(22)
    await expect(box.bottom - midline(chip)).toBeGreaterThanOrEqual(22)
  },
}

/** The action sits in a box of its own, which clips its hit slop as the line clips the chip's. */
export const PhoneActionHasTheTouchFloor: Story = {
  globals: PHONE,
  render: () => (
    <View>
      <RowHarness rowAction={ROW_ACTION} />
      <RowHarness view={storyDeltaView({ entry: null })} rowAction={ROW_ACTION} tierMark={false} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const rows = await screen.findAllByTestId(DELTA_ROW, {}, WAIT)
    await expect(rows).toHaveLength(2)
    for (const row of rows) {
      const action = within(row).getByRole('button', { name: ACTION_LABEL })
      const around = layoutParent(action)
      await expect(midline(action) - around.top).toBeGreaterThanOrEqual(22)
      await expect(around.bottom - midline(action)).toBeGreaterThanOrEqual(22)
    }
  },
}

// The rows below come through `useDeltaRowViews`, since the row itself reads no navigation.

const DIFFS = createDiffCache({
  walk: async (requested) => ({
    entries: new Map(
      requested.map((delta) => [
        delta.id,
        {
          old: { state: { traits: ['brave'] } },
          new: { state: { traits: ['brave', 'former soldier'] } },
          names: {},
        },
      ]),
    ),
    gone: new Set(),
  }),
})
const TWO_HOURS_AGO = Date.now() - 2 * 3_600_000
const ON_MAIN: readonly Delta[] = [storyDelta({ createdAt: TWO_HOURS_AGO })]
const ON_FORK: readonly Delta[] = [storyDelta({ branchId: 'br_fork', createdAt: TWO_HOURS_AGO })]

function ResolvedRows({
  deltas = ON_MAIN,
  branchLabels = false,
}: {
  deltas?: readonly Delta[]
  branchLabels?: boolean
}) {
  const views = useDeltaRowViews(deltas, { branchLabels })
  const [openKey, setOpenKey] = useState<string | null>(null)
  return (
    <View className="py-4">
      {views.map((view) => (
        <DeltaLogHubRow
          key={view.key}
          view={view}
          expanded={openKey === view.key}
          onExpandedChange={(expanded) => {
            expandedSpy(expanded)
            setOpenKey(expanded ? view.key : null)
          }}
          showActionChip
        />
      ))}
    </View>
  )
}

const withDiffs = (children: ReactNode) => (
  <DiffLoaderProvider value={DIFFS}>{children}</DiffLoaderProvider>
)

const HOME: HubStackRoute = { key: 'home', name: 'index' }
const HUB = { key: 'hub', name: 'diagnostics/index' }
const reader = (branchId: string): HubStackRoute => ({
  key: `reader-${branchId}`,
  name: 'reader-composer/[branchId]',
  params: { branchId },
})

/** The hub's screen in a stack of `routes`, through the two contexts the link reads. */
function InStack({ routes, children }: { routes: readonly HubStackRoute[]; children: ReactNode }) {
  // Only the slices the link and the viewer's focus gate read.
  const [navigation] = useState(() => ({
    getState: () => ({ routes, index: routes.length - 1 }),
    dispatch,
    isFocused: () => true,
    addListener: () => () => {},
  }))
  return (
    <NavigationContext.Provider value={navigation as never}>
      <NavigationRouteContext.Provider value={HUB}>{children}</NavigationRouteContext.Provider>
    </NavigationContext.Provider>
  )
}

function openStory(storyId: string, branchId: string): void {
  currentStoryStore.open({
    storyId,
    branchId,
    definition: storyDefinitionSchema.parse({
      mode: 'adventure',
      narration: 'second',
      genre: { label: 'Fantasy', promptBody: '' },
      tone: { label: 'Wry', promptBody: '' },
      setting: '',
      calendarSystemId: 'gregorian',
      worldTimeOrigin: { year: 0 },
    }),
    settings: STORY_SETTINGS_DEFAULTS,
  })
}

/** In All branches the row and its viewer both name the branch. */
export const AllBranchesNamesTheBranch: Story = {
  beforeEach: async () => {
    await diagnosticsHubStore.pickStory('story_1', HUB_STORY_DB)
  },
  render: () => withDiffs(<ResolvedRows deltas={ON_FORK} branchLabels />),
  play: async () => {
    const press = await screen.findByRole('button', { name: 'update Entity · Kael, fork-1' }, WAIT)
    await waitFor(() => expect(press).toHaveTextContent('Traits: added "former soldier"'), WAIT)
    await userEvent.click(press)
    await expect(
      await findViewer('Delta · fork-1 · update · Entity · Kael · 2h ago'),
    ).toBeInTheDocument()
  },
}

const LONG_BRANCH_NAME = 'What if Kael had never opened the gate under the drowned lantern'

/** A branch name has no length cap: the viewer's title cuts it, and keeps its time. */
export const PhoneTitleKeepsItsTime: Story = {
  globals: PHONE,
  beforeEach: async () => {
    diagnosticsHubStore.__setReads(
      createHubStoryReads({
        ...HUB_FIXTURE,
        branches: HUB_FIXTURE.branches.map((branch) =>
          branch.id === 'br_fork' ? { ...branch, name: LONG_BRANCH_NAME } : branch,
        ),
      }),
    )
    await diagnosticsHubStore.pickStory('story_1', HUB_STORY_DB)
  },
  render: () =>
    withDiffs(
      <View>
        <TierMark />
        <ResolvedRows deltas={ON_FORK} branchLabels />
      </View>,
    ),
  play: async () => {
    await waitForTier('phone', WAIT)
    // The row keeps the full name, in view and in its description.
    const press = await screen.findByRole(
      'button',
      { name: `update Entity · Kael, ${LONG_BRANCH_NAME}` },
      WAIT,
    )
    await userEvent.click(press)
    const viewer = await screen.findByRole('dialog', {}, WAIT)
    // The title's own element, which clamps it: its text, broken at most by `wbr`.
    const title = within(viewer).getByText(
      (_, element) =>
        !!element?.textContent?.startsWith('Delta · ') &&
        element.querySelector(':not(wbr)') === null,
    )
    await expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight)
    await expect(title).toHaveTextContent(
      'Delta · What if Kael had nev… · update · Entity · Kael · 2h ago',
    )
    await sheetAtRest()
  },
}

/** With a reader of the row's branch beneath, the press sets its entry and dismisses to it. */
export const LinkReturnsToTheReader: Story = {
  beforeEach: () => {
    openStory('story_1', 'br_main')
    const dismiss = spyOn(router, 'dismiss').mockImplementation(() => {})
    return () => dismiss.mockRestore()
  },
  render: () =>
    withDiffs(
      <InStack routes={[HOME, reader('br_main'), HUB]}>
        <ResolvedRows />
      </InStack>,
    ),
  play: async () => {
    await userEvent.click(await screen.findByRole('link', { name: ENTRY_LINK }, WAIT))
    await expect(dispatch.mock.calls).toEqual([
      [
        expect.objectContaining({
          type: 'SET_PARAMS',
          payload: { params: { entry: 'entry_47' } },
          source: 'reader-br_main',
        }),
      ],
    ])
    await expect(router.dismiss).toHaveBeenCalledWith(1)
    await expect(expandedSpy).not.toHaveBeenCalled()
  },
}

async function expectPlainEntry(): Promise<void> {
  await expect(await screen.findByText(ENTRY, {}, WAIT)).toBeVisible()
  await expect(screen.queryByRole('link')).toBeNull()
}

/** The hub opened from the library: there is no reader to return to. */
export const HubOverTheLibrary: Story = {
  beforeEach: () => {
    openStory('story_1', 'br_main')
  },
  render: () =>
    withDiffs(
      <InStack routes={[HOME, HUB]}>
        <ResolvedRows />
      </InStack>,
    ),
  play: expectPlainEntry,
}

/** The reader beneath is another story's. */
export const AnotherStorysReader: Story = {
  beforeEach: () => {
    openStory('story_2', 'br_other')
  },
  render: () =>
    withDiffs(
      <InStack routes={[HOME, reader('br_other'), HUB]}>
        <ResolvedRows />
      </InStack>,
    ),
  play: expectPlainEntry,
}

/** No navigator at all. */
export const NoNavigationContext: Story = {
  beforeEach: () => {
    openStory('story_1', 'br_main')
  },
  render: () => withDiffs(<ResolvedRows />),
  play: expectPlainEntry,
}
