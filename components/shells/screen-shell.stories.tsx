import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Breadcrumb } from '@/components/compounds/breadcrumb'
import {
  GenerationStatusPill,
  type ErrorState,
} from '@/components/compounds/generation-status-pill'
import { TruncatedText } from '@/components/compounds/truncated-text'
import { BranchChip } from '@/components/reader/branch-chip'
import { ChapterChip } from '@/components/reader/chapter-chip'
import { TimeChip } from '@/components/reader/time-chip'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { EARTH_GREGORIAN, type CalendarFrame } from '@/lib/calendar'
import { chapterProgressOf, type ChapterProgress } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { STORY_SETTINGS_DEFAULTS, storyDefinitionSchema } from '@/lib/db'
import { t } from '@/lib/i18n'
import { currentStoryStore, generationStore, type RunState } from '@/lib/stores'
import { themes } from '@/lib/themes'

import { ScreenShell, type ScreenShellProps } from './screen-shell'

const noop = () => {
  console.log('[story] action')
}

function BodyPlaceholder({ label }: { label: string }) {
  return (
    <View className="flex-1 items-center justify-center bg-bg-sunken p-6">
      <Text variant="muted" size="sm">
        {label}
      </Text>
    </View>
  )
}

function progressAt(percent: number): ChapterProgress {
  return chapterProgressOf([{ id: 'entry_1', kind: 'ai_reply', tokens: percent * 240 }], 24_000)
}

const STRIP_VARIANTS = [progressAt(0), progressAt(50), progressAt(100)]

const STRIP_TONES = [progressAt(35), progressAt(85), progressAt(95)]

let memoryRun: RunState | undefined

// A pass in flight on the open story's branch, as the shell's banner reads it.
function openStoryWithPass(): void {
  currentStoryStore.set({
    storyId: 'story-1',
    branchId: 'branch-1',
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
  memoryRun = {
    runId: 'run-pass',
    kind: PERIODIC_CLASSIFIER_KIND,
    gateBehavior: 'hard-gate',
    interruptible: 'pass',
    beforeTurn: false,
    actionId: 'action-pass',
    storyId: 'story-1',
    branchId: 'branch-1',
    abortController: new AbortController(),
    currentPhase: 'classify',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  }
  generationStore.startRun(memoryRun)
}

function clearPass(): void {
  generationStore.__reset()
  currentStoryStore.__reset()
  memoryRun = undefined
}

const meta: Meta<typeof ScreenShell> = {
  title: 'Shells/ScreenShell',
  component: ScreenShell,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof ScreenShell>

export const AppRootStoryList: Story = {
  render: () => (
    <ScreenShell
      variant="app-root"
      title={<Text size="base">Aventuras</Text>}
      onOpenAppSettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="app-root variant — Logo + [⚙ App Settings] + [⚲ Actions] cluster" />
    </ScreenShell>
  ),
}

export const AppAppSettings: Story = {
  render: () => (
    <ScreenShell
      variant="app"
      title={<Text size="base">App Settings</Text>}
      hideSelfReferentialIcon
      onBack={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="app variant — [←] Return + [⚲ Actions]; ⚙ omitted (self-reference)" />
    </ScreenShell>
  ),
  play: async () => {
    await screen.findByText(/app variant/)
    expect(screen.queryByTestId('chapter-progress-hit')).toBeNull()
  },
}

/**
 * The title's line stands taller than its 16 px text: one no taller than the text is shorter than
 * the font's ascent and descent, and Android cuts the tails of `p` and `g`.
 */
export const TitleLineHoldsItsFont: Story = {
  render: () => (
    <View className="h-screen">
      <ScreenShell
        variant="app"
        title={<Text size="base">App Settings</Text>}
        hideSelfReferentialIcon
        onBack={noop}
        onOpenActions={noop}
      >
        <BodyPlaceholder label="a plain title" />
      </ScreenShell>
      <ScreenShell
        variant="app"
        title={
          <Breadcrumb
            size="base"
            segments={[
              { key: 'story', label: 'Kingspring', onPress: noop },
              { key: 'here', label: 'Plot' },
            ]}
          />
        }
        onBack={noop}
        onOpenActions={noop}
      >
        <BodyPlaceholder label="a breadcrumb" />
      </ScreenShell>
    </View>
  ),
  play: async () => {
    for (const text of ['App Settings', 'Kingspring', 'Plot']) {
      const { fontSize, lineHeight } = getComputedStyle(await screen.findByText(text))
      expect({ text, fontSize, lineHeight }).toEqual({
        text,
        fontSize: '16px',
        lineHeight: '20px',
      })
    }
  },
}

export const InStoryWorld: Story = {
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent / World</Text>}
      chapterProgress={progressAt(35)}
      statusSlot={
        <GenerationStatusPill
          activePhase="generating-narrative"
          onCancel={noop}
          onErrorTap={noop}
        />
      }
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story variant — [←] + statusSlot + [⛭ Story Settings] + [⚲ Actions]" />
    </ScreenShell>
  ),
}

export const InStoryStorySettings: Story = {
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent / Story Settings</Text>}
      chapterProgress={progressAt(35)}
      hideSelfReferentialIcon
      statusSlot={
        <GenerationStatusPill activePhase="reasoning" onCancel={noop} onErrorTap={noop} />
      }
      onBack={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story · Story Settings — [←] + statusSlot + [⚲]; ⛭ omitted (self-reference)" />
    </ScreenShell>
  ),
}

const STORY_SETTINGS_HELD = 'Generation is in flight. Cancel to edit.'

// The reader passes the gate's reason while a switch holds it: ⛭ stays, disabled, saying why.
export const StorySettingsDisabled: Story = {
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      storySettingsDisabledReason={STORY_SETTINGS_HELD}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story — ⛭ disabled with the reader's reason" />
    </ScreenShell>
  ),
  play: async () => {
    const settings = await screen.findByRole('button', { name: STORY_SETTINGS_HELD })
    await expect(settings).toHaveAttribute('aria-disabled', 'true')
    await expect(settings.parentElement).toHaveAttribute('title', STORY_SETTINGS_HELD)
    expect(screen.queryByRole('button', { name: 'Story Settings' })).toBeNull()
  },
}

