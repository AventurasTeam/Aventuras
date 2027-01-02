import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import {
  branch,
  character,
  holdWrites,
  leadBridge,
  READS,
  seed,
} from '@/components/entity/lead-story-fixtures'
import { Text } from '@/components/ui/text'
import { BranchLeadReadProvider, useBranchLead, type BranchLeadRead } from '@/hooks/use-branch-lead'
import { t } from '@/lib/i18n'

import { externalCell } from './external-cell'
import { LeadField, type LeadFieldProps } from './lead-field'
import { StorySettingsSaveSessionProvider } from './save-session'
import { StorySettingsSaveBar } from './save-session-chrome'

const KAEL = character('char_kael', 'Kael')
const MIRA = character('char_mira', 'Mira')

const shown = externalCell(true)

type HarnessProps = Partial<Omit<LeadFieldProps, 'active'>>

function Harness({
  read,
  offersNone = true,
  needed = false,
  disabled = false,
  disabledReason,
}: HarnessProps) {
  const live = useBranchLead('b1')
  const active = useSyncExternalStore(shown.subscribe, shown.get)
  return (
    <View className="gap-4 rounded-md bg-bg-base p-4" style={{ width: 720 }}>
      <StorySettingsSaveSessionProvider onCommit={async () => {}} confirmFlagged={false}>
        <LeadField
          read={read ?? live}
          offersNone={offersNone}
          needed={needed}
          active={active}
          disabled={disabled}
          disabledReason={disabledReason}
        />
        <StorySettingsSaveBar enabled />
      </StorySettingsSaveSessionProvider>
      <Text testID="tab-active">{String(active)}</Text>
    </View>
  )
}

/** The line asking for a lead, with or without someone to pick: for a check that none shows. */
const ANY_LEAD_LINE = /^This story needs a lead/

const COPY = {
  hint: t('storySettings:generation.leadHint'),
  none: t('storySettings:generation.leadNone'),
  loading: t('storySettings:generation.leadLoading'),
  failed: t('storySettings:generation.leadFailed'),
  retry: t('storySettings:generation.leadRetry'),
  needed: t('storySettings:generation.leadNeeded'),
  noneActive: t('world:lead.noneActive'),
  retired: t('world:status.retired'),
  inFlight: t('generationGate.inFlight'),
  clear: t('picker.clear'),
}

const field = () => screen.getByTestId('story-lead')
const writingField = () => field().closest('[aria-busy="true"]')

async function openList(rows: number): Promise<HTMLElement[]> {
  await waitFor(() => expect(field()).toBeEnabled())
  await userEvent.click(field())
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(rows))
  return screen.getAllByRole('option')
}

async function expectListClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryAllByRole('option')).toHaveLength(0))
}

/** The writes so far, the last one settled and read back: a pick made before that is ignored. */
async function expectLanded(writes: (string | null)[], reads: string): Promise<void> {
  await waitFor(() => expect(branch.writes).toEqual(writes))
  await waitFor(() => {
    expect(writingField()).toBeNull()
    expect(field()).toHaveTextContent(reads)
  })
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/LeadField',
  component: Harness,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <BranchLeadReadProvider value={READS}>
        <Story />
      </BranchLeadReadProvider>
    ),
  ],
  beforeEach: () => {
    seed([KAEL, MIRA], 'char_mira')
    shown.set(true)
    const previous = window.aventurasDb
    window.aventurasDb = leadBridge()
    return () => {
      window.aventurasDb = previous
    }
  },
}
export default meta
type Story = StoryObj<typeof Harness>

export const ListsActiveCharactersAndARetiredLead: Story = {
  beforeEach: () =>
    seed(
      [
        character('char_mira', 'Mira', { status: 'retired' }),
        KAEL,
        character('char_ghost', 'Ghost', { status: 'staged' }),
        character('char_vorne', 'Vorne', { status: 'retired' }),
      ],
      'char_mira',
    ),
  play: async () => {
    await waitFor(() => expect(field()).toHaveTextContent('Mira'))
    expect(within(field()).getByText(COPY.retired)).toBeInTheDocument()
    expect(screen.getByText(COPY.hint)).toBeInTheDocument()
    // A × would clear past `offersNone`: `No lead` is the only way to unset.
    expect(screen.queryByRole('button', { name: COPY.clear })).not.toBeInTheDocument()

    const [none, kael, mira] = await openList(3)
    expect(none).toHaveTextContent(COPY.none)
    expect(kael).toHaveTextContent('Kael')
    expect(mira).toHaveTextContent('Mira')
    expect(within(mira!).getByText(COPY.retired)).toBeInTheDocument()
  },
}

export const NoLeadIsLeftOutWhereTheStoryNeedsOne: Story = {
  args: { offersNone: false },
  play: async () => {
    const [kael, mira] = await openList(2)
    expect(kael).toHaveTextContent('Kael')
    expect(mira).toHaveTextContent('Mira')
  },
}

