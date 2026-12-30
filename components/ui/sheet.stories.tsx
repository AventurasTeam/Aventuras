import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useEffect, useState } from 'react'
import { View, type TextInputKeyPressEvent } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor } from 'storybook/test'
import type { userEvent as VitestUserEvent } from 'vitest/browser'

import { Button } from './button'
import { Heading } from './heading'
import { Input } from './input'
import { Sheet, SheetContent, SheetTrigger } from './sheet'
import {
  findSheetScrim,
  modalScrimColor,
  pressSheetScrim,
  SHEET_NO_CLOSE_MS,
} from './sheet-scrim-probe'
import { Text } from './text'

const meta: Meta<typeof Sheet> = {
  title: 'Primitives/Sheet',
  component: Sheet,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof Sheet>

export const Default: Story = {
  render: () => (
    <View className="items-center justify-center p-8">
      <Sheet ariaLabel="Sheet">
        <SheetTrigger asChild>
          <Button>
            <Text>Open sheet</Text>
          </Button>
        </SheetTrigger>
        <SheetContent>
          <View className="flex-col gap-3">
            <Heading level={3}>Sheet</Heading>
            <Text variant="muted" size="sm">
              Bottom-anchored, medium height. Tap outside or press Escape to dismiss.
              Drag-to-dismiss lands with the post-phase-2 animation pass.
            </Text>
          </View>
        </SheetContent>
      </Sheet>
    </View>
  ),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Open sheet' }))
    expect(await screen.findByRole('dialog', { name: 'Sheet' })).toBeInTheDocument()
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  },
}

export const Anchors: Story = {
  render: () => (
    <View className="flex-col items-center gap-6 p-8">
      <Text variant="muted" size="xs">
        Sheet supports bottom (mobile / phone) and right (desktop peek) anchors. Right-anchored
        sheets render full-height at ~440px wide; size prop is ignored for
        `anchor=&quot;right&quot;`.
      </Text>
      <View className="flex-row gap-4">
        <Sheet ariaLabel="Bottom anchor">
          <SheetTrigger asChild>
            <Button variant="secondary">
              <Text>anchor=&quot;bottom&quot;</Text>
            </Button>
          </SheetTrigger>
          <SheetContent anchor="bottom" size="medium">
            <View className="flex-col gap-2">
              <Heading level={4}>Bottom anchor</Heading>
              <Text variant="muted" size="sm">
                Slides up from the bottom edge. Drag handle visible.
              </Text>
            </View>
          </SheetContent>
        </Sheet>
        <Sheet ariaLabel="Right anchor">
          <SheetTrigger asChild>
            <Button variant="secondary">
              <Text>anchor=&quot;right&quot;</Text>
            </Button>
          </SheetTrigger>
          <SheetContent anchor="right">
            <View className="flex-col gap-2">
              <Heading level={4}>Right anchor</Heading>
              <Text variant="muted" size="sm">
                Slides in from the right edge. ~440px wide, full height. No drag handle (desktop
                usage).
              </Text>
            </View>
          </SheetContent>
        </Sheet>
      </View>
    </View>
  ),
}

// One dialog per sheet, named by the visible heading: gorhom (bottom) forwards no
// aria-labelledby, and Radix (right) wraps the content in a second dialog of its own.
function labelledSheet(anchor: 'bottom' | 'right'): Story {
  return {
    render: () => (
      <Sheet open onOpenChange={() => {}} ariaLabelledBy={`${anchor}-sheet-heading`}>
        <SheetContent anchor={anchor} size="short">
          <Heading level={3} nativeID={`${anchor}-sheet-heading`}>
            Scene
          </Heading>
        </SheetContent>
      </Sheet>
    ),
    play: async () => {
      expect(await screen.findByRole('dialog', { name: 'Scene' })).toBeVisible()
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
    },
  }
}

export const BottomNamedByHeading = labelledSheet('bottom')
export const RightNamedByHeading = labelledSheet('right')

function RerenderingRightSheet() {
  const [renders, setRenders] = useState(1)
  return (
    <Sheet open onOpenChange={() => {}} ariaLabel="Entity details">
      <SheetContent anchor="right">
        <Button onPress={() => setRenders((n) => n + 1)}>
          <Text>{`Rendered ${renders}×`}</Text>
        </Button>
      </SheetContent>
    </Sheet>
  )
}