export const StorySettingsEnabled: Story = {
  args: { onOpenStorySettings: fn() },
  render: ({ onOpenStorySettings }) => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      onBack={noop}
      onOpenStorySettings={onOpenStorySettings}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story — ⛭ live with no reason" />
    </ScreenShell>
  ),
  play: async ({ args }) => {
    const settings = await screen.findByRole('button', { name: t('chrome.storySettings') })
    await expect(settings).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(settings)
    await expect(args.onOpenStorySettings).toHaveBeenCalledTimes(1)
  },
}

export const InStoryReader: Story = {
  render: () => (
    <View className="gap-2">
      <Text variant="muted" size="sm" className="px-3 pt-2">
        Desktop / tablet: centerExtras renders inline beside title. Resize below 640 px to see the
        chip strip variant.
      </Text>
      <ScreenShell
        variant="in-story"
        title={<Text size="base">Aria&apos;s Descent</Text>}
        chapterProgress={progressAt(50)}
        centerExtras={
          <>
            <Tag tone="soft">Chap 3</Tag>
            <Tag tone="soft">Day 3 dusk</Tag>
            <Tag tone="soft">Branch 1</Tag>
          </>
        }
        statusSlot={
          <GenerationStatusPill activePhase="reasoning" onCancel={noop} onErrorTap={noop} />
        }
        onBack={noop}
        onOpenStorySettings={noop}
        onOpenActions={noop}
      >
        <BodyPlaceholder label="Reader chrome at desktop/tablet — chips inline with title" />
      </ScreenShell>
    </View>
  ),
  play: async () => {
    const title = await screen.findByText("Aria's Descent")
    const chip = screen.getByText('Chap 3')
    // The title slot grows only when nothing sits beside it; here the chips must stay adjacent.
    await waitFor(() =>
      expect(chip.getBoundingClientRect().left - title.getBoundingClientRect().right).toBeLessThan(
        40,
      ),
    )
  },
}

export const InStoryReaderPhone: Story = {
  render: () => (
    <View style={{ width: 360 }} className="gap-2">
      <Text variant="muted" size="sm" className="px-3 pt-2">
        360 px wrapper is layout-only — `useTier()` reads window dimensions, so the chip strip only
        appears when the Storybook window itself is &lt; 640 px wide. Resize the browser to verify
        the phone collapse.
      </Text>
      <ScreenShell
        variant="in-story"
        title={<Text size="base">Aria&apos;s Descent</Text>}
        chapterProgress={progressAt(50)}
        centerExtras={
          <>
            <Tag tone="soft">Chap 3</Tag>
            <Tag tone="soft">Day 3 dusk</Tag>
            <Tag tone="soft">Branch 1</Tag>
          </>
        }
        mobileChipAction={<Tag tone="default">Browse</Tag>}
        statusSlot={
          <GenerationStatusPill activePhase="reasoning" onCancel={noop} onErrorTap={noop} />
        }
        onBack={noop}
        onOpenStorySettings={noop}
        onOpenActions={noop}
      >
        <BodyPlaceholder label="Reader chrome at phone width — chips migrate to strip; Browse right-anchored" />
      </ScreenShell>
    </View>
  ),
}

