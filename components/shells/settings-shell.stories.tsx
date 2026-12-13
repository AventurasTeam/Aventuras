import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import {
  APP_SETTINGS_GROUPS,
  APP_SETTINGS_RAIL_TAB_IDS,
  APP_SETTINGS_TABS,
  type AppSettingsRailTabId,
} from '@/components/app-settings/tabs'
import { useAppSettingsSecondaryLines } from '@/components/app-settings/use-tab-secondary-lines'
import { SaveBar } from '@/components/compounds/save-bar'
import { SwitchRow } from '@/components/compounds/switch-row'
import {
  STORY_SETTINGS_TAB_GROUPS,
  STORY_SETTINGS_TAB_IDS,
  type StorySettingsTabId,
} from '@/components/story-settings/tabs'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { i18n, t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'
import { ThemeProvider } from '@/lib/themes'

import { SettingsShell, type RailGroup } from './settings-shell'

// CI runs plays several times slower than local; the tier plays wait with this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }
// Compact padding leaves a row under 44 px, so the rows' height can only come from the floor.
const PHONE_COMPACT = { viewport: { value: 'phone390' }, density: 'compact' }
const TOUCH_FLOOR_PX = 44
const DETAIL_PANE_ID = 'settings-detail-pane'
const BACK_TO_LIST = 'Back to the tab list'

// A named theme, so Appearance's line doesn't follow whatever OS scheme the run has.
const STORY_THEME_ID = 'parchment'
const STORY_THEME_NAME = 'Parchment'
const TRANSLATED_THEME_NAME = 'Pergamino'

const STORY_GROUPS: readonly RailGroup<StorySettingsTabId>[] = STORY_SETTINGS_TAB_GROUPS.map(
  (group) => ({
    id: group.id,
    header: t(`storySettings:groups.${group.id}`),
    tabs: group.tabs.map((id) => ({ id, label: t(`storySettings:tabs.${id}`) })),
  }),
)
const TAB_COUNT = STORY_SETTINGS_TAB_IDS.length
const storyTab = (id: StorySettingsTabId) => t(`storySettings:tabs.${id}`)

function appTab(id: AppSettingsRailTabId): string {
  const entry = APP_SETTINGS_TABS.find((tab) => tab.id === id)
  if (entry === undefined) throw new Error(`No rail entry for ${id}`)
  return t(entry.labelKey)
}

function appSettingsGroups(
  secondary: Partial<Record<AppSettingsRailTabId, string>>,
): RailGroup<AppSettingsRailTabId>[] {
  return APP_SETTINGS_GROUPS.map((group) => ({
    id: group.id,
    header: t(group.labelKey),
    tabs: APP_SETTINGS_TABS.filter((tab) => tab.group === group.id).map((tab) => ({
      id: tab.id,
      label: t(tab.labelKey),
      secondary: tab.secondaryLine ? secondary[tab.id] : undefined,
    })),
  }))
}

const PLACEHOLDER_TITLE = 'Lands in a later milestone'

const noop = () => {}

function Placeholder() {
  return (
    <EmptyState
      title={PLACEHOLDER_TITLE}
      subtext="This tab isn't built yet. Nothing here is configurable."
    />
  )
}

function MemoryPanel() {
  return (
    <View className="gap-1">
      <Text className="font-medium">Chapter memory</Text>
      <SwitchRow
        label="Full-chapter recall"
        hint="Send the whole open chapter instead of the recent tail."
        checked
        onCheckedChange={noop}
      />
      <SwitchRow
        label="Resolve stale entities before generating"
        hint="Pauses generation when a pinned entity drifted out of date."
        checked={false}
        onCheckedChange={noop}
      />
    </View>
  )
}

function GenerationPanel() {
  return (
    <View className="gap-1">
      <Text className="font-medium">Authoring aids</Text>
      <SwitchRow
        label="Suggestions"
        hint="Offer next-move suggestions after each beat."
        checked
        onCheckedChange={noop}
      />
      <SwitchRow
        label="Composer modes"
        hint="Wrap plain input in the story's narration point of view."
        checked={false}
        onCheckedChange={noop}
      />
    </View>
  )
}

// Panel-local draft: lost on tab switch if the shell swapped panels instead of hiding them.
function DraftPanel({ placeholder = 'Story title' }: { placeholder?: string }) {
  const [draft, setDraft] = useState('')
  return <Input placeholder={placeholder} value={draft} onChangeText={setDraft} />
}

const meta: Meta<typeof SettingsShell<StorySettingsTabId, null>> = {
  title: 'Shells/SettingsShell',
  component: SettingsShell,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <View testID="shell-frame" style={{ height: 620 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof meta>

const withStoryTheme: Story['decorators'] = [
  (Inner) => (
    <ThemeProvider initialThemeId={STORY_THEME_ID}>
      <Inner />
    </ThemeProvider>
  ),
]

/**
 * Every tab renders its placeholder; the play pins that all panels stay mounted, not just the
 * active one.
 */
export const PlaceholderTab: Story = {
  args: {
    groups: STORY_GROUPS,
    activeTab: 'pack',
    onSelectTab: fn(),
    panelData: null,
    renderPanel: () => <Placeholder />,
  },
  play: async ({ args }) => {
    await expect(screen.findAllByText(PLACEHOLDER_TITLE)).resolves.toHaveLength(TAB_COUNT)
    expect(screen.getByRole('tab', { name: storyTab('pack') })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    await userEvent.click(screen.getByRole('tab', { name: storyTab('memory') }))
    await waitFor(() => expect(args.onSelectTab).toHaveBeenCalledWith('memory'))
  },
}

/** One filled tab beside placeholders, as when only some sections have bodies. */
export const FilledTab: Story = {
  args: {
    groups: STORY_GROUPS,
    activeTab: 'memory',
    onSelectTab: fn(),
    panelData: null,
    renderPanel: (id) => (id === 'memory' ? <MemoryPanel /> : <Placeholder />),
  },
  play: async () => {
    await expect(screen.findByText('Chapter memory')).resolves.toBeInTheDocument()
    expect(screen.getAllByText(PLACEHOLDER_TITLE)).toHaveLength(TAB_COUNT - 1)
  },
}

/** Dirty session: the SaveBar is a flex footer under the panel scroller, so it stays on scroll. */
export const DirtySession: Story = {
  args: {
    groups: STORY_GROUPS,
    activeTab: 'generation',
    onSelectTab: fn(),
    panelData: null,
    renderPanel: (id) => (id === 'generation' ? <GenerationPanel /> : <Placeholder />),
    saveBar: (
      <SaveBar dirtyFields={['suggestions', 'suggestion count']} onSave={noop} onDiscard={noop} />
    ),
  },
  play: async () => {
    await expect(screen.findByText(/2 unsaved changes\b/)).resolves.toBeInTheDocument()
  },
}

/** Type into About, visit Memory, come back: same DOM node and value (hidden, never unmounted). */
export const DraftSurvivesTabSwitch: Story = {
  render: function DraftHarness() {
    const [activeTab, setActiveTab] = useState<StorySettingsTabId>('about')
    return (
      <SettingsShell<StorySettingsTabId, null>
        groups={STORY_GROUPS}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        panelData={null}
        renderPanel={(id) => (id === 'about' ? <DraftPanel /> : <Placeholder />)}
      />
    )
  },
  play: async () => {
    const input = screen.getByPlaceholderText('Story title')
    await userEvent.type(input, 'Aria')

    await userEvent.click(screen.getByRole('tab', { name: storyTab('memory') }))
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: storyTab('memory') })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    )
    expect(screen.getByPlaceholderText('Story title')).toBe(input)
    expect(input).toHaveValue('Aria')

    await userEvent.click(screen.getByRole('tab', { name: storyTab('about') }))
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: storyTab('about') })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    )
    expect(screen.getByPlaceholderText('Story title')).toBe(input)
    expect(input).toHaveValue('Aria')
  },
}