// The right anchor strips Radix's wrapper once, on mount; a re-render must not bring it back.
export const RightStaysOneDialogAcrossRenders: Story = {
  render: () => <RerenderingRightSheet />,
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Rendered 1×' }))
    expect(await screen.findByRole('button', { name: 'Rendered 2×' })).toBeVisible()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: 'Entity details' })).toBeVisible()
  },
}

export const Sizes: Story = {
  render: () => (
    <View className="flex-col items-center gap-6 p-8">
      <Text variant="muted" size="xs">
        Three rigid size tokens for bottom-anchored sheets — short ~33vh, medium ~60vh, tall ~95vh —
        mapped to typical content shapes per foundations/mobile/layout.md. Use
        `size=&quot;auto&quot;` (separate story) for content-driven height.
      </Text>
      <View className="flex-row gap-4">
        <Sheet ariaLabel="Short sheet">
          <SheetTrigger asChild>
            <Button variant="secondary">
              <Text>short</Text>
            </Button>
          </SheetTrigger>
          <SheetContent anchor="bottom" size="short">
            <View className="flex-col gap-2">
              <Heading level={4}>Short</Heading>
              <Text variant="muted" size="sm">
                ~33vh — best for flat lists of short labels (tab pickers, actions menus).
              </Text>
            </View>
          </SheetContent>
        </Sheet>
        <Sheet ariaLabel="Medium sheet">
          <SheetTrigger asChild>
            <Button variant="secondary">
              <Text>medium</Text>
            </Button>
          </SheetTrigger>
          <SheetContent anchor="bottom" size="medium">
            <View className="flex-col gap-2">
              <Heading level={4}>Medium</Heading>
              <Text variant="muted" size="sm">
                ~60vh — best for grouped or rich-row lists (model picker, calendar picker).
              </Text>
            </View>
          </SheetContent>
        </Sheet>
        <Sheet ariaLabel="Tall sheet">
          <SheetTrigger asChild>
            <Button variant="secondary">
              <Text>tall</Text>
            </Button>
          </SheetTrigger>
          <SheetContent anchor="bottom" size="tall">
            <View className="flex-col gap-2">
              <Heading level={4}>Tall</Heading>
              <Text variant="muted" size="sm">
                ~95vh — best for rich detail (peek drawer, raw JSON viewer, settings detail panes).
              </Text>
            </View>
          </SheetContent>
        </Sheet>
      </View>
    </View>
  ),
}

export const AutoSize: Story = {
  render: () => (
    <View className="items-center justify-center p-8">
      <Sheet ariaLabel="Confirm action">
        <SheetTrigger asChild>
          <Button>
            <Text>Open auto-sized sheet</Text>
          </Button>
        </SheetTrigger>
        <SheetContent anchor="bottom" size="auto">
          <View className="flex-col gap-3">
            <Heading level={4}>Auto-sized panel</Heading>
            <Text variant="muted" size="sm">
              size=&quot;auto&quot; lets short, content-driven sheets wrap their content with no
              dead space — gorhom applies no height cap by default, so keep auto-sized content
              intrinsically short.
            </Text>
            <View className="flex-row justify-end gap-2">
              <Button variant="ghost">
                <Text>Cancel</Text>
              </Button>
              <Button>
                <Text>Confirm</Text>
              </Button>
            </View>
          </View>
        </SheetContent>
      </Sheet>
    </View>
  ),
}

export const WithInputInside: Story = {
  render: () => {
    const [value, setValue] = useState('')
    return (
      <View className="items-center justify-center p-8">
        <Sheet ariaLabel="Add note">
          <SheetTrigger asChild>
            <Button>
              <Text>Open sheet with input</Text>
            </Button>
          </SheetTrigger>
          <SheetContent size="auto">
            <View className="flex-col gap-3">
              <Heading level={3}>Add note</Heading>
              <Text variant="muted" size="sm">
                Input-bearing sheets use size=&quot;auto&quot; so the panel hugs its content and
                rises with the keyboard on native. Fixed-percentage sizes are for scrollable lists
                that adapt to available space. No-op on web.
              </Text>
              <Input value={value} onChangeText={setValue} placeholder="Type here…" />
            </View>
          </SheetContent>
        </Sheet>
      </View>
    )
  },
}

// CI runs plays several times slower than local; every post-interaction wait uses this.
const BACKDROP_WAIT = { timeout: 3000 }

const LANDMARK = 'Canvas below the sheet'

