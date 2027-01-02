import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { SettingsShell, type RailGroup } from '@/components/shells/settings-shell'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { useTier, type Tier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { MemoryTabPanel } from './panels/memory-tab-panel'
import { AppSettingsSaveSessionProvider, useAppSettingsSaveSession } from './save-session'
import { AppSettingsLeaveDialog, AppSettingsSaveBar } from './save-session-chrome'
import type { SettingsLinkParams } from './settings-links'
import { StoryDefaultsComposerPanel } from './story-defaults-composer-panel'
import { commitToStore } from './story-defaults-harness'
import type { AppSettingsPanelData } from './tab-panels'
import { useAppSettingsTabs } from './use-app-settings-tabs'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

const EMBEDDER: SettingsLinkParams = { tab: 'memory', highlight: 'embedder' }
const COPY = {
  embedder: t('settings:embedderDefault.heading'),
  chapterClose: t('storySettings:memory.knobs.chapterClose'),
  backend: t('settings:embedderDefault.backendLabel'),
  composerModes: t('storySettings:generation.composerModes'),
  cancel: t('cancel'),
  discard: t('unsavedChanges.discard'),
  save: t('unsavedChanges.save'),
}

type LandingTab = 'memory' | 'composer'

const GROUPS: readonly RailGroup<LandingTab>[] = [
  {
    id: 'story-defaults',
    header: t('settings:sections.storyDefaults'),
    tabs: [
      { id: 'memory', label: t('settings:tabs.memory') },
      { id: 'composer', label: t('settings:tabs.composer') },
    ],
  },
]

function renderPanel(id: LandingTab, data: AppSettingsPanelData): ReactElement {
  return id === 'memory' ? <MemoryTabPanel {...data} /> : <StoryDefaultsComposerPanel />
}

// A play hands the screen a link as the route's params do, with no press on the page, which would
// end a landing.
const driver: { arrive: ((params: SettingsLinkParams) => void) | null } = { arrive: null }

function arrive(params: SettingsLinkParams): void {
  if (driver.arrive === null) throw new Error('The screen is not mounted')
  driver.arrive(params)
}

type HostProps = {
  /** The link the screen opens with. */
  link: SettingsLinkParams
  height?: number
}

/** App Settings as its route composes it, with the two Story Defaults tabs. */
function Surface({ link, height = 720 }: HostProps): ReactElement {
  const [params, setParams] = useState(link)
  const session = useAppSettingsSaveSession()
  const clearParams = useCallback(() => setParams({}), [])
  const { activeTab, requestTab, linkRequest } = useAppSettingsTabs({
    params,
    clearParams,
    isPhone: useTier() === 'phone',
    isDirty: session.snapshot.dirtyFields.length > 0,
    requestLeave: session.requestLeave,
  })
  useEffect(() => {
    driver.arrive = setParams
    return () => {
      driver.arrive = null
    }
  }, [])
  return (
    <View style={{ height }}>
      <TierMark />
      <SettingsShell<LandingTab, AppSettingsPanelData>
        groups={GROUPS}
        activeTab={activeTab === 'memory' || activeTab === 'composer' ? activeTab : null}
        onSelectTab={(id) => requestTab(id)}
        panelData={{ requestTab, activeTab, linkRequest }}
        renderPanel={renderPanel}
        saveBar={<AppSettingsSaveBar enabled />}
      />
      <AppSettingsLeaveDialog />
    </View>
  )
}

function LandingHost(props: HostProps): ReactElement {
  return (
    <AppSettingsSaveSessionProvider onCommit={commitToStore}>
      <Surface {...props} />
    </AppSettingsSaveSessionProvider>
  )
}

const meta: Meta<typeof LandingHost> = {
  title: 'Compounds/AppSettings/EmbedderLanding',
  component: LandingHost,
  parameters: { layout: 'fullscreen' },
  args: { link: { tab: 'composer' } },
  render: (args) => <LandingHost {...args} />,
  beforeEach: () => appSettingsStore.__reset(),
}

export default meta
type Story = StoryObj<typeof LandingHost>

const heading = (name: string) => screen.getByRole('heading', { name })
/** The name alone finds the heading too, so the role says it is the landing's own target. */
const target = () => screen.getByRole('group', { name: COPY.embedder })

function paneOf(element: HTMLElement): HTMLElement {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).overflowY === 'auto') return node
  }
  throw new Error('No pane scrolls it')
}