/** Phone, dirty, list showing: `barBelowPanes` lifts the bar below it so Save stays reachable. */
export const PhoneListStateShowsSaveBar: Story = {
  globals: { viewport: { value: 'mobile2' } },
  render: () => (
    <SettingsShell<StorySettingsTabId, null>
      groups={STORY_GROUPS}
      activeTab={null}
      onSelectTab={noop}
      panelData={null}
      renderPanel={() => <Placeholder />}
      saveBar={<SaveBar dirtyFields={['title']} onSave={noop} onDiscard={noop} />}
      barBelowPanes
    />
  ),
  play: async () => {
    // RN-Web's Dimensions reaches the phone tier on an async resize after mount.
    await waitFor(() => expect(screen.getByTestId(DETAIL_PANE_ID)).not.toBeVisible())
    const bar = screen.getByTestId('save-bar')
    expect(bar).toBeVisible()
    expect(screen.getByTestId(DETAIL_PANE_ID)).not.toContainElement(bar)
    expect(screen.getByRole('tab', { name: storyTab('about') })).toBeVisible()
    const barRect = bar.getBoundingClientRect()
    expect(barRect.top).toBeGreaterThanOrEqual(
      screen.getByRole('tablist').getBoundingClientRect().bottom,
    )
    expect(barRect.bottom).toBeCloseTo(
      screen.getByTestId('shell-frame').getBoundingClientRect().bottom,
      0,
    )
  },
}