/** `pending` stands in for a save in flight, which blocks swipe-dismiss. */
function BackdropHarness({
  initiallyPending = false,
  onDismissRefused,
}: {
  initiallyPending?: boolean
  onDismissRefused?: () => void
}) {
  const [pending, setPending] = useState(initiallyPending)
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Text>{LANDMARK}</Text>
      <Sheet ariaLabel="Backdrop sheet">
        <SheetTrigger asChild>
          <Button>
            <Text>Open sheet</Text>
          </Button>
        </SheetTrigger>
        <SheetContent
          anchor="bottom"
          size="short"
          dismissable={!pending}
          onDismissRefused={onDismissRefused}
        >
          <Button variant="secondary" onPress={() => setPending(true)}>
            <Text>Start save</Text>
          </Button>
        </SheetContent>
      </Sheet>
    </View>
  )
}

async function openSheet(): Promise<HTMLElement> {
  const trigger = screen.getByRole('button', { name: 'Open sheet' })
  await userEvent.click(trigger)
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'), BACKDROP_WAIT)
  return trigger
}

/** A press on the scrim closes a dismissible bottom Sheet; light themes take the 0.4 scrim. */
export const BackdropPressCloses: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness />,
  play: async () => {
    const trigger = await openSheet()
    const { scrim, coords } = await findSheetScrim(screen.getByText(LANDMARK))
    await waitFor(() => expect(getComputedStyle(scrim).opacity).toBe('0.4'), BACKDROP_WAIT)
    await userEvent.pointer([{ keys: '[MouseLeft]', target: scrim, coords }])
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), BACKDROP_WAIT)
  },
}

/** A pending action blocks tap-outside too: the scrim stays up and a press on it does nothing. */
export const BackdropPressBlocked: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness initiallyPending />,
  play: async () => {
    const trigger = await openSheet()
    await pressSheetScrim(screen.getByText(LANDMARK))
    await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

const refused = fn()

/** A held sheet reports the refused press, for its owner to raise a guard; it stays open. */
export const BackdropPressReportsRefusal: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness initiallyPending onDismissRefused={refused} />,
  play: async () => {
    refused.mockClear()
    const trigger = await openSheet()
    await pressSheetScrim(screen.getByText(LANDMARK))
    await waitFor(() => expect(refused).toHaveBeenCalledTimes(1), BACKDROP_WAIT)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

/** Escape closes a bottom Sheet on web too, where a narrow Electron window shows one. */
export const EscapeCloses: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness />,
  play: async () => {
    const trigger = await openSheet()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), BACKDROP_WAIT)
  },
}

const escapeRefused = fn()

/** A held sheet refuses Escape as it does the scrim, and reports it. */
export const EscapeBlocked: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness initiallyPending onDismissRefused={escapeRefused} />,
  play: async () => {
    escapeRefused.mockClear()
    const trigger = await openSheet()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(escapeRefused).toHaveBeenCalledTimes(1), BACKDROP_WAIT)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

/** An Escape a layer inside the sheet already handled closes that layer alone. */
export const EscapeHandledInsideStaysOpen: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness />,
  play: async () => {
    const trigger = await openSheet()
    const inner = await screen.findByRole('button', { name: 'Start save' }, BACKDROP_WAIT)
    inner.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
    inner.focus()
    await userEvent.keyboard('{Escape}')
    await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

function FieldSheetHarness({
  onKeyPress,
  ...held
}: {
  onKeyPress?: (event: TextInputKeyPressEvent) => void
  dismissable?: boolean
  onDismissRefused?: () => void
}) {
  const [text, setText] = useState('')
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Sheet ariaLabel="Field sheet">
        <SheetTrigger asChild>
          <Button>
            <Text>Open sheet</Text>
          </Button>
        </SheetTrigger>
        <SheetContent anchor="bottom" size="short" {...held}>
          <Input aria-label="Note" value={text} onChangeText={setText} onKeyPress={onKeyPress} />
        </SheetContent>
      </Sheet>
    </View>
  )
}

async function openFieldSheet(): Promise<{ trigger: HTMLElement; field: HTMLElement }> {
  const trigger = await openSheet()
  const field = await screen.findByRole('textbox', { name: 'Note' }, BACKDROP_WAIT)
  await userEvent.type(field, 'x')
  expect(field).toHaveFocus()
  return { trigger, field }
}

/** RN-Web's text field stops the keydown it hears, and Escape closes the Sheet from there too. */
export const EscapeFromAFieldCloses: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <FieldSheetHarness />,
  play: async () => {
    const { trigger } = await openFieldSheet()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), BACKDROP_WAIT)
  },
}