const LONG_TITLE =
  'The Extraordinarily Long Chronicle of the Veilstone Courier and the Crown of Ash'

/** A title too long for the bar truncates, and the slot still lets it reveal the full string. */
export const InStoryLongTitle: Story = {
  render: () => (
    <View style={{ width: 360 }}>
      <ScreenShell
        variant="in-story"
        title={
          <TruncatedText className="font-semibold" containerClassName="min-h-touch justify-center">
            {LONG_TITLE}
          </TruncatedText>
        }
        chapterProgress={progressAt(50)}
        onBack={noop}
        onOpenStorySettings={noop}
        onOpenActions={noop}
      >
        <BodyPlaceholder label="Long story title in a phone-width bar" />
      </ScreenShell>
    </View>
  ),
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: LONG_TITLE }))
    expect(await screen.findByRole('dialog', { name: 'Full text' })).toHaveTextContent(LONG_TITLE)
  },
}

const READER_CHIPS = (
  <>
    <ChapterChip number={14} />
    <TimeChip
      seconds={0}
      // As long as the built-in calendar writes one.
      frame={{
        calendar: EARTH_GREGORIAN,
        origin: { year: 2024, month: 9, day: 28, hour: 22, minute: 45, second: 0 },
      }}
    />
    <BranchChip count={3} currentName="main" />
  </>
)

const STICKY_ERRORS = [
  {
    error: { code: 'memory-incomplete', pendingRows: 27 },
    name: t('chrome.generationStatusPill.error.memoryIncomplete', { count: 27 }),
  },
  { error: { code: 'swap-paused' }, name: t('chrome.generationStatusPill.error.swapPaused') },
] satisfies { error: ErrorState; name: string }[]

function errorBars() {
  return STICKY_ERRORS.map(({ error, name }) => {
    const bar = within(screen.getByTestId(`bar-${error.code}`))
    const box = (el: Element) => el.getBoundingClientRect()
    return {
      pill: bar.getByRole('button', { name }),
      title: box(bar.getByText(LONG_TITLE)),
      branch: bar.queryByTestId('branch-chip'),
      settings: box(bar.getByRole('button', { name: t('chrome.storySettings') })),
      actions: box(bar.getByRole('button', { name: t('chrome.actions') })),
    }
  })
}

// One bar per sticky error, over a title that takes whatever room the bar leaves it.
function errorPill(
  width: number,
  play: Story['play'],
  { rootFontPx = 16, centerExtras }: { rootFontPx?: number; centerExtras?: ReactNode } = {},
): Story {
  const phone = `bar${width}`
  return {
    globals: { viewport: { value: phone } },
    parameters: {
      viewport: {
        options: {
          [phone]: {
            name: phone,
            styles: { width: `${width}px`, height: '844px' },
            type: 'mobile',
          },
        },
      },
    },
    beforeEach: () => {
      document.documentElement.style.fontSize = `${rootFontPx}px`
      return () => document.documentElement.style.removeProperty('font-size')
    },
    render: () => (
      <View>
        {STICKY_ERRORS.map(({ error }) => (
          <View key={error.code} testID={`bar-${error.code}`} style={{ height: 200 }}>
            <ScreenShell
              variant="in-story"
              title={<TruncatedText className="font-semibold">{LONG_TITLE}</TruncatedText>}
              chapterProgress={progressAt(50)}
              centerExtras={centerExtras}
              statusSlot={<GenerationStatusPill error={error} onErrorTap={noop} />}
              onBack={noop}
              onOpenStorySettings={noop}
              onOpenActions={noop}
            >
              <BodyPlaceholder label={error.code} />
            </ScreenShell>
          </View>
        ))}
      </View>
    ),
    play: async (context) => {
      await screen.findAllByRole('button', { name: t('chrome.actions') })
      expect(window.innerWidth).toBe(width)
      await play?.(context)
    },
  }
}

