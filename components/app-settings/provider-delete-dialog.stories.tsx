import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'

import { providerDeleteCopy, type ProviderDeleteCopy } from './provider-delete-copy'
import { ProviderDeleteDialog, type ProviderDeleteDialogPhase } from './provider-delete-dialog'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone390' } }

const NAME = 'Local llama.cpp'

// app-settings.md → Provider menu (⋯)'s copy as the dialog renders it, bullets included.
const COPY = {
  blockerTitle: 'Can\'t delete "Local llama.cpp" yet',
  confirmTitle: 'Delete provider "Local llama.cpp"?',
  isDefault:
    "• It's the default provider. Pick a different default in App Settings → Providers → Default before deleting it.",
  appEmbedder:
    "• It's the default embedder for new stories. Pick another in App Settings → Memory before deleting it.",
  storyBlocker:
    '• The story "The Long Night" embeds through it. Switch its embedder in Story Settings → Memory before deleting it.',
  loneStoryBlocker:
    'The story "Ash and Ember" embeds through it. Switch its embedder in Story Settings → Memory before deleting it.',
  profiles: '• 2 model profiles use this provider. Their model selection will fail at next use.',
  stories:
    '• 1 story has model overrides on this provider: "The Long Night". Its overridden slots will fail at next use.',
  noImpact: "This can't be undone.",
  ok: 'OK',
  cancel: 'Cancel',
  confirm: 'Delete provider',
  failed: "Couldn't delete the provider.",
}

const BLOCKED_THREE_WAYS = providerDeleteCopy(NAME, {
  status: 'blocked',
  blockers: {
    isDefault: true,
    appEmbedder: true,
    stories: [{ id: 'story_a', title: 'The Long Night' }],
  },
})
const BLOCKED_BY_A_STORY = providerDeleteCopy(NAME, {
  status: 'blocked',
  blockers: {
    isDefault: false,
    appEmbedder: false,
    stories: [{ id: 'story_b', title: 'Ash and Ember' }],
  },
})
const CONFIRM_WITH_IMPACT = providerDeleteCopy(NAME, {
  status: 'clear',
  impact: {
    profileIds: ['prof_fast', 'prof_heavy'],
    stories: [{ id: 'story_a', title: 'The Long Night' }],
  },
})
const CONFIRM_NO_IMPACT = providerDeleteCopy(NAME, {
  status: 'clear',
  impact: { profileIds: [], stories: [] },
})

type HarnessProps = {
  copy: ProviderDeleteCopy
  phase: ProviderDeleteDialogPhase
  onDelete: () => void
  onOpenChange: (open: boolean) => void
  /** Set: `Delete provider` turns the open dialog into this blocker, as a `blocked` result does. */
  blockedWith?: ProviderDeleteCopy
  /** Set: `Delete provider` starts the run, so the pressed button disables under focus. */
  pendsOnDelete?: boolean
}

/** Holds the open state and the copy as the flow that renders the dialog does; the spies see every call. */
function DialogHarness({
  copy: initialCopy,
  phase: initialPhase,
  onDelete,
  onOpenChange,
  blockedWith,
  pendsOnDelete,
}: HarnessProps) {
  const [open, setOpen] = useState(true)
  const [copy, setCopy] = useState(initialCopy)
  const [phase, setPhase] = useState(initialPhase)
  return (
    <View>
      <TierMark />
      <ProviderDeleteDialog
        open={open}
        onOpenChange={(next) => {
          onOpenChange(next)
          setOpen(next)
        }}
        copy={copy}
        phase={phase}
        onDelete={() => {
          onDelete()
          if (blockedWith !== undefined) setCopy(blockedWith)
          if (pendsOnDelete) setPhase('pending')
        }}
      />
    </View>
  )
}

const meta: Meta<typeof DialogHarness> = {
  title: 'Compounds/AppSettings/ProviderDeleteDialog',
  component: DialogHarness,
  parameters: { layout: 'centered' },
  args: {
    copy: CONFIRM_NO_IMPACT,
    phase: 'idle',
    onDelete: fn(),
    onOpenChange: fn(),
  },
}

export default meta
type Story = StoryObj<typeof meta>

function onTier(tier: Tier): Pick<Story, 'globals'> {
  return tier === 'phone' ? { globals: PHONE } : {}
}

/** Every blocker as one list, and `OK` alone: no fix-it action. */
function blockerStory(tier: Tier): Story {
  return {
    ...onTier(tier),
    args: { copy: BLOCKED_THREE_WAYS },
    play: async ({ args }) => {
      await waitForTier(tier, WAIT)
      const dialog = await screen.findByRole('alertdialog', { name: COPY.blockerTitle }, WAIT)
      for (const line of [COPY.isDefault, COPY.appEmbedder, COPY.storyBlocker]) {
        await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(line))
      }
      expect(within(dialog).getAllByRole('button')).toHaveLength(1)
      const ok = within(dialog).getByRole('button', { name: COPY.ok })
      await waitFor(() => expect(ok).toHaveFocus(), WAIT)
      await userEvent.click(ok)
      await waitFor(() => expect(args.onOpenChange).toHaveBeenCalledWith(false), WAIT)
      expect(args.onDelete).not.toHaveBeenCalled()
    },
  }
}

export const BlockerShowsOkAlone = blockerStory('desktop')
export const BlockerShowsOkAlonePhone = blockerStory('phone')