/** An edit held open raises its owner's guard from inside the field being edited. */
export const EscapeFromAFieldReportsRefusal: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <FieldSheetHarness dismissable={false} onDismissRefused={escapeRefused} />,
  play: async () => {
    escapeRefused.mockClear()
    const { trigger } = await openFieldSheet()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(escapeRefused).toHaveBeenCalledTimes(1), BACKDROP_WAIT)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

/** A field with an Escape of its own, a rename or a search, keeps it. */
export const EscapeAFieldHandlesStaysOpen: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <FieldSheetHarness
      onKeyPress={(event) => {
        if (event.nativeEvent.key === 'Escape') event.preventDefault()
      }}
    />
  ),
  play: async () => {
    const { trigger } = await openFieldSheet()
    await userEvent.keyboard('{Escape}')
    await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

/** An Escape that ends an IME composition belongs to the text, not to the Sheet. */
export const EscapeEndingACompositionStaysOpen: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <FieldSheetHarness />,
  play: async () => {
    const { trigger, field } = await openFieldSheet()
    fireEvent.keyDown(field, { key: 'Escape', isComposing: true })
    fireEvent.keyDown(field, { key: 'Escape', keyCode: 229 })
    await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

function StackedSheetsHarness() {
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Sheet ariaLabel="Outer sheet">
        <SheetTrigger asChild>
          <Button>
            <Text>Open outer</Text>
          </Button>
        </SheetTrigger>
        <SheetContent anchor="bottom" size="medium">
          <Sheet ariaLabel="Inner sheet">
            <SheetTrigger asChild>
              <Button variant="secondary">
                <Text>Open inner</Text>
              </Button>
            </SheetTrigger>
            <SheetContent anchor="bottom" size="short">
              <Text>Inner body</Text>
            </SheetContent>
          </Sheet>
        </SheetContent>
      </Sheet>
    </View>
  )
}

/** Escape closes the newest sheet only, as Android's back does. */
export const EscapeClosesTopSheetFirst: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <StackedSheetsHarness />,
  play: async () => {
    const outer = screen.getByRole('button', { name: 'Open outer' })
    await userEvent.click(outer)
    await waitFor(() => expect(outer).toHaveAttribute('aria-expanded', 'true'), BACKDROP_WAIT)
    const inner = await screen.findByRole('button', { name: 'Open inner' }, BACKDROP_WAIT)
    await userEvent.click(inner)
    await waitFor(() => expect(inner).toHaveAttribute('aria-expanded', 'true'), BACKDROP_WAIT)

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(inner).toHaveAttribute('aria-expanded', 'false'), BACKDROP_WAIT)
    expect(outer).toHaveAttribute('aria-expanded', 'true')

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(outer).toHaveAttribute('aria-expanded', 'false'), BACKDROP_WAIT)
  },
}

/** The flag can flip while the sheet is open; the scrim follows it. */
export const BackdropBlockedMidOpen: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness />,
  play: async () => {
    const trigger = await openSheet()
    await userEvent.click(await screen.findByRole('button', { name: 'Start save' }, BACKDROP_WAIT))
    await pressSheetScrim(screen.getByText(LANDMARK))
    await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  },
}

/** Dark themes take the heavier scrim (spacing.md → Depth metaphor). */
export const BackdropDarkScrim: Story = {
  globals: { theme: 'default-dark' },
  parameters: { layout: 'fullscreen' },
  render: () => <BackdropHarness />,
  play: async () => {
    await openSheet()
    const { scrim } = await findSheetScrim(screen.getByText(LANDMARK))
    await waitFor(() => expect(getComputedStyle(scrim).opacity).toBe('0.6'), BACKDROP_WAIT)
  },
}

// No ThemeMatrix story for Sheet: the sheet content portals to document
// body, which escapes the per-row `dataSet={{theme}}` scope used by
// other primitives' ThemeMatrix stories. Use the Storybook toolbar's
// global theme switcher to verify the open sheet's theming
// (one theme at a time), or visit the native dev page at /dev/sheet
// where the ThemePicker drives data-theme globally and portals
// inherit correctly.

/** The right anchor is a Radix modal with its own scrim, held to the same per-mode values. */
export const RightDarkScrim: Story = {
  globals: { theme: 'default-dark' },
  render: () => (
    <Sheet open onOpenChange={() => {}} ariaLabel="Entity details">
      <SheetContent anchor="right">
        <Text>Entity details</Text>
      </SheetContent>
    </Sheet>
  ),
  play: async () => {
    await screen.findByRole('dialog', { name: 'Entity details' })
    expect(modalScrimColor()).toBe('rgba(0, 0, 0, 0.6)')
  },
}