/** Phone, tab open: exactly one bar at the foot; lifted vs in-pane mounting is not pinned. */
export const PhoneTabOpenShowsSaveBar: Story = {
  globals: { viewport: { value: 'mobile2' } },
  render: () => (
    <SettingsShell<StorySettingsTabId, null>
      groups={STORY_GROUPS}
      activeTab="about"
      onSelectTab={noop}
      panelData={null}
      renderPanel={() => <Placeholder />}
      saveBar={<SaveBar dirtyFields={['title']} onSave={noop} onDiscard={noop} />}
      barBelowPanes
    />
  ),
  play: async () => {
    // The rail hides only on phone with a tab open; `hidden` keeps it queryable.
    await waitFor(() => expect(screen.getByRole('tablist', { hidden: true })).not.toBeVisible())
    const bars = screen.getAllByTestId('save-bar')
    expect(bars).toHaveLength(1)
    expect(bars[0]).toBeVisible()
    expect(bars[0].getBoundingClientRect().bottom).toBeCloseTo(
      screen.getByTestId('shell-frame').getBoundingClientRect().bottom,
      0,
    )
  },
}

/** Desktop keeps the bar inside the detail pane, spanning the editable pane only. */
export const DesktopKeepsSaveBarInDetailPane: Story = {
  render: () => (
    <SettingsShell<StorySettingsTabId, null>
      groups={STORY_GROUPS}
      activeTab="about"
      onSelectTab={noop}
      panelData={null}
      renderPanel={() => <Placeholder />}
      saveBar={<SaveBar dirtyFields={['title']} onSave={noop} onDiscard={noop} />}
      barBelowPanes
    />
  ),
  play: async () => {
    const detailPane = await screen.findByTestId(DETAIL_PANE_ID)
    await waitFor(() => expect(within(detailPane).getByTestId('save-bar')).toBeVisible())
    // The shell still fills its host: the bar is the detail pane's footer.
    expect(within(detailPane).getByTestId('save-bar').getBoundingClientRect().bottom).toBeCloseTo(
      screen.getByTestId('shell-frame').getBoundingClientRect().bottom,
      0,
    )
  },
}

/** Phone list: rows on the 44 px floor with a chevron, sentence-case captions. */
async function expectPhoneRows(rowCount: number, header: string) {
  await waitForTier('phone', WAIT)
  const rows = await screen.findAllByRole('tab', {}, WAIT)
  expect(rows).toHaveLength(rowCount)
  for (const row of rows) {
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_FLOOR_PX)
    expect(row.querySelector('svg')).not.toBeNull()
  }
  expect(getComputedStyle(screen.getByText(header)).textTransform).not.toBe('uppercase')
}

