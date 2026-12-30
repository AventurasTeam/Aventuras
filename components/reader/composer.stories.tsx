import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { createRef, useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

import { Composer, type ComposerHandle } from './composer'

const meta = {
  title: 'Compounds/Reader/Composer',
  component: Composer,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: { onSend: fn(), onCancel: fn() },
} satisfies Meta<typeof Composer>

export default meta
type Story = StoryObj<typeof meta>

export const ModesVisible: Story = { args: { modesEnabled: true, isGenerating: false } }

export const ModesHidden: Story = { args: { modesEnabled: false, isGenerating: false } }

export const Generating: Story = { args: { modesEnabled: true, isGenerating: true } }

/** No story to draft against — the whole composer is inert and says why. */
export const Disabled: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    disabled: true,
    disabledReason: 'Loading this branch…',
  },
}

/** The reader's edit gate is held: Send is refused, the draft and the mode picker stay live. */
export const SendBlocked: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    sendBlocked: true,
    disabledReason: 'Unavailable while generating.',
  },
  play: async ({ canvas }) => {
    const send = canvas.getByRole('button', { name: 'Send' })
    await expect(send).toBeDisabled()
    await expect(send.parentElement?.getAttribute('title')).toBe('Unavailable while generating.')
  },
}

/** The reader shares its room out by these: the strip's fold, and what an entry's editor takes. */
export const FocusReportsUp: Story = {
  args: { modesEnabled: true, isGenerating: false, onFocus: fn(), onBlur: fn() },
  play: async ({ args, canvas }) => {
    expect(args.onFocus).not.toHaveBeenCalled()
    await userEvent.click(canvas.getByRole('textbox'))
    expect(args.onFocus).toHaveBeenCalledTimes(1)
    expect(args.onBlur).not.toHaveBeenCalled()
    await userEvent.tab()
    expect(args.onBlur).toHaveBeenCalledTimes(1)
  },
}

/** An empty draft disables Send with nothing to explain, so the gate's reason stays off it. */
export const EmptyDraftShowsNoReason: Story = {
  args: {
    modesEnabled: false,
    isGenerating: false,
    disabledReason: 'Unavailable while generating.',
  },
  play: async ({ canvas }) => {
    const send = canvas.getByRole('button', { name: 'Send' })
    await expect(send).toBeDisabled()
    await expect(send.parentElement?.getAttribute('title')).toBeNull()
  },
}

/**
 * Send hands the draft up and clears the input. The keyboard dismissal that
 * rides along on native has no web equivalent, so this pins the surviving half:
 * dismissal never swallows the submit.
 */
export const SendHandsUpDraftAndClears: Story = {
  args: { modesEnabled: false, isGenerating: false },
  play: async ({ args, canvasElement }) => {
    const input = canvasElement.querySelector('textarea')
    if (input == null) throw new Error('composer input not found')

    await userEvent.click(input)
    await userEvent.type(input, 'I step into the dim light.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() =>
      expect(args.onSend).toHaveBeenCalledWith('I step into the dim light.', 'free'),
    )
    await waitFor(() => expect(input.value).toBe(''))
  },
}

/** An empty draft is not sendable, so Send is inert rather than dispatching. */
export const EmptyDraftDoesNotSend: Story = {
  args: { modesEnabled: false, isGenerating: false },
  play: ({ args }) => {
    const send = screen.getByRole('button', { name: 'Send' })
    // The shipped gate is an inline pointer-events style, not just an attribute
    // (rn-primitives doesn't reliably block disabled clicks on web).
    expect(getComputedStyle(send).pointerEvents).toBe('none')
    expect(args.onSend).not.toHaveBeenCalled()
  },
}

// Canon's copy (principles.md → Composer mode), hand-written: the stories render the locale's.
const CANON_LEAD_LINE =
  'This story needs a lead on this branch before it can continue. Set one in World.'
const LEAD_MISSING_REASON = t('reader:composerLeadMissing')

const leadMissingRef = createRef<ComposerHandle>()

/**
 * The branch needs a lead and has none: Send refuses with the draft kept, the picker disables on
 * Free, the mode resets, and the reason line says why.
 */