function QuickCloseHarness({ closeAfterMs }: { closeAfterMs: number }) {
  const [open, setOpen] = useState(false)
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Button
        onPress={() => {
          setOpen(true)
          setTimeout(() => setOpen(false), closeAfterMs)
        }}
      >
        <Text>Open briefly</Text>
      </Button>
      <Button onPress={() => setOpen(true)}>
        <Text>Open</Text>
      </Button>
      <Sheet open={open} onOpenChange={setOpen} ariaLabel="Quick sheet">
        <SheetContent anchor="bottom" size="short">
          <Text>Quick sheet body</Text>
        </SheetContent>
      </Sheet>
    </View>
  )
}

// gorhom drops a dismiss that lands before its opening animation starts, and one sent before it
// mounts also blocks the next open: the close is held until the sheet settles.
function quickClose(closeAfterMs: number): Story {
  return {
    parameters: { layout: 'fullscreen' },
    render: () => <QuickCloseHarness closeAfterMs={closeAfterMs} />,
    play: async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Open briefly' }))
      // Held, the close lands once the sheet settles: it opens, then goes.
      expect(await screen.findByText('Quick sheet body', {}, BACKDROP_WAIT)).toBeInTheDocument()
      await waitFor(
        () => expect(screen.queryByText('Quick sheet body')).not.toBeInTheDocument(),
        BACKDROP_WAIT,
      )

      await userEvent.click(screen.getByRole('button', { name: 'Open' }))
      expect(await screen.findByText('Quick sheet body', {}, BACKDROP_WAIT)).toBeVisible()
    },
  }
}

// Lands before gorhom mounts the modal; without the hold, the next open showed nothing too.
export const CloseBeforeMounting = quickClose(5)

const dismissedSpy = fn()

// The spring moves every frame until it rests, so five unchanged frames on screen mean settled.
async function waitForSheetAtRest(el: HTMLElement) {
  let last = Number.NaN
  let steady = 0
  for (let frame = 0; frame < 300 && steady < 5; frame++) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const rect = el.getBoundingClientRect()
    steady = rect.top === last && rect.bottom <= window.innerHeight ? steady + 1 : 0
    last = rect.top
  }
  expect(steady).toBeGreaterThanOrEqual(5)
}
const EXIT_HEAD_START_MS = 80

function DismissedHarness() {
  const [open, setOpen] = useState(false)
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Button onPress={() => setOpen(true)}>
        <Text>Open</Text>
      </Button>
      <Button onPress={() => setOpen(false)}>
        <Text>Close from code</Text>
      </Button>
      <Sheet open={open} onOpenChange={setOpen} ariaLabel="Dismissed sheet">
        <SheetContent anchor="bottom" size="short" onDismissed={dismissedSpy}>
          <Text>Dismissed sheet body</Text>
        </SheetContent>
      </Sheet>
    </View>
  )
}

/** A programmatic close skips `onOpenChange`: `onDismissed` alone reports the exit ended. */
export const OnDismissedAfterProgrammaticClose: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <DismissedHarness />,
  play: async () => {
    dismissedSpy.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    const body = await screen.findByText('Dismissed sheet body', {}, BACKDROP_WAIT)
    expect(body).toBeVisible()
    expect(dismissedSpy).not.toHaveBeenCalled()
    // A close sent before the sheet settles is held until it does, which would hide an early report.
    await waitForSheetAtRest(body)

    await userEvent.click(screen.getByRole('button', { name: 'Close from code' }))
    // The exit animation outlasts this wait (reduced motion would jump the springs to rest): the
    // report follows it, not the request.
    await new Promise((resolve) => setTimeout(resolve, EXIT_HEAD_START_MS))
    expect(dismissedSpy).not.toHaveBeenCalled()
    await waitFor(() => expect(dismissedSpy).toHaveBeenCalledTimes(1), BACKDROP_WAIT)
    // Once per dismissal: a second report would run a deferred action twice.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(dismissedSpy).toHaveBeenCalledTimes(1)
  },
}

const reopenChangeSpy = fn()
const reopenDismissedSpy = fn()