/** Type into a tab's panel, visit another tab through the list, come back: same node, same value. */
async function expectPanelSurvives(draftTab: string, otherTab: string, placeholder: string) {
  await waitForTier('phone', WAIT)
  await userEvent.click(await screen.findByRole('tab', { name: draftTab }, WAIT))
  const input = screen.getByPlaceholderText(placeholder)
  await waitFor(() => expect(input).toBeVisible(), WAIT)
  await userEvent.type(input, 'Aria')

  await userEvent.click(screen.getByRole('button', { name: BACK_TO_LIST }))
  await userEvent.click(await screen.findByRole('tab', { name: otherTab }, WAIT))
  await waitFor(() => expect(input).not.toBeVisible(), WAIT)

  await userEvent.click(screen.getByRole('button', { name: BACK_TO_LIST }))
  await userEvent.click(await screen.findByRole('tab', { name: draftTab }, WAIT))
  await waitFor(() => expect(screen.getByPlaceholderText(placeholder)).toBeVisible(), WAIT)
  expect(screen.getByPlaceholderText(placeholder)).toBe(input)
  expect(input).toHaveValue('Aria')
}

function StoryPhoneHarness() {
  const [activeTab, setActiveTab] = useState<StorySettingsTabId | null>(null)
  return (
    <View className="min-h-0 flex-1">
      <TierMark />
      <Button variant="ghost" size="sm" onPress={() => setActiveTab(null)}>
        <Text>{BACK_TO_LIST}</Text>
      </Button>
      <SettingsShell<StorySettingsTabId, null>
        groups={STORY_GROUPS}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        panelData={null}
        renderPanel={(id) => (id === 'about' ? <DraftPanel /> : <Placeholder />)}
        barBelowPanes
      />
    </View>
  )
}

/** Story Settings' phone list: every row on the floor with its chevron, no secondary line. */
export const StoryPhoneRows: Story = {
  globals: PHONE_COMPACT,
  render: () => <StoryPhoneHarness />,
  play: async () => {
    await expectPhoneRows(TAB_COUNT, t('storySettings:groups.story'))
    expect(screen.getByRole('tab', { name: storyTab('about') }).textContent).toBe(storyTab('about'))
  },
}

/** Story Settings on phone: panels stay mounted through the list. */
export const StoryPhonePanelsStayMounted: Story = {
  globals: PHONE,
  render: () => <StoryPhoneHarness />,
  play: async () => {
    await expectPanelSurvives(storyTab('about'), storyTab('memory'), 'Story title')
  },
}

function AppSettingsHarness({
  initialTab,
  saveBar,
}: {
  initialTab: AppSettingsRailTabId | null
  saveBar?: ReactNode
}) {
  const secondary = useAppSettingsSecondaryLines()
  const [activeTab, setActiveTab] = useState<AppSettingsRailTabId | null>(initialTab)
  return (
    <View className="min-h-0 flex-1">
      <TierMark />
      <Button variant="ghost" size="sm" onPress={() => setActiveTab(null)}>
        <Text>{BACK_TO_LIST}</Text>
      </Button>
      <SettingsShell<AppSettingsRailTabId, null>
        groups={appSettingsGroups(secondary)}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        panelData={null}
        renderPanel={(id) =>
          id === 'providers' ? <DraftPanel placeholder="Display name" /> : <Placeholder />
        }
        saveBar={saveBar}
      />
    </View>
  )
}

/** App Settings on desktop: the nine rail tabs, uppercase headers, no current-value line. */
export const AppSettingsDesktopRail: Story = {
  decorators: withStoryTheme,
  render: () => <AppSettingsHarness initialTab="providers" />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(APP_SETTINGS_RAIL_TAB_IDS.map(appTab))
    expect(tabs[0].querySelector('svg')).toBeNull()
    expect(screen.queryByText(STORY_THEME_NAME)).toBeNull()
    expect(
      getComputedStyle(screen.getByText(t('settings:sections.generation'))).textTransform,
    ).toBe('uppercase')
    expect(screen.getByRole('tab', { name: appTab('providers') })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  },
}

/** App Settings' phone list: rows on the floor, and Appearance names the theme in effect. */
export const AppSettingsPhoneRows: Story = {
  globals: PHONE_COMPACT,
  decorators: withStoryTheme,
  render: () => <AppSettingsHarness initialTab={null} />,
  play: async () => {
    await expectPhoneRows(APP_SETTINGS_RAIL_TAB_IDS.length, t('settings:sections.generation'))
    const appearance = screen.getByRole('tab', { name: new RegExp(`^${appTab('appearance')}`) })
    expect(within(appearance).getByText(STORY_THEME_NAME)).toBeVisible()
    expect(screen.getAllByText(STORY_THEME_NAME)).toHaveLength(1)
  },
}