const titleAndActionsKeepTheirRoom: Story['play'] = () => {
  for (const { pill, title, settings, actions } of errorBars()) {
    expect(title.width).toBeGreaterThanOrEqual(40)
    expect(title.right).toBeLessThanOrEqual(pill.getBoundingClientRect().left)
    expect(pill.getBoundingClientRect().right).toBeLessThanOrEqual(settings.left)
    expect(actions.right).toBeLessThanOrEqual(window.innerWidth)
    const label = pill.firstElementChild!
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
  }
}

/** A sticky error's pill is short on a phone: the title stays readable and Actions in the bar. */
export const InStoryPhoneErrorPillAt320 = errorPill(320, titleAndActionsKeepTheirRoom)
export const InStoryPhoneErrorPillAt360 = errorPill(360, titleAndActionsKeepTheirRoom)

/** Text the bar has no room for, a larger font's here, cuts the pill's label, never the icons. */
export const InStoryPhoneErrorPillAtDoubleText = errorPill(
  320,
  () => {
    for (const { pill, settings, actions } of errorBars()) {
      const label = pill.firstElementChild!
      expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
      expect(label.getBoundingClientRect().right).toBeLessThan(pill.getBoundingClientRect().right)
      expect(pill.getBoundingClientRect().right).toBeLessThanOrEqual(settings.left)
      expect(actions.right).toBeLessThanOrEqual(window.innerWidth)
    }
  },
  { rootFontPx: 32 },
)

const nothingLiesOnTheChips: Story['play'] = () => {
  for (const { pill, title, branch, settings, actions } of errorBars()) {
    const chip = branch!.getBoundingClientRect()
    expect(title.width).toBeGreaterThanOrEqual(40)
    expect(chip.right).toBeLessThanOrEqual(pill.getBoundingClientRect().left)
    expect(branch).toContainElement(
      document.elementFromPoint(chip.right - 4, chip.top + chip.height / 2) as HTMLElement,
    )
    expect(pill.getBoundingClientRect().right).toBeLessThanOrEqual(settings.left)
    expect(actions.right).toBeLessThanOrEqual(window.innerWidth)
    const label = pill.firstElementChild!
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
  }
}

/** A wide bar holds the reader's chips beside the title, and the pill gives way to both. */
export const InStoryTabletErrorPillAt640 = errorPill(640, nothingLiesOnTheChips, {
  centerExtras: READER_CHIPS,
})
export const InStoryTabletErrorPillAt700 = errorPill(700, nothingLiesOnTheChips, {
  centerExtras: READER_CHIPS,
})
/** The narrowest bar that shows the whole sentence. */
export const InStoryTabletErrorPillAt800 = errorPill(800, nothingLiesOnTheChips, {
  centerExtras: READER_CHIPS,
})

/** A run keeps its words at every width that shows chips in the bar. */
export const InStoryTabletRunningPillAt640: Story = {
  globals: { viewport: { value: 'bar640' } },
  parameters: InStoryTabletErrorPillAt640.parameters,
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<TruncatedText className="font-semibold">{LONG_TITLE}</TruncatedText>}
      chapterProgress={progressAt(50)}
      centerExtras={READER_CHIPS}
      statusSlot={
        <GenerationStatusPill
          activePhase="closing-chapter"
          beforeTurn
          onCancel={noop}
          onErrorTap={noop}
        />
      }
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="closing-chapter" />
    </ScreenShell>
  ),
  play: async () => {
    const phase = t('chrome.generationStatusPill.phase.closingChapterBeforeTurn')
    const pill = await screen.findByRole('button', { name: phase })
    expect(window.innerWidth).toBe(640)
    expect(pill).toHaveTextContent(phase)
    expect(screen.getByTestId('branch-chip').getBoundingClientRect().right).toBeLessThanOrEqual(
      pill.getBoundingClientRect().left,
    )
  },
}

export const WithBanners: Story = {
  render: () => (
    <ScreenShell
      variant="app-root"
      title={<Text size="base">Aventuras</Text>}
      onOpenAppSettings={noop}
      onOpenActions={noop}
      banners={
        <View className="flex-row items-center gap-2 border-b border-warning bg-warning px-3 py-2">
          <Text size="sm" className="text-warning-fg">
            AI generation not configured. Set up a provider →
          </Text>
        </View>
      }
    >
      <BodyPlaceholder label="Banner stack renders above the bar; per-screen logic decides contents" />
    </ScreenShell>
  ),
}

export const WithStatusSlotMultiPill: Story = {
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent / World</Text>}
      chapterProgress={progressAt(70)}
      statusSlot={
        <>
          <GenerationStatusPill activePhase="classifying" onCancel={noop} onErrorTap={noop} />
          <Tag tone="warning">3 need review</Tag>
        </>
      }
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="statusSlot composes a GenerationStatusPill + a placeholder World review pill" />
    </ScreenShell>
  ),
}