function ReopenHarness() {
  const [open, setOpen] = useState(false)
  const change = (next: boolean) => {
    reopenChangeSpy(next)
    setOpen(next)
  }
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Button onPress={() => setOpen(true)}>
        <Text>Open</Text>
      </Button>
      <Button
        onPress={() => {
          setOpen(false)
          setTimeout(() => setOpen(true), EXIT_HEAD_START_MS)
        }}
      >
        <Text>Close and reopen</Text>
      </Button>
      <Text>{open ? 'Host open' : 'Host closed'}</Text>
      <Sheet open={open} onOpenChange={change} ariaLabel="Reopened sheet">
        <SheetContent anchor="bottom" size="short" onDismissed={reopenDismissedSpy}>
          <Text>Reopened sheet body</Text>
        </SheetContent>
      </Sheet>
    </View>
  )
}

/** gorhom drops a `present()` sent while it is still dismissing: the reopen waits for the exit. */
export const ReopenDuringExit: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <ReopenHarness />,
  play: async () => {
    reopenChangeSpy.mockClear()
    reopenDismissedSpy.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await waitForSheetAtRest(await screen.findByText('Reopened sheet body', {}, BACKDROP_WAIT))

    await userEvent.click(screen.getByRole('button', { name: 'Close and reopen' }))
    await waitFor(() => expect(reopenDismissedSpy).toHaveBeenCalledTimes(1), BACKDROP_WAIT)
    const body = await screen.findByText('Reopened sheet body', {}, BACKDROP_WAIT)
    await waitForSheetAtRest(body)
    expect(body).toBeVisible()
    expect(screen.getByText('Host open')).toBeInTheDocument()
    expect(reopenChangeSpy).not.toHaveBeenCalled()

    // The sheet on screen is the one Escape closes: no invisible sheet swallows the press.
    await userEvent.keyboard('{Escape}')
    await waitFor(
      () => expect(screen.queryByText('Reopened sheet body')).not.toBeInTheDocument(),
      BACKDROP_WAIT,
    )
    expect(screen.getByText('Host closed')).toBeInTheDocument()
  },
}

const draggedChangeSpy = fn()
const draggedPressSpy = fn()

function CodeClosedHarness() {
  const [open, setOpen] = useState(false)
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Button onPress={() => setOpen(true)}>
        <Text>Open</Text>
      </Button>
      <Button onPress={() => setOpen(false)}>
        <Text>Close from code</Text>
      </Button>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          draggedChangeSpy(next)
          setOpen(next)
        }}
        ariaLabel="Dragged sheet"
      >
        <SheetContent anchor="bottom" size="medium">
          <Text className="self-start">Dragged sheet body</Text>
          <Button onPress={draggedPressSpy}>
            <Text>In the sheet</Text>
          </Button>
        </SheetContent>
      </Sheet>
    </View>
  )
}

async function openDraggedSheet(): Promise<HTMLElement> {
  draggedChangeSpy.mockClear()
  draggedPressSpy.mockClear()
  await userEvent.click(screen.getByRole('button', { name: 'Open' }))
  await waitForSheetAtRest(await screen.findByText('Dragged sheet body', {}, BACKDROP_WAIT))
  return screen.getByRole('dialog', { name: 'Dragged sheet' })
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
const HANDLE_ABOVE_CONTENT_PX = 12

/** The mouse, pressed on the Sheet's handle. Pointer 1 is the mouse's: others can't be captured. */
function grabHandle(sheet: HTMLElement) {
  const { left, top, width } = sheet.getBoundingClientRect()
  const x = left + width / 2
  let y = top - HANDLE_ABOVE_CONTENT_PX
  const target = document.elementFromPoint(x, y)!
  const fire = (type: string, buttons: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        buttons,
        clientX: x,
        clientY: y,
      }),
    )
  fire('pointerdown', 1)
  return {
    move: async (by: number) => {
      for (let step = 0; step < 8; step++) {
        y += by / 8
        fire('pointermove', 1)
        await nextFrame()
      }
    },
    release: () => fire('pointerup', 0),
  }
}

const draggedSheetGone = () =>
  waitFor(
    () => expect(screen.queryByText('Dragged sheet body')).not.toBeInTheDocument(),
    BACKDROP_WAIT,
  )

/** A drag that stopped a close the host asked for would leave the Sheet up, its content dead. */
export const CaughtByTheHandleStillLeaves: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <CodeClosedHarness />,
  play: async () => {
    const sheet = await openDraggedSheet()
    await userEvent.click(screen.getByRole('button', { name: 'Close from code' }))
    await new Promise((resolve) => setTimeout(resolve, EXIT_HEAD_START_MS))
    const mouse = grabHandle(sheet)
    await mouse.move(-160)
    mouse.release()
    await draggedSheetGone()
    expect(draggedChangeSpy).not.toHaveBeenCalled()
  },
}