/** Phone list: Appearance's line reads the theme's name through t(), so a translation shows. */
export const AppSettingsPhoneRowTranslatedTheme: Story = {
  globals: PHONE_COMPACT,
  decorators: withStoryTheme,
  beforeEach: () => {
    i18n.addResource('en', 'settings', 'themes.parchment', TRANSLATED_THEME_NAME)
    // Written back, never deleted: a deleted key would leak into later stories in this worker.
    return () => {
      i18n.addResource('en', 'settings', 'themes.parchment', STORY_THEME_NAME)
    }
  },
  render: () => <AppSettingsHarness initialTab={null} />,
  play: async () => {
    await expectPhoneRows(APP_SETTINGS_RAIL_TAB_IDS.length, t('settings:sections.generation'))
    const appearance = screen.getByRole('tab', { name: new RegExp(`^${appTab('appearance')}`) })
    expect(within(appearance).getByText(TRANSLATED_THEME_NAME)).toBeVisible()
    expect(screen.queryByText(STORY_THEME_NAME)).toBeNull()
  },
}

// Hydrates the store with a stored code for one story; the cleanup puts the defaults back.
const storedUiLanguage = (code: string) => async () => {
  await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, uiLanguage: code }))
  return () => {
    appSettingsStore.__reset()
  }
}

async function expectLanguageLine(line: string) {
  await expectPhoneRows(APP_SETTINGS_RAIL_TAB_IDS.length, t('settings:sections.generation'))
  const language = screen.getByRole('tab', { name: new RegExp(`^${appTab('language')}`) })
  expect(within(language).getByText(line)).toBeVisible()
}

/** Phone list: Language's line is the stored code. */
export const AppSettingsPhoneRowLanguage: Story = {
  globals: PHONE_COMPACT,
  decorators: withStoryTheme,
  beforeEach: storedUiLanguage('en'),
  render: () => <AppSettingsHarness initialTab={null} />,
  play: async () => {
    await expectLanguageLine('en')
  },
}

/** Phone list: a stored code no bundle has reads as English, the language the app runs it in. */
export const AppSettingsPhoneRowUnbundledLanguage: Story = {
  globals: PHONE_COMPACT,
  decorators: withStoryTheme,
  beforeEach: storedUiLanguage('zz'),
  render: () => <AppSettingsHarness initialTab={null} />,
  play: async () => {
    await expectLanguageLine('en')
    expect(screen.queryByText('zz')).toBeNull()
  },
}

/** App Settings on phone: panels stay mounted through the list. */
export const AppSettingsPhonePanelsStayMounted: Story = {
  globals: PHONE,
  decorators: withStoryTheme,
  render: () => <AppSettingsHarness initialTab={null} />,
  play: async () => {
    await expectPanelSurvives(appTab('providers'), appTab('memory'), 'Display name')
  },
}

/** App Settings on phone: the bar rides the tab's pane, and the tab list never shows it. */
export const AppSettingsPhoneBarOnTabPaneOnly: Story = {
  globals: PHONE,
  decorators: withStoryTheme,
  render: () => (
    <AppSettingsHarness
      initialTab="providers"
      saveBar={<SaveBar dirtyFields={['API key']} onSave={noop} onDiscard={noop} />}
    />
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const bar = screen.getByTestId('save-bar')
    expect(screen.getByTestId(DETAIL_PANE_ID)).toContainElement(bar)
    await waitFor(() => expect(bar).toBeVisible(), WAIT)

    await userEvent.click(screen.getByRole('button', { name: BACK_TO_LIST }))
    await waitFor(
      () => expect(screen.getByRole('tab', { name: appTab('providers') })).toBeVisible(),
      WAIT,
    )
    expect(screen.getAllByTestId('save-bar')).toHaveLength(1)
    expect(screen.getByTestId('save-bar')).not.toBeVisible()
  },
}