export const LeadMissing: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    leadMissingReason: LEAD_MISSING_REASON,
  },
  render: (args) => <Composer ref={leadMissingRef} {...args} />,
  play: async ({ args, canvasElement }) => {
    // renderTrigger's label + selected-option compose with no separator ('Mode'+'Free' → 'Mode Free').
    const mode = await screen.findByRole('button', { name: 'Mode Free' })
    expect(mode).toHaveAttribute('aria-disabled', 'true')
    const input = canvasElement.querySelector('textarea')
    if (input == null) throw new Error('composer input not found')
    // A non-free mode seeded past the inert picker: the reset must hold against the draft itself.
    leadMissingRef.current?.restoreDraft('draw my blade', 'do')
    await waitFor(() => expect(input.value).toBe('draw my blade'))
    expect(screen.getByRole('button', { name: 'Mode Free' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(leadMissingRef.current?.getDraft().mode).toBe('free')
    expect(screen.getByText(CANON_LEAD_LINE)).toBeVisible()

    const send = screen.getByRole('button', { name: t('reader:send') })
    expect(send).toBeDisabled()
    expect(send.parentElement?.getAttribute('title')).toBe(LEAD_MISSING_REASON)
    // userEvent won't press through pointer-events: none; fireEvent does, and Send must still drop
    // it (the disabled control or handleSubmit's backstop).
    fireEvent.click(send)
    expect(args.onSend).not.toHaveBeenCalled()
    expect(input.value).toBe('draw my blade')
  },
}

/** Modes hidden (creative, or the story's toggle off): the line shows and Send still refuses. */
export const LeadMissingModesHidden: Story = {
  args: {
    modesEnabled: false,
    isGenerating: false,
    leadMissingReason: LEAD_MISSING_REASON,
  },
  play: async ({ args, canvasElement }) => {
    const input = canvasElement.querySelector('textarea')
    if (input == null) throw new Error('composer input not found')
    await userEvent.type(input, 'I knock.')
    await waitFor(() => expect(input.value).toBe('I knock.'))
    expect(screen.getByText(CANON_LEAD_LINE)).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Mode/ })).not.toBeInTheDocument()

    const send = screen.getByRole('button', { name: t('reader:send') })
    expect(send).toBeDisabled()
    fireEvent.click(send)
    expect(args.onSend).not.toHaveBeenCalled()
    expect(input.value).toBe('I knock.')
  },
}

/** A turn generating doesn't take the line: the lead's reason stays under Cancel. */
export const LeadMissingWhileGenerating: Story = {
  args: {
    modesEnabled: true,
    isGenerating: true,
    leadMissingReason: LEAD_MISSING_REASON,
  },
  play: async () => {
    expect(await screen.findByRole('button', { name: t('cancel') })).toBeVisible()
    expect(screen.getByText(CANON_LEAD_LINE)).toBeVisible()
  },
}

const leadReturnsRef = createRef<ComposerHandle>()

function LeadToggleHarness(props: ComponentProps<typeof Composer>) {
  const [leadMissing, setLeadMissing] = useState(false)
  return (
    <View className="gap-4">
      <Button variant="secondary" onPress={() => setLeadMissing((missing) => !missing)}>
        <Text>Toggle lead</Text>
      </Button>
      <Composer
        ref={leadReturnsRef}
        {...props}
        leadMissingReason={leadMissing ? LEAD_MISSING_REASON : undefined}
      />
    </View>
  )
}

/** Losing the lead resets the mode to Free, so the lead coming back (undo, Set as lead) keeps Free. */
export const LeadReturnsKeepsFree: Story = {
  args: { modesEnabled: true, isGenerating: false },
  render: (args) => <LeadToggleHarness {...args} />,
  play: async ({ args, canvasElement }) => {
    const input = canvasElement.querySelector('textarea')
    if (input == null) throw new Error('composer input not found')
    leadReturnsRef.current?.restoreDraft('', 'do')
    await screen.findByRole('button', { name: 'Mode Do' })

    const toggle = screen.getByRole('button', { name: 'Toggle lead' })
    await userEvent.click(toggle)
    await waitFor(() => expect(screen.getByText(LEAD_MISSING_REASON)).toBeVisible())
    await userEvent.click(toggle)
    await waitFor(() => expect(screen.queryByText(LEAD_MISSING_REASON)).not.toBeInTheDocument())

    const mode = screen.getByRole('button', { name: 'Mode Free' })
    expect(mode).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.type(input, 'draw my blade')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(args.onSend).toHaveBeenCalledWith('draw my blade', 'free'))
  },
}