function isInPane(element: HTMLElement): boolean {
  const shown = element.getBoundingClientRect()
  const pane = paneOf(element).getBoundingClientRect()
  return shown.height > 0 && shown.top >= pane.top - 1 && shown.bottom <= pane.bottom + 1
}

const expectHeadInPane = () =>
  waitFor(() => expect(isInPane(heading(COPY.embedder))).toBe(true), WAIT)

async function expectLanded() {
  await waitFor(() => expect(target()).toHaveFocus(), WAIT)
  await expectHeadInPane()
  expect(isInPane(heading(COPY.chapterClose))).toBe(false)
}

/** At Memory's top, as a link for the tab leaves it. */
async function expectAtTop() {
  await waitFor(() => expect(isInPane(heading(COPY.chapterClose))).toBe(true), WAIT)
  expect(isInPane(heading(COPY.embedder))).toBe(false)
}

/** A landing's layout event, its measure and its scroll each take a step of their own. */
async function aFewFrames() {
  for (let frame = 0; frame < 6; frame += 1) await new Promise(requestAnimationFrame)
}

/** Makes the first section taller, as a row that lays out again does. */
function growAbove(by: number) {
  const section = heading(COPY.chapterClose).parentElement!
  section.style.paddingBottom = `${by}px`
}

async function makeComposerDirty() {
  await userEvent.click(await screen.findByRole('switch', { name: COPY.composerModes }, WAIT))
  await screen.findByTestId('save-bar', {}, WAIT)
}

function coldLinkLands(tier: Tier): Story {
  return {
    args: { link: EMBEDDER },
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    play: async () => {
      await waitForTier(tier, WAIT)
      await expectLanded()
    },
  }
}

export const ColdLinkLands = coldLinkLands('desktop')
export const ColdLinkLandsPhone = coldLinkLands('phone')

function linkWhileOpenLands(tier: Tier): Story {
  return {
    ...(tier === 'phone' ? { globals: PHONE } : {}),
    play: async () => {
      await waitForTier(tier, WAIT)
      await screen.findByRole('switch', { name: COPY.composerModes }, WAIT)

      arrive(EMBEDDER)
      await expectLanded()

      // Pressed again from elsewhere on the tab, it lands again.
      paneOf(target()).scrollTop = 0
      target().blur()
      await expectAtTop()
      arrive(EMBEDDER)
      await expectLanded()
    },
  }
}

export const LinkWhileOpenLands = linkWhileOpenLands('desktop')
export const LinkWhileOpenLandsPhone = linkWhileOpenLands('phone')

export const PlainMemoryLinkStaysAtTheTop: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    arrive({ tab: 'memory' })
    await screen.findByRole('heading', { name: COPY.embedder }, WAIT)
    await aFewFrames()
    await expectAtTop()
    expect(document.body).toHaveFocus()
  },
}

/** Named, out of the tab order, and right before the card: the next Tab is its first control. */
export const TabGoesOnToTheCard: Story = {
  args: { link: EMBEDDER },
  play: async () => {
    await expectLanded()
    expect(target()).toHaveAttribute('tabindex', '-1')

    await userEvent.tab()

    expect(screen.getByRole('radiogroup', { name: COPY.backend })).toContainElement(
      document.activeElement as HTMLElement,
    )
  },
}

/** A card taller than the pane still shows its head, not its middle. */
export const HeadShowsOnATallCard: Story = {
  args: { link: EMBEDDER, height: 240 },
  play: async () => {
    await expectLanded()
    const card = target().parentElement!
    expect(card.getBoundingClientRect().height).toBeGreaterThan(paneOf(card).clientHeight)
  },
}

/** Runs `act` once, in the very moment a landing's focus arrives. */
function onLandingFocus(act: () => void): () => void {
  const heard = (event: FocusEvent) => {
    if ((event.target as HTMLElement).getAttribute('role') !== 'group') return
    document.removeEventListener('focusin', heard)
    act()
  }
  document.addEventListener('focusin', heard)
  return () => document.removeEventListener('focusin', heard)
}