export const ChapterProgressVariants: Story = {
  render: () => (
    <View className="gap-4 p-4">
      {STRIP_VARIANTS.map((progress) => (
        <View key={progress.percent} className="gap-1">
          <Text variant="muted" size="sm">
            percent={progress.percent}
          </Text>
          <View className="h-32 overflow-hidden rounded-md border border-border">
            <ScreenShell
              variant="in-story"
              title={<Text size="base">Aria&apos;s Descent / World</Text>}
              chapterProgress={progress}
              onBack={noop}
              onOpenStorySettings={noop}
              onOpenActions={noop}
            >
              <BodyPlaceholder label={`Strip at ${progress.percent}%`} />
            </ScreenShell>
          </View>
        </View>
      ))}
    </View>
  ),
  play: async () => {
    const strips = await screen.findAllByRole('progressbar', { name: t('chrome.chapterProgress') })
    expect(strips.map((strip) => strip.getAttribute('aria-valuenow'))).toEqual(['0', '50', '100'])
  },
}

// No prop: the strip stays mounted at 0, for layout stability.
export const ChapterProgressUndefined: Story = {
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent / World</Text>}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="No chapterProgress prop" />
    </ScreenShell>
  ),
  play: async () => {
    const strip = await screen.findByRole('progressbar', { name: t('chrome.chapterProgress') })
    expect(strip).toHaveAttribute('aria-valuenow', '0')
    expect(document.querySelector('[title*="tok"]')).toBeNull()
  },
}

export const ChapterProgressTones: Story = {
  render: () => (
    <View className="gap-4 p-4">
      {STRIP_TONES.map((progress) => (
        <View key={progress.tone} className="h-32 overflow-hidden rounded-md border border-border">
          <ScreenShell
            variant="in-story"
            title={<Text size="base">Aria&apos;s Descent / World</Text>}
            chapterProgress={progress}
            onBack={noop}
            onOpenStorySettings={noop}
            onOpenActions={noop}
          >
            <BodyPlaceholder label={`Strip at ${progress.percent}%`} />
          </ScreenShell>
        </View>
      ))}
    </View>
  ),
  play: async () => {
    const fills = await screen.findAllByTestId('chapter-progress-fill')
    expect(fills[0]).toHaveClass('bg-success-mark')
    expect(fills[1]).toHaveClass('bg-warning-mark')
    expect(fills[2]).toHaveClass('bg-danger-mark')
    expect(new Set(fills.map((fill) => getComputedStyle(fill).backgroundColor)).size).toBe(3)
  },
}

/** Latte's own success and warning fills are 2.17:1 and 1.70:1 on the track. */
export const ChapterProgressTonesInLatte: Story = {
  ...ChapterProgressTones,
  globals: { theme: 'catppuccin-latte' },
  play: async () => {
    const fills = await screen.findAllByTestId('chapter-progress-fill')
    await waitFor(
      () =>
        expect(fills.map((fill) => getComputedStyle(fill).backgroundColor)).toEqual([
          'rgb(40, 101, 27)',
          'rgb(124, 79, 16)',
          'rgb(177, 13, 48)',
        ]),
      { timeout: 5000 },
    )
    expect(getComputedStyle(fills[0]!.parentElement!).backgroundColor).toBe('rgb(204, 208, 218)')
  },
}

function stripShell(props: Partial<ScreenShellProps>) {
  return (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
      {...props}
    >
      <BodyPlaceholder label="Reader body" />
    </ScreenShell>
  )
}

// World, Plot and Story Settings pass no press: the pointer still has to reach the tooltip.
export const ChapterProgressTooltip: Story = {
  render: () => stripShell({}),
  play: async () => {
    const hit = await screen.findByTestId('chapter-progress-hit')
    const { left, top, width, height } = hit.getBoundingClientRect()
    const under = document.elementFromPoint(left + width / 2, top + height / 2)
    expect(under?.closest('[title]')).toHaveAttribute('title', '8,400 / 24,000 tok')
  },
}

/** The strip is a second trigger for the chapter popover, so it reports the popover open too. */
export const ChapterProgressExpanded: Story = {
  render: () => stripShell({ onChapterProgressPress: noop, chapterProgressExpanded: true }),
  play: async () => {
    const hit = await screen.findByRole('button', { name: t('chapters:popover.title') })
    expect(hit).toHaveAttribute('aria-expanded', 'true')
  },
}