export const APickWritesAtOnce: Story = {
  play: async () => {
    const [, kael] = await openList(3)
    await userEvent.click(kael!)

    await expectLanded(['char_kael'], 'Kael')
    // The lead is never part of the session's save.
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

export const NoLeadClears: Story = {
  play: async () => {
    const [none] = await openList(3)
    await userEvent.click(none!)

    await expectLanded([null], COPY.none)
    // This draft needs no lead, so an empty field is no problem to report.
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()
    expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument()
  },
}

// Each pick of what already stands is followed by one that writes, so a stray write would show.
export const PickingWhatStandsWritesNothing: Story = {
  play: async () => {
    const [, , mira] = await openList(3)
    await userEvent.click(mira!)
    await expectListClosed()

    await userEvent.click((await openList(3))[0]!)
    await expectLanded([null], COPY.none)
    await expectListClosed()

    await userEvent.click((await openList(3))[0]!)
    await expectListClosed()

    await userEvent.click((await openList(3))[1]!)
    await expectLanded([null, 'char_kael'], 'Kael')
  },
}

export const OfTwoWithOneNameThePressedOneIsSet: Story = {
  args: { offersNone: false },
  beforeEach: () =>
    seed(
      [
        character('char_kael_old', 'Kael', { createdAt: 1 }),
        character('char_kael_new', 'Kael', { createdAt: 2 }),
      ],
      null,
    ),
  play: async () => {
    await userEvent.click((await openList(2))[1]!)
    await expectLanded(['char_kael_new'], 'Kael')
    await expectListClosed()

    await userEvent.click((await openList(2))[0]!)
    await expectLanded(['char_kael_new', 'char_kael_old'], 'Kael')
  },
}

// lessons-learned/rnweb-disabled-under-focus-blurs.md: disabled, the field would lose focus.
export const TheFieldDimsAndKeepsFocusWhileItWrites: Story = {
  play: async () => {
    const release = holdWrites()
    // A write left held keeps the branch's lock, and the stories after this one would hang on it.
    try {
      const [, kael] = await openList(3)
      await userEvent.click(kael!)

      await waitFor(() => expect(writingField()).not.toBeNull())
      expect(getComputedStyle(writingField()!).opacity).toBe('0.5')
      await waitFor(() => expect(field()).toHaveFocus())
      expect(field()).toBeEnabled()
      expect(field()).toHaveTextContent('Mira')
    } finally {
      release()
    }

    await expectLanded(['char_kael'], 'Kael')
    expect(field()).toHaveFocus()
  },
}

export const ALineAsksForTheLeadTheDraftNeeds: Story = {
  args: { needed: true, offersNone: false },
  beforeEach: () => seed([KAEL, MIRA], null),
  play: async () => {
    expect(await screen.findByText(COPY.needed)).toBeInTheDocument()

    await userEvent.click((await openList(2))[0]!)

    await expectLanded(['char_kael'], 'Kael')
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()
  },
}

export const TheLineSaysWhenThereIsNoOneToPick: Story = {
  args: { needed: true, offersNone: true },
  beforeEach: () => seed([character('char_ghost', 'Ghost', { status: 'staged' })], null),
  play: async () => {
    expect(
      await screen.findByText(
        'This story needs a lead on this branch, and it has no active character. Add or activate one in World.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(COPY.needed)).not.toBeInTheDocument()
  },
}

export const SaysWhenNoCharacterIsActive: Story = {
  args: { offersNone: false },
  beforeEach: () => seed([character('char_ghost', 'Ghost', { status: 'staged' })], null),
  play: async () => {
    await waitFor(() => expect(field()).toBeEnabled())
    await userEvent.click(field())
    expect(await screen.findByText(COPY.noneActive)).toBeInTheDocument()
  },
}

const unread = (status: 'pending' | 'failed', retry = () => {}): BranchLeadRead => ({
  status,
  branchId: 'b1',
  lead: undefined,
  characters: [],
  retry,
})

// `needed` in both: a read that hasn't said there is no lead must not claim it.
export const PendingReadsAsLoading: Story = {
  args: { read: unread('pending'), needed: true },
  play: async () => {
    expect(field()).toBeDisabled()
    expect(field()).toHaveTextContent(COPY.loading)
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()
  },
}

const retryRead = fn()

export const AFailedReadOffersAnotherTry: Story = {
  args: { read: unread('failed', retryRead), needed: true },
  play: async () => {
    expect(screen.getByText(COPY.failed)).toBeInTheDocument()
    expect(screen.queryByTestId('story-lead')).not.toBeInTheDocument()
    expect(screen.queryByText(ANY_LEAD_LINE)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: COPY.retry }))
    expect(retryRead).toHaveBeenCalledTimes(1)
  },
}

export const TheRunGateDisablesItWithItsReason: Story = {
  args: { disabled: true, disabledReason: COPY.inFlight },
  play: async () => {
    await waitFor(() => expect(field()).toHaveTextContent('Mira'))
    expect(field()).toBeDisabled()
    expect(field().closest('[title]')).toHaveAttribute('title', COPY.inFlight)
  },
}

export const HidingTheTabClosesTheList: Story = {
  play: async () => {
    await openList(3)
    shown.set(false)
    await expectListClosed()

    shown.set(true)
    await waitFor(() => expect(screen.getByTestId('tab-active')).toHaveTextContent('true'))
    await waitFor(() => expect(field()).toBeEnabled())
    expect(screen.queryAllByRole('option')).toHaveLength(0)

    await openList(3)
    expect(branch.writes).toEqual([])
  },
}