/** The confirm lists its impact, opens on `Cancel`, and `Delete provider` hands the press up. */
function confirmStory(tier: Tier): Story {
  return {
    ...onTier(tier),
    args: { copy: CONFIRM_WITH_IMPACT },
    play: async ({ args }) => {
      await waitForTier(tier, WAIT)
      const dialog = await screen.findByRole('alertdialog', { name: COPY.confirmTitle }, WAIT)
      await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.profiles))
      await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.stories))
      const cancel = within(dialog).getByRole('button', { name: COPY.cancel })
      await waitFor(() => expect(cancel).toHaveFocus(), WAIT)
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.confirm }))
      await waitFor(() => expect(args.onDelete).toHaveBeenCalledTimes(1), WAIT)
      // Not a closer: the flow closes the dialog on the delete's result.
      expect(args.onOpenChange).not.toHaveBeenCalled()
    },
  }
}

export const ConfirmFocusesCancel = confirmStory('desktop')
export const ConfirmFocusesCancelPhone = confirmStory('phone')

/** The delete is running: nothing answers until it settles. */
function pendingStory(tier: Tier): Story {
  return {
    ...onTier(tier),
    args: { copy: CONFIRM_WITH_IMPACT, phase: 'pending' },
    play: async ({ args }) => {
      await waitForTier(tier, WAIT)
      const dialog = await screen.findByRole('alertdialog', { name: COPY.confirmTitle }, WAIT)
      const cancel = within(dialog).getByRole('button', { name: COPY.cancel })
      const confirm = within(dialog).getByRole('button', { name: COPY.confirm })
      expect(confirm).toHaveAttribute('aria-busy', 'true')
      for (const button of [cancel, confirm]) {
        expect(button).toHaveAttribute('aria-disabled', 'true')
        await userEvent.click(button, { pointerEventsCheck: 0 })
      }
      await userEvent.keyboard('{Escape}')
      expect(args.onDelete).not.toHaveBeenCalled()
      expect(args.onOpenChange).not.toHaveBeenCalled()
      await expect(dialog).toBeInTheDocument()
    },
  }
}

export const PendingDisablesBoth = pendingStory('desktop')
export const PendingDisablesBothPhone = pendingStory('phone')

/** The press that starts the delete disables the focused button; the dialog keeps focus. */
function focusStaysStory(tier: Tier): Story {
  return {
    ...onTier(tier),
    args: { copy: CONFIRM_WITH_IMPACT, pendsOnDelete: true },
    play: async () => {
      await waitForTier(tier, WAIT)
      const dialog = await screen.findByRole('alertdialog', { name: COPY.confirmTitle }, WAIT)
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.confirm }))
      await waitFor(
        () =>
          expect(within(dialog).getByRole('button', { name: COPY.confirm })).toHaveAttribute(
            'aria-busy',
            'true',
          ),
        WAIT,
      )
      await waitFor(
        () => expect(dialog).toContainElement(document.activeElement as HTMLElement),
        WAIT,
      )
    },
  }
}

export const FocusStaysInsideOnceItRuns = focusStaysStory('desktop')
export const FocusStaysInsideOnceItRunsPhone = focusStaysStory('phone')

/** A thrown delete: the line shows, and both buttons stay live for a retry or Cancel. */
function failedStory(tier: Tier): Story {
  return {
    ...onTier(tier),
    args: { copy: CONFIRM_WITH_IMPACT, phase: 'failed' },
    play: async ({ args }) => {
      await waitForTier(tier, WAIT)
      const dialog = await screen.findByRole('alertdialog', { name: COPY.confirmTitle }, WAIT)
      await expect(within(dialog).getByRole('alert')).toHaveTextContent(COPY.failed)
      for (const name of [COPY.cancel, COPY.confirm]) {
        expect(within(dialog).getByRole('button', { name })).not.toHaveAttribute(
          'aria-disabled',
          'true',
        )
      }
      await userEvent.click(within(dialog).getByRole('button', { name: COPY.confirm }))
      await waitFor(() => expect(args.onDelete).toHaveBeenCalledTimes(1), WAIT)
    },
  }
}

export const FailedShowsTheLine = failedStory('desktop')
export const FailedShowsTheLinePhone = failedStory('phone')

/** A lone line reads as a sentence; the copy turning into a blocker while open shows the blocker. */
function blockedTurnStory(tier: Tier): Story {
  return {
    ...onTier(tier),
    args: { copy: CONFIRM_NO_IMPACT, blockedWith: BLOCKED_BY_A_STORY },
    play: async ({ args }) => {
      await waitForTier(tier, WAIT)
      const confirm = await screen.findByRole('alertdialog', { name: COPY.confirmTitle }, WAIT)
      await expect(confirm).toHaveAccessibleDescription(expect.stringContaining(COPY.noImpact))
      await expect(confirm).not.toHaveAccessibleDescription(expect.stringContaining('•'))
      await userEvent.click(within(confirm).getByRole('button', { name: COPY.confirm }))
      const blocker = await screen.findByRole('alertdialog', { name: COPY.blockerTitle }, WAIT)
      await expect(blocker).toHaveAccessibleDescription(
        expect.stringContaining(COPY.loneStoryBlocker),
      )
      await expect(blocker).not.toHaveAccessibleDescription(expect.stringContaining('•'))
      expect(within(blocker).getAllByRole('button')).toHaveLength(1)
      expect(within(blocker).getByRole('button', { name: COPY.ok })).toBeInTheDocument()
      expect(args.onDelete).toHaveBeenCalledTimes(1)
      expect(args.onOpenChange).not.toHaveBeenCalled()
    },
  }
}

export const BlockedResultTurnsIntoTheBlocker = blockedTurnStory('desktop')
export const BlockedResultTurnsIntoTheBlockerPhone = blockedTurnStory('phone')