export const ChapterProgressNoThreshold: Story = {
  render: () => stripShell({ chapterProgress: { ...progressAt(0), threshold: 0 } }),
  play: async () => {
    await screen.findByTestId('chapter-progress-hit')
    expect(document.querySelector('[title*="tok"]')).toBeNull()
  },
}

export const ChapterProgressPress: Story = {
  args: { onChapterProgressPress: fn() },
  render: ({ onChapterProgressPress }) => stripShell({ onChapterProgressPress }),
  play: async ({ args }) => {
    // Named for what it opens, as the chapter chip is, not after the bar it sits on.
    const hit = await screen.findByRole('button', { name: t('chapters:popover.title') })
    expect(hit).toHaveAttribute('aria-haspopup', 'dialog')
    expect(hit).toHaveAttribute('aria-expanded', 'false')
    const strip = screen.getByRole('progressbar', { name: t('chrome.chapterProgress') })
    // A progressbar's children are presentational, and a touch can't land outside a 3 px parent.
    expect(strip.contains(hit)).toBe(false)
    expect(strip.getBoundingClientRect().height).toBe(3)
    expect(hit.getBoundingClientRect().height).toBe(9)
    expect(hit.getBoundingClientRect().width).toBe(strip.getBoundingClientRect().width)
    expect(hit.getBoundingClientRect().bottom).toBe(strip.getBoundingClientRect().bottom)
    expect(getComputedStyle(hit).cursor).toBe('pointer')

    await userEvent.click(hit)
    expect(args.onChapterProgressPress).toHaveBeenCalledTimes(1)
  },
}

export const ChapterProgressNoPress: Story = {
  render: () => stripShell({}),
  play: async () => {
    const hit = await screen.findByTestId('chapter-progress-hit')
    expect(hit).toHaveAttribute('aria-disabled', 'true')
    expect(hit.tagName).not.toBe('BUTTON')
    expect(hit).not.toHaveAttribute('aria-label')
    expect(hit).not.toHaveAttribute('aria-haspopup')
    expect(getComputedStyle(hit).cursor).not.toBe('pointer')
    expect(screen.queryByRole('button', { name: t('chapters:popover.title') })).toBeNull()
  },
}

export const ChapterProgressPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  args: { onChapterProgressPress: fn() },
  render: ({ onChapterProgressPress }) =>
    stripShell({ onChapterProgressPress, mobileChipAction: <Tag tone="default">Browse</Tag> }),
  play: async () => {
    await screen.findByText('Browse')
    expect(screen.queryByTestId('chapter-progress-hit')).toBeNull()
    expect(screen.getByRole('progressbar', { name: t('chrome.chapterProgress') })).toBeVisible()
  },
}

// BrowseChip's box: a control-height row, as the reader mounts it.
const BROWSE_CHIP = (
  <View testID="strip-browse" className="h-control-xs justify-center">
    <Tag tone="default">Browse</Tag>
  </View>
)

const STRIP_CHIPS = ['First chip', 'A chip with a long label', 'Third chip', 'Last chip']

// Chips sit in control-height Views (36 px at regular density): offsets are measured on the chip's
// box, not its label, and the strip's vertical clearance needs a known chip height.
export const ChipStripPhone: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'regular' },
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      centerExtras={STRIP_CHIPS.map((label) => (
        <View key={label} testID={`strip-${label}`} className="h-control-xs justify-center">
          <Tag tone="soft">{label}</Tag>
        </View>
      ))}
      mobileChipAction={BROWSE_CHIP}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story phone — the state chips scroll, Browse stays" />
    </ScreenShell>
  ),
  play: async () => {
    const browse = await screen.findByTestId('strip-browse')
    const first = screen.getByTestId(`strip-${STRIP_CHIPS[0]}`)
    const second = screen.getByTestId(`strip-${STRIP_CHIPS[1]}`)
    const strip = screen.getByTestId('reader-chip-strip')
    const browseLeft = browse.getBoundingClientRect().left

    // The scroller itself starts 16 px in: a swipe from the edge is the OS's back gesture.
    expect(strip.getBoundingClientRect().left).toBe(16)
    expect(first.getBoundingClientRect().left).toBe(16)
    expect(second.getBoundingClientRect().left - first.getBoundingClientRect().right).toBe(8)
    // A chip's hit slop must land inside the scroller: a scroll view won't hit-test past its edge.
    expect(strip.getBoundingClientRect().height).toBe(44)
    expect(first.getBoundingClientRect().top - strip.getBoundingClientRect().top).toBe(4)
    expect(strip.getBoundingClientRect().bottom - first.getBoundingClientRect().bottom).toBe(4)
    expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth)
    expect(strip.getBoundingClientRect().right).toBeLessThanOrEqual(browseLeft)

    strip.scrollLeft = 120
    await waitFor(() => expect(first.getBoundingClientRect().left).toBe(-104))
    expect(browse.getBoundingClientRect().left).toBe(browseLeft)
  },
}