/**
 * A pending embedder swap on a branch with no lead sets both reasons — e.g. the reader route's
 * `disabled={!hydrationSucceeded || swapPending}`. The disabled reason wins.
 */
export const DisabledReasonWinsOverLeadMissing: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    disabled: true,
    disabledReason: 'Switching writer models…',
    leadMissingReason: LEAD_MISSING_REASON,
  },
  play: async ({ args }) => {
    await waitFor(() => expect(screen.getByText(args.disabledReason as string)).toBeVisible(), {
      timeout: 3000,
    })
    expect(screen.queryByText(args.leadMissingReason as string)).not.toBeInTheDocument()
  },
}

// The wireframe's words, hand-written: the stories render the locale's.
const DEEP_LABEL = 'Deep'
const DEEP_HINT =
  'Capture the next turn with its vectors, so every value can be simulated. Clears once one is saved.'

const deepBox = () => screen.getByRole('checkbox', { name: DEEP_LABEL })
const sendButton = () => screen.getByRole('button', { name: t('reader:send') })
// The title a hover over the control shows, a disabled one included.
const deepReason = () => deepBox().closest('[title]')?.getAttribute('title') ?? null

/** The box follows its request, as the reader's hook has it. */
function DeepHarness(props: ComponentProps<typeof Composer>) {
  const [requested, setRequested] = useState(props.deep?.requested ?? false)
  return (
    <Composer
      {...props}
      deep={{
        requested,
        onChange: (next) => {
          props.deep?.onChange(next)
          setRequested(next)
        },
      }}
    />
  )
}

/** The reader passes no `deep` unless both probe switches are on and it is offered here. */
export const DeepAbsent: Story = {
  args: { modesEnabled: true, isGenerating: false },
  play: async () => {
    expect(sendButton()).toBeVisible()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  },
}

/** The box, its label and Space, held or not, each toggle it once. An empty draft holds only Send. */
export const DeepToggles: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    deep: { requested: false, onChange: fn() },
  },
  render: (args) => <DeepHarness {...args} />,
  play: async ({ args }) => {
    const box = deepBox()
    const send = sendButton()
    expect(send).toBeDisabled()
    expect(box).not.toHaveAttribute('aria-disabled', 'true')
    expect(box).not.toBeChecked()
    expect(deepReason()).toBe(DEEP_HINT)
    expect(box.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // The drawn box takes no pointer: a press over it lands on the control itself.
    const drawn = box.querySelector('[aria-hidden="true"]')
    if (drawn == null) throw new Error('drawn box not found')
    const { left, top, width, height } = drawn.getBoundingClientRect()
    expect(document.elementFromPoint(left + width / 2, top + height / 2)).toBe(box)
    // One tab stop: the drawn box is a button of its own underneath.
    expect(drawn.querySelector('button')).toHaveAttribute('tabindex', '-1')
    await userEvent.click(box)
    await waitFor(() => expect(box).toBeChecked())
    expect(args.deep?.onChange).toHaveBeenCalledTimes(1)
    expect(args.deep?.onChange).toHaveBeenLastCalledWith(true)

    await userEvent.click(within(box).getByText(DEEP_LABEL))
    await waitFor(() => expect(box).not.toBeChecked())
    expect(args.deep?.onChange).toHaveBeenCalledTimes(2)
    expect(args.deep?.onChange).toHaveBeenLastCalledWith(false)

    box.focus()
    await userEvent.keyboard(' ')
    await waitFor(() => expect(box).toBeChecked())
    expect(args.deep?.onChange).toHaveBeenCalledTimes(3)
    expect(args.deep?.onChange).toHaveBeenLastCalledWith(true)

    // Dispatched by hand: user-event's held keys carry `repeat: false`.
    const held = [false, true, true, true].map((repeat) =>
      box.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', repeat, bubbles: true, cancelable: true }),
      ),
    )
    // `false` is a cancelled keydown, so the held key scrolls nothing.
    expect(held).toEqual([false, false, false, false])
    expect(args.deep?.onChange).toHaveBeenCalledTimes(4)
    expect(args.deep?.onChange).toHaveBeenLastCalledWith(false)
    await waitFor(() => expect(box).not.toBeChecked())
  },
}