/** Held before the host closes it: the release starts nothing, so the exit must run by itself. */
export const HeldWhileItsHostClosesStillLeaves: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <CodeClosedHarness />,
  play: async () => {
    const sheet = await openDraggedSheet()
    const mouse = grabHandle(sheet)
    await mouse.move(60)
    await userEvent.click(screen.getByRole('button', { name: 'Close from code' }))
    await new Promise((resolve) => setTimeout(resolve, EXIT_HEAD_START_MS))
    await mouse.move(-40)
    mouse.release()
    await draggedSheetGone()
  },
}

/** An open Sheet follows its handle: let go near its rest it springs back, far down it closes. */
export const DragSpringsBackOrCloses: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <CodeClosedHarness />,
  play: async () => {
    const sheet = await openDraggedSheet()
    const resting = sheet.getBoundingClientRect().top
    const nudge = grabHandle(sheet)
    await nudge.move(60)
    expect(sheet.getBoundingClientRect().top).toBeGreaterThan(resting + 20)
    await new Promise((resolve) => setTimeout(resolve, 200))
    nudge.release()
    await waitFor(
      () => expect(Math.abs(sheet.getBoundingClientRect().top - resting)).toBeLessThan(1),
      BACKDROP_WAIT,
    )

    const pull = grabHandle(sheet)
    await pull.move(sheet.getBoundingClientRect().height * 0.8)
    pull.release()
    await draggedSheetGone()
    expect(draggedChangeSpy.mock.calls).toEqual([[false]])
  },
}

/**
 * overlays.md → Gesture path: on web only the handle drags. Only a real mouse selects text and makes
 * a click; outside Vitest there is no driver for one.
 */
function mouseInTheContent(
  act: (mouse: typeof VitestUserEvent, sheet: HTMLElement) => Promise<void>,
): Story {
  return {
    parameters: { layout: 'fullscreen' },
    render: () => <CodeClosedHarness />,
    play: async () => {
      const browser = await import('vitest/browser').catch(() => null)
      if (browser == null) return
      const sheet = await openDraggedSheet()
      const resting = sheet.getBoundingClientRect().top
      await act(browser.userEvent, sheet)
      // Longer than the Sheet takes to spring back or to report a close.
      await new Promise((resolve) => setTimeout(resolve, SHEET_NO_CLOSE_MS))
      expect(draggedChangeSpy).not.toHaveBeenCalled()
      expect(sheet.getBoundingClientRect().top).toBe(resting)
    },
  }
}

export const TheMouseSelectsTextInTheContent = mouseInTheContent(async (mouse) => {
  const text = screen.getByText('Dragged sheet body')
  const { width, height } = text.getBoundingClientRect()
  await mouse.dragAndDrop(text, text, {
    sourcePosition: { x: 1, y: height / 2 },
    targetPosition: { x: width - 1, y: height / 2 },
    steps: 8,
  })
  expect(window.getSelection()?.toString()).toBe('Dragged sheet body')
})

export const APressDraggedOffAButtonPressesNothing = mouseInTheContent(async (mouse, sheet) => {
  const button = screen.getByRole('button', { name: 'In the sheet' })
  const { width, height } = sheet.getBoundingClientRect()
  await mouse.dragAndDrop(button, sheet, {
    targetPosition: { x: width / 2, y: height - 8 },
    steps: 8,
  })
  expect(draggedPressSpy).not.toHaveBeenCalled()
  await mouse.click(button)
  expect(draggedPressSpy).toHaveBeenCalledTimes(1)
})

function SwapHarness() {
  const [aOpen, setAOpen] = useState(false)
  const [bOpen, setBOpen] = useState(false)
  return (
    <View className="min-h-screen items-start gap-4 p-4">
      <Button onPress={() => setAOpen(true)}>
        <Text>Open A</Text>
      </Button>
      <Text>{aOpen ? 'A open' : 'A closed'}</Text>
      <Text>{bOpen ? 'B open' : 'B closed'}</Text>
      <Sheet open={aOpen} onOpenChange={setAOpen} ariaLabel="Sheet A">
        <SheetContent anchor="bottom" size="short">
          <Text>Sheet A body</Text>
          <Button
            onPress={() => {
              setAOpen(false)
              setBOpen(true)
            }}
          >
            <Text>Swap to B</Text>
          </Button>
        </SheetContent>
      </Sheet>
      <Sheet open={bOpen} onOpenChange={setBOpen} ariaLabel="Sheet B">
        <SheetContent anchor="bottom" size="short">
          <Text>Sheet B body</Text>
          <Button onPress={() => setBOpen(false)}>
            <Text>Close B</Text>
          </Button>
        </SheetContent>
      </Sheet>
    </View>
  )
}