// At comfortable density a chip is 40 px, past the 44 px floor once padded: the 4 px stays, a
// shorter chip stays centred, and the strip is as tall as with Browse alone.
export const ChipStripTallChipPhone: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'comfortable' },
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      centerExtras={
        <>
          <View testID="strip-tall" className="h-control-xs justify-center">
            <Tag tone="soft">Tall chip</Tag>
          </View>
          <View testID="strip-short" className="h-6 justify-center">
            <Tag tone="soft">Short chip</Tag>
          </View>
        </>
      }
      mobileChipAction={BROWSE_CHIP}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story phone — a 40 px chip keeps 4 px clear" />
    </ScreenShell>
  ),
  play: async () => {
    const strip = await screen.findByTestId('reader-chip-strip')
    const chip = screen.getByTestId('strip-tall')
    const short = screen.getByTestId('strip-short')
    const chipRect = chip.getBoundingClientRect()
    const stripRect = strip.getBoundingClientRect()
    const shortRect = short.getBoundingClientRect()
    expect(chipRect.height).toBe(40)
    expect(shortRect.height).toBe(24)
    expect(chipRect.top - stripRect.top).toBe(4)
    expect(stripRect.bottom - chipRect.bottom).toBe(4)
    expect(shortRect.top + shortRect.height / 2).toBe(chipRect.top + chipRect.height / 2)
    expect(stripRect.height).toBe(48)
    expect(strip.parentElement?.getBoundingClientRect().height).toBe(57)
  },
}

const LONG_TIME_FRAME: CalendarFrame = {
  calendar: {
    ...EARTH_GREGORIAN,
    displayFormat:
      'The eleventh day of the long rains in the third year of the reign of the Ashen Queen',
  },
  origin: { year: 2024, month: 1, day: 1, hour: 0, minute: 0, second: 0 },
}

// A truncated time chip is a 44 px target in a 36 px box: the strip must not grow to hold it.
export const ChipStripTimeChipPhone: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'regular' },
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      centerExtras={<TimeChip seconds={0} frame={LONG_TIME_FRAME} />}
      mobileChipAction={BROWSE_CHIP}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story phone — a truncated time chip keeps the strip's height" />
    </ScreenShell>
  ),
  play: async () => {
    const strip = await screen.findByTestId('reader-chip-strip')
    const button = await within(strip).findByRole('button', { name: /long rains/ })
    const stripRect = strip.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    expect(stripRect.height).toBe(44)
    expect(strip.parentElement?.getBoundingClientRect().height).toBe(53)
    expect(buttonRect.height).toBe(44)
    expect(buttonRect.top).toBeGreaterThanOrEqual(stripRect.top)
    expect(buttonRect.bottom).toBeLessThanOrEqual(stripRect.bottom)
  },
}

function browseOnlyShell() {
  return (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      mobileChipAction={BROWSE_CHIP}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story phone — Browse alone" />
    </ScreenShell>
  )
}

// With no state chips, Browse still sits at the right edge, and the strip is as tall as it is with
// chips at the same density (ChipStripTimeChipPhone: 53 px).
export const ChipStripBrowseOnlyPhone: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'regular' },
  render: browseOnlyShell,
  play: async () => {
    const browse = await screen.findByTestId('strip-browse')
    expect(browse.getBoundingClientRect().right).toBe(window.innerWidth - 12)
    const strip = screen.getByTestId('reader-chip-strip')
    expect(strip.getBoundingClientRect().height).toBe(44)
    expect(strip.parentElement?.getBoundingClientRect().height).toBe(53)
  },
}

// ChipStripTallChipPhone's strip at the same density: 57 px, so mounting chips doesn't shift it.
export const ChipStripBrowseOnlyComfortablePhone: Story = {
  globals: { viewport: { value: 'mobile1' }, density: 'comfortable' },
  render: browseOnlyShell,
  play: async () => {
    await screen.findByTestId('strip-browse')
    const strip = screen.getByTestId('reader-chip-strip')
    expect(strip.parentElement?.getBoundingClientRect().height).toBe(57)
  },
}