/** A missing lead refuses Send; the request outlives it, so the box stays live. */
export const DeepLiveWithNoLead: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    leadMissingReason: LEAD_MISSING_REASON,
    deep: { requested: false, onChange: fn() },
  },
  render: (args) => <DeepHarness {...args} />,
  play: async ({ args }) => {
    const box = deepBox()
    expect(sendButton()).toBeDisabled()
    expect(box).not.toHaveAttribute('aria-disabled', 'true')
    expect(deepReason()).toBe(DEEP_HINT)

    await userEvent.click(box)

    await waitFor(() => expect(box).toBeChecked())
    expect(args.deep?.onChange).toHaveBeenCalledTimes(1)
  },
}

/** The reader's gate holds the box with Send and for the same reason, a standing request shown. */
export const DeepHeldWithSend: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    sendBlocked: true,
    disabledReason: 'Unavailable while generating.',
    deep: { requested: true, onChange: fn() },
  },
  play: async ({ args }) => {
    const box = deepBox()
    // RN-Web renders the row as a div, which jest-dom never calls disabled.
    expect(box).toHaveAttribute('aria-disabled', 'true')
    expect(box).toHaveAttribute('tabindex', '-1')
    expect(box).toBeChecked()
    expect(deepReason()).toBe('Unavailable while generating.')

    // Past user-event's pointer-events check, so only the disabled wiring stops the press. A div
    // keeps focus as it disables, so Space can still arrive.
    fireEvent.click(box)
    fireEvent.keyDown(box, { key: ' ' })
    expect(args.deep?.onChange).not.toHaveBeenCalled()
  },
}

/** An inert composer holds it too, with the composer's reason. */
export const DeepHeldWhileInert: Story = {
  args: {
    modesEnabled: true,
    isGenerating: false,
    disabled: true,
    disabledReason: 'Loading this branch…',
    deep: { requested: false, onChange: fn() },
  },
  play: async () => {
    expect(deepBox()).toHaveAttribute('aria-disabled', 'true')
    expect(deepReason()).toBe('Loading this branch…')
  },
}

/** While a turn runs, Cancel takes Send's place and the box stays, held, showing its request. */
export const DeepBesideCancel: Story = {
  args: {
    modesEnabled: true,
    isGenerating: true,
    sendBlocked: true,
    disabledReason: 'Unavailable while generating.',
    deep: { requested: true, onChange: fn() },
  },
  play: async () => {
    const box = deepBox()
    const cancel = screen.getByRole('button', { name: t('cancel') })
    expect(screen.queryByRole('button', { name: t('reader:send') })).not.toBeInTheDocument()
    expect(box).toBeVisible()
    expect(box).toBeChecked()
    expect(box).toHaveAttribute('aria-disabled', 'true')
    expect(box.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  },
}

const phoneDeepRef = createRef<ComposerHandle>()

/** A 360 px phone, with the route's `px-6`: the widest mode, the box and Cancel share 312 px. */
export const DeepFitsAPhone: Story = {
  globals: { viewport: { value: 'mobile2' } },
  args: {
    modesEnabled: true,
    isGenerating: true,
    sendBlocked: true,
    disabledReason: 'Unavailable while generating.',
    deep: { requested: true, onChange: fn() },
  },
  render: (args) => (
    <View className="px-6" style={{ width: 360 }}>
      <Composer ref={phoneDeepRef} {...args} />
    </View>
  ),
  play: async () => {
    phoneDeepRef.current?.restoreDraft('', 'think')
    expect(await screen.findByRole('button', { name: 'Mode Think' })).toBeVisible()
    expect(screen.getByRole('button', { name: t('cancel') })).toBeVisible()

    // On the composer, not the frame: the frame's own padding would hide 24 px of overflow.
    const composer = screen.getByTestId('composer')
    expect(composer.clientWidth).toBe(312)
    expect(composer.scrollWidth).toBeLessThanOrEqual(composer.clientWidth)
  },
}

/** Compact density, where the control height alone falls under a phone's 44 px tap floor. */
export const DeepPhoneFloorAtCompact: Story = {
  globals: { viewport: { value: 'mobile2' }, density: 'compact' },
  args: {
    modesEnabled: true,
    isGenerating: false,
    deep: { requested: false, onChange: fn() },
  },
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'))
    await waitFor(() => expect(deepBox().getBoundingClientRect().height).toBeGreaterThanOrEqual(44))
  },
}