const atFocus = { inPane: false, animations: -1 }

/** Nothing moves for reduced motion to still: the card is in place as the focus arrives. */
export const LandsWithoutAnimation: Story = {
  args: { link: EMBEDDER },
  beforeEach: () => {
    atFocus.inPane = false
    atFocus.animations = -1
    return onLandingFocus(() => {
      atFocus.inPane = isInPane(heading(COPY.embedder))
      atFocus.animations = paneOf(target()).getAnimations({ subtree: true }).length
    })
  },
  play: async () => {
    await waitFor(() => expect(target()).toHaveFocus(), WAIT)
    expect(atFocus).toEqual({ inPane: true, animations: 0 })
  },
}

const grown = { done: false }

/** What stands above the card grows right after the landing took focus, as a slow layout does. */
export const GrowthAboveKeepsTheCardInView: Story = {
  args: { link: EMBEDDER },
  beforeEach: () => {
    grown.done = false
    return onLandingFocus(() => {
      // Chromium's own scroll anchoring would hold the card in place by itself; native has none.
      paneOf(target()).style.setProperty('overflow-anchor', 'none')
      growAbove(1400)
      grown.done = true
    })
  },
  play: async () => {
    await waitFor(() => expect(grown.done).toBe(true), WAIT)
    await expectLanded()
  },
}

/** The user scrolls away right after the landing: what grows then moves nothing under them. */
export const OwnScrollEndsTheLanding: Story = {
  args: { link: EMBEDDER },
  play: async () => {
    await expectLanded()
    const pane = paneOf(target())
    target().dispatchEvent(new WheelEvent('wheel', { deltaY: -4000, bubbles: true }))
    pane.scrollTop = 0
    await expectAtTop()

    let sizes = 0
    const observer = new ResizeObserver(() => {
      sizes += 1
    })
    observer.observe(heading(COPY.chapterClose).parentElement!, { box: 'border-box' })
    await waitFor(() => expect(sizes).toBe(1), WAIT)
    growAbove(1400)
    await waitFor(() => expect(sizes).toBe(2), WAIT)
    observer.disconnect()
    await aFewFrames()
    expect(pane.scrollTop).toBe(0)
  },
}

function landsAfterTheDialog(answer: 'save' | 'discard'): Story {
  return {
    play: async () => {
      await waitForTier('desktop', WAIT)
      await makeComposerDirty()
      // On the rail, which stays shown: the dialog hands focus back to it as it closes.
      const rail = screen.getByRole('tab', { name: t('settings:tabs.composer') })
      rail.focus()
      arrive(EMBEDDER)
      const dialog = await screen.findByRole('alertdialog', {}, WAIT)
      expect(rail).toHaveAttribute('aria-selected', 'true')

      await userEvent.click(within(dialog).getByRole('button', { name: COPY[answer] }))

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(), WAIT)
      await expectLanded()
      expect(appSettingsStore.getAppSettings().defaultStorySettings.composerModesEnabled).toBe(
        answer === 'save' ? false : undefined,
      )
    },
  }
}

export const LandsAfterTheDialogsSave = landsAfterTheDialog('save')
export const LandsAfterTheDialogsDiscard = landsAfterTheDialog('discard')

/** The link is dropped, and focus goes back where the dialog took it from. */
export const CancelDropsTheLink: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await makeComposerDirty()
    const rail = screen.getByRole('tab', { name: t('settings:tabs.composer') })
    rail.focus()
    arrive(EMBEDDER)
    const dialog = await screen.findByRole('alertdialog', {}, WAIT)

    await userEvent.click(within(dialog).getByRole('button', { name: COPY.cancel }))

    await waitFor(() => expect(rail).toHaveFocus(), WAIT)
    expect(rail).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(
      within(screen.getByTestId('save-bar')).getByRole('button', { name: COPY.discard }),
    )
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
    await userEvent.click(screen.getByRole('tab', { name: t('settings:tabs.memory') }))
    await expectAtTop()
  },
}
