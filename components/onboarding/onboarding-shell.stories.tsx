import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useState } from 'react'
import { View, type ViewStyle } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { t } from '@/lib/i18n'

import { OnboardingShell, type OnboardingShellProps } from './onboarding-shell'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const FRAME: ViewStyle = { height: 640 }
const PHONE_360 = { viewport: { value: 'phone360' } }

const COPY = {
  title: t('onboarding:shell.title'),
  skip: t('onboarding:shell.skip'),
  back: t('onboarding:shell.back'),
  next: t('onboarding:shell.next'),
  finish: t('onboarding:shell.finish'),
  error: t('onboarding:errors.exitFailed'),
}

const button = (name: string) => screen.getByRole('button', { name })
const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true'
const card = () => screen.getByTestId('onboarding-card')
const pageWidth = () => document.documentElement.clientWidth
const middle = (box: DOMRect) => box.top + box.height / 2

function StepBody() {
  return (
    <Text size="sm">
      A step&apos;s fields sit here, scrolling inside the card when they run long.
    </Text>
  )
}

const meta: Meta<typeof OnboardingShell> = {
  title: 'Compounds/Onboarding/OnboardingShell',
  component: OnboardingShell,
  parameters: {
    layout: 'fullscreen',
    // No built-in key is 360 px wide, and an unknown key silently falls back to desktop.
    viewport: {
      options: {
        phone360: {
          name: 'Phone 360',
          styles: { width: '360px', height: '800px' },
          type: 'mobile',
        },
      },
    },
  },
  // `onBack` is set per story: a story's `undefined` can't unset a meta arg.
  args: { step: 2, onPrimary: fn(), onSkip: fn(), children: <StepBody /> },
  decorators: [
    (Story) => (
      <>
        <View style={FRAME}>
          <Story />
        </View>
        <TierMark />
      </>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof OnboardingShell>

/** Desktop: a 560 px card centred on the backdrop, with a radius; Step 1 has no Back. */
export const DesktopStepOne: Story = {
  args: { step: 1 },
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    expect(screen.getByRole('heading', { name: COPY.title })).toBeInTheDocument()
    expect(screen.getByText(t('onboarding:shell.progress', { step: 1 }))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: COPY.back })).toBeNull()
    // An explicit label: unlabelled, Android keeps reading "busy" once a load ends.
    expect(button(COPY.next)).toHaveAttribute('aria-label', COPY.next)
    await waitFor(() => expect(Math.round(card().getBoundingClientRect().width)).toBe(560), WAIT)
    const box = card().getBoundingClientRect()
    expect(Math.abs(box.left - (pageWidth() - box.right))).toBeLessThanOrEqual(1)
    expect(getComputedStyle(card()).borderTopLeftRadius).not.toBe('0px')

    await userEvent.click(button(COPY.next))

    expect(args.onPrimary).toHaveBeenCalledTimes(1)
  },
}

/** Step 4's primary is Finish; each footer control reaches its own callback. */
export const FinishOnStepFour: Story = {
  args: { step: 4, onBack: fn() },
  play: async ({ args }) => {
    expect(screen.getByText(t('onboarding:shell.progress', { step: 4 }))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: COPY.next })).toBeNull()
    expect(button(COPY.finish)).toHaveAttribute('aria-label', COPY.finish)

    await userEvent.click(button(COPY.finish))
    expect(args.onPrimary).toHaveBeenCalledTimes(1)
    expect(args.onBack).toHaveBeenCalledTimes(0)
    expect(args.onSkip).toHaveBeenCalledTimes(0)

    await userEvent.click(button(COPY.back))
    expect(args.onPrimary).toHaveBeenCalledTimes(1)
    expect(args.onBack).toHaveBeenCalledTimes(1)
    expect(args.onSkip).toHaveBeenCalledTimes(0)

    await userEvent.click(button(COPY.skip))
    expect(args.onPrimary).toHaveBeenCalledTimes(1)
    expect(args.onBack).toHaveBeenCalledTimes(1)
    expect(args.onSkip).toHaveBeenCalledTimes(1)
  },
}

/** A pending primary shows busy and takes no second press. */
export const Pending: Story = {
  args: { step: 4, onBack: fn(), pending: true },
  play: async () => {
    const finish = button(COPY.finish)
    expect(finish).toHaveAttribute('aria-busy', 'true')
    expect(isDisabled(finish)).toBe(true)
  },
}

let startPending: () => void = () => {}

function ShellThatGoesBusy(props: OnboardingShellProps) {
  const [pending, setPending] = useState(false)
  useEffect(() => {
    startPending = () => setPending(true)
  }, [])
  return <OnboardingShell {...props} pending={pending} />
}

/** A focused primary that goes busy hands focus to the card, not to <body>. */
export const FocusStaysWhenPrimaryGoesBusy: Story = {
  args: { step: 3, onBack: fn() },
  render: (args) => <ShellThatGoesBusy {...args} />,
  play: async () => {
    const next = button(COPY.next)
    next.focus()
    expect(next).toHaveFocus()
    startPending()
    await waitFor(() => expect(isDisabled(button(COPY.next))).toBe(true), WAIT)
    await waitFor(() => expect(card()).toHaveFocus(), WAIT)
  },
}