/**
 * A closes and B opens in one handler, A first in the tree. Web: B presents while A dismisses,
 * and A stays closed once B goes.
 */
export const PresentDuringAnotherDismiss: Story = {
  globals: { viewport: { value: 'mobile1' } },
  parameters: { layout: 'fullscreen' },
  render: () => <SwapHarness />,
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Open A' }))
    await waitForSheetAtRest(await screen.findByText('Sheet A body', {}, BACKDROP_WAIT))

    await userEvent.click(screen.getByRole('button', { name: 'Swap to B' }))
    const bBody = await screen.findByText('Sheet B body', {}, BACKDROP_WAIT)
    await waitForSheetAtRest(bBody)
    expect(bBody).toBeVisible()
    await waitFor(
      () => expect(screen.queryByText('Sheet A body')).not.toBeInTheDocument(),
      BACKDROP_WAIT,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Close B' }))
    await waitFor(
      () => expect(screen.queryByText('Sheet B body')).not.toBeInTheDocument(),
      BACKDROP_WAIT,
    )
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByText('Sheet A body')).not.toBeInTheDocument()
    expect(screen.getByText('A closed')).toBeInTheDocument()
    expect(screen.getByText('B closed')).toBeInTheDocument()
  },
}

const racedChangeSpy = fn()
let reopenRacedSheet = () => {}

function RacedCloseHarness() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    reopenRacedSheet = () => setOpen(true)
  }, [])
  return (
    <View className="items-start gap-4 p-4" style={{ minHeight: 640 }}>
      <Button onPress={() => setOpen(true)}>
        <Text>Open</Text>
      </Button>
      <Text>{open ? 'Host open' : 'Host closed'}</Text>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          racedChangeSpy(next)
          setOpen(next)
        }}
        ariaLabel="Raced sheet"
      >
        <SheetContent anchor="bottom" size="medium">
          <Text>Raced sheet body</Text>
        </SheetContent>
      </Sheet>
    </View>
  )
}

const STILL_RISING_MS = 150
const SECOND_CLOSE_MS = 60
// Above a medium sheet at any height, so a press there lands on the scrim.
const ABOVE_SHEET_PX = 60

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function openAndStillRising() {
  racedChangeSpy.mockClear()
  await userEvent.click(screen.getByRole('button', { name: 'Open' }))
  await pause(STILL_RISING_MS)
}

// No wait for the scrim to fade in, unlike `pressSheetScrim`: the sheet must still be rising.
async function pressScrimNow() {
  const coords = { clientX: window.innerWidth / 2, clientY: ABOVE_SHEET_PX }
  const target = document.elementFromPoint(coords.clientX, coords.clientY) as HTMLElement
  await userEvent.pointer([{ keys: '[MouseLeft]', target, coords }])
}

/** The person closes a rising Sheet twice over, by the scrim and by Escape: one report. */
export const ClosedTwiceWhileRising: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <RacedCloseHarness />,
  play: async () => {
    await openAndStillRising()
    await pressScrimNow()
    await pause(SECOND_CLOSE_MS)
    await userEvent.keyboard('{Escape}')
    await pause(SHEET_NO_CLOSE_MS)
    expect(screen.queryByText('Raced sheet body')).not.toBeInTheDocument()
    expect(screen.getByText('Host closed')).toBeInTheDocument()
    expect(racedChangeSpy.mock.calls).toEqual([[false]])
  },
}

/** A host that reopens during that exit must not be left saying open with no Sheet on screen. */
export const ReopenedWhileRisingAndClosing: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <RacedCloseHarness />,
  play: async () => {
    await openAndStillRising()
    await userEvent.keyboard('{Escape}')
    await pause(SECOND_CLOSE_MS)
    await pressScrimNow()
    await pause(STILL_RISING_MS)
    reopenRacedSheet()
    await pause(SHEET_NO_CLOSE_MS)
    const shown = screen.queryByText('Raced sheet body') != null
    expect(screen.getByText(shown ? 'Host open' : 'Host closed')).toBeInTheDocument()
  },
}