export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-4 p-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="gap-1"
        >
          <Text variant="muted" size="sm">
            {t.name}
          </Text>
          <View className="h-40 overflow-hidden rounded-md border border-border">
            <ScreenShell
              variant="in-story"
              title={<Text size="base">Aria&apos;s Descent / World</Text>}
              chapterProgress={progressAt(45)}
              statusSlot={
                <GenerationStatusPill
                  activePhase="generating-narrative"
                  onCancel={noop}
                  onErrorTap={noop}
                />
              }
              onBack={noop}
              onOpenStorySettings={noop}
              onOpenActions={noop}
            >
              <BodyPlaceholder label="in-story chrome" />
            </ScreenShell>
          </View>
        </View>
      ))}
    </View>
  ),
}

export const ActionsSlot: Story = {
  args: {
    variant: 'app-root',
    onOpenAppSettings: noop,
    actions: <Text>ACTIONS_SLOT</Text>,
    children: <BodyPlaceholder label="actions slot replaces the default Actions icon" />,
  },
  play: async () => {
    await expect(screen.getByText('ACTIONS_SLOT')).toBeInTheDocument()
    // The default Actions IconAction is replaced, not rendered alongside.
    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull()
  },
}

const IN_STORY_MEMORY_RUN_BODY =
  'in-story variant — a pass in flight shows the memory-run banner below the chrome'

export const InStoryMemoryRun: Story = {
  beforeEach: () => {
    openStoryWithPass()
    return clearPass
  },
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label={IN_STORY_MEMORY_RUN_BODY} />
    </ScreenShell>
  ),
  play: async () => {
    const banner = await screen.findByTestId('memory-run-banner')
    expect(within(banner).getByText(t('chrome.memoryBanner.updating'))).toBeInTheDocument()
    const progress = screen.getByRole('progressbar', { name: t('chrome.chapterProgress') })
    expect(progress.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const body = screen.getByText(IN_STORY_MEMORY_RUN_BODY)
    expect(banner.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(within(banner).getByRole('button', { name: t('cancel') }))
    await waitFor(() => expect(memoryRun?.abortController.signal.aborted).toBe(true))
  },
}

// The banner sits below the phone chip strip too, not between the progress strip and it.
export const InStoryMemoryRunPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  beforeEach: () => {
    openStoryWithPass()
    return clearPass
  },
  render: () => (
    <ScreenShell
      variant="in-story"
      title={<Text size="base">Aria&apos;s Descent</Text>}
      chapterProgress={progressAt(35)}
      centerExtras={<Tag tone="soft">Chap 3</Tag>}
      mobileChipAction={<Tag tone="default">Browse</Tag>}
      onBack={noop}
      onOpenStorySettings={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="in-story phone — the banner sits below the chip strip" />
    </ScreenShell>
  ),
  play: async () => {
    const banner = await screen.findByTestId('memory-run-banner')
    await waitFor(() => {
      const chip = screen.getByText('Browse')
      expect(chip.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  },
}

export const AppVariantHasNoMemoryBanner: Story = {
  beforeEach: () => {
    openStoryWithPass()
    return clearPass
  },
  render: () => (
    <ScreenShell
      variant="app"
      title={<Text size="base">App Settings</Text>}
      hideSelfReferentialIcon
      onBack={noop}
      onOpenActions={noop}
    >
      <BodyPlaceholder label="app variant — no memory-run banner, even with a pass in flight" />
    </ScreenShell>
  ),
  play: async () => {
    await screen.findByText('app variant — no memory-run banner, even with a pass in flight')
    expect(screen.queryByTestId('memory-run-banner')).toBeNull()
  },
}

function FirstTierProbe() {
  const [firstTier] = useState(useTier())
  return <Text testID="first-tier">{firstTier}</Text>
}

/** A story's first commit takes its own viewport's tier: phone, after a desktop story. */
export const TierProbeAtPhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => <FirstTierProbe />,
  play: async () => {
    await expect(await screen.findByTestId('first-tier')).toHaveTextContent('phone')
  },
}

/** And desktop after a phone story, or run alone (`-t`), where the page starts elsewhere. */
export const FirstCommitTakesTheViewportTier: Story = {
  render: () => <FirstTierProbe />,
  play: async () => {
    await expect(await screen.findByTestId('first-tier')).toHaveTextContent('desktop')
  },
}