let setStep: (step: OnboardingShellProps['step']) => void = () => {}

function ShellThatAdvances(props: OnboardingShellProps) {
  const [step, setStepState] = useState(props.step)
  useEffect(() => {
    setStep = setStepState
  }, [])
  return <OnboardingShell {...props} step={step} />
}

const progress = (step: number) => screen.getByText(t('onboarding:shell.progress', { step }))

/** The progress line is a polite live region that stays mounted, so a step change is announced. */
export const ProgressAnnouncesStepChanges: Story = {
  args: { step: 2, onBack: fn() },
  render: (args) => <ShellThatAdvances {...args} />,
  play: async () => {
    const region = progress(2).closest('[aria-live]')
    expect(region).not.toBeNull()
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toHaveAttribute('role', 'status')

    setStep(3)

    await waitFor(
      () => expect(region).toHaveTextContent(t('onboarding:shell.progress', { step: 3 })),
      WAIT,
    )
    expect(progress(3).closest('[aria-live]')).toBe(region)
    expect(region).toBeInTheDocument()
  },
}

let failExit: () => void = () => {}

function ShellThatSkips(props: OnboardingShellProps) {
  const [exiting, setExiting] = useState(false)
  useEffect(() => {
    failExit = () => setExiting(false)
  }, [])
  return <OnboardingShell {...props} onSkip={() => setExiting(true)} exitsDisabled={exiting} />
}

/** A keyboard Skip disables itself as the exit runs: focus goes to the card, and stays there. */
export const FocusStaysWhenSkipDisables: Story = {
  args: { step: 3, onBack: fn() },
  render: (args) => <ShellThatSkips {...args} />,
  play: async () => {
    const skip = button(COPY.skip)
    skip.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(isDisabled(skip)).toBe(true), WAIT)
    await waitFor(() => expect(card()).toHaveFocus(), WAIT)

    failExit()

    await waitFor(() => expect(isDisabled(skip)).toBe(false), WAIT)
    // Past the effects of the render that re-enabled the exits.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(card()).toHaveFocus()
  },
}

function ShellThatGoesBack(props: OnboardingShellProps) {
  const [step, setStepState] = useState(props.step)
  return (
    <OnboardingShell {...props} step={step} onBack={step > 1 ? () => setStepState(1) : undefined} />
  )
}

/** Step 1 has no Back, so a keyboard Back from Step 2 unmounts it: focus goes to the card. */
export const FocusStaysWhenBackUnmounts: Story = {
  args: { step: 2 },
  render: (args) => <ShellThatGoesBack {...args} />,
  play: async () => {
    const back = button(COPY.back)
    back.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('button', { name: COPY.back })).toBeNull(), WAIT)
    expect(progress(1)).toBeInTheDocument()
    await waitFor(() => expect(card()).toHaveFocus(), WAIT)
  },
}

/** `exitsDisabled` holds Skip, Back and the primary. */
export const ExitsDisabled: Story = {
  args: { step: 3, onBack: fn(), exitsDisabled: true },
  play: async () => {
    for (const name of [COPY.skip, COPY.back, COPY.next]) {
      expect(isDisabled(button(name))).toBe(true)
    }
  },
}

/** `primaryDisabled` holds the primary alone. */
export const PrimaryDisabled: Story = {
  args: { step: 2, onBack: fn(), primaryDisabled: true },
  play: async () => {
    expect(isDisabled(button(COPY.next))).toBe(true)
    expect(isDisabled(button(COPY.skip))).toBe(false)
    expect(isDisabled(button(COPY.back))).toBe(false)
  },
}

/** An error shows in the live region, above the footer. */
export const WithError: Story = {
  args: { step: 4, onBack: fn(), error: COPY.error },
  play: async () => {
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(COPY.error)
    expect(alert.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      button(COPY.skip).getBoundingClientRect().top,
    )
  },
}

/** Phone at 360 px: the card fills the width with no radius, border or shadow; one footer row. */
export const PhoneFullBleed: Story = {
  globals: PHONE_360,
  args: { step: 2, onBack: fn() },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(
      () => expect(Math.round(card().getBoundingClientRect().width)).toBe(pageWidth()),
      WAIT,
    )
    const style = getComputedStyle(card())
    expect(style.borderTopLeftRadius).toBe('0px')
    expect(style.borderTopWidth).toBe('0px')
    expect(style.boxShadow).toBe('none')

    const boxes = [COPY.skip, COPY.back, COPY.next].map((name) =>
      button(name).getBoundingClientRect(),
    )
    for (const box of boxes) {
      expect(Math.abs(middle(box) - middle(boxes[0]!))).toBeLessThanOrEqual(1)
    }
    expect(boxes[0]!.right).toBeLessThanOrEqual(boxes[1]!.left)
    expect(boxes[1]!.right).toBeLessThanOrEqual(boxes[2]!.left)
  },
}
