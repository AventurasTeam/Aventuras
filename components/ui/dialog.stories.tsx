import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { expect, fireEvent, screen, userEvent, waitFor } from 'storybook/test'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { registerImeEscapeGuard } from '@/components/ui/ime-escape-guard'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { modalScrimColor } from '@/components/ui/sheet-scrim-probe'
import { Text } from '@/components/ui/text'
import { themes } from '@/lib/themes'
import { cn } from '@/lib/utils'

const meta: Meta<typeof Dialog> = {
  title: 'Primitives/Dialog',
  component: Dialog,
  parameters: { layout: 'centered' },
}

export default meta
type Story = StoryObj<typeof Dialog>

export const Default: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <Text>Open dialog</Text>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm action</DialogTitle>
          <DialogDescription>Pick one of the options below.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary">
            <Text>Cancel</Text>
          </Button>
          <Button variant="primary">
            <Text>Confirm</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
}

export const WithFooterOnly: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <Text>Open</Text>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Notice</DialogTitle>
        </DialogHeader>
        <Text variant="muted">
          Single-button footer; the corner × is the only other dismissal affordance.
        </Text>
        <DialogFooter>
          <Button variant="primary">
            <Text>Close</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
}

export const ThemeMatrix: Story = {
  render: () => (
    <View className="gap-4">
      {themes.map((t) => (
        <View
          key={t.id}
          // @ts-expect-error — dataSet is RN-Web only.
          dataSet={{ theme: t.id }}
          className="rounded-md bg-bg-base p-4"
          style={{ width: 320 }}
        >
          <Text variant="muted" size="sm" className="mb-2">
            {t.name}
          </Text>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">
                <Text>Open</Text>
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Confirm action</DialogTitle>
                <DialogDescription>Pick one of the options below.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="secondary">
                  <Text>Cancel</Text>
                </Button>
                <Button variant="primary">
                  <Text>Confirm</Text>
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </View>
      ))}
    </View>
  ),
}

// A centred dialog sits in a `position: fixed` overlay that never scrolls, so an
// uncapped panel grows out of the viewport in both directions and its actions
// become unreachable — no scrollbar anywhere to bring them back.
export const TallContent: Story = {
  render: () => (
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Long dialog</DialogTitle>
          <DialogDescription>More rows than fit on screen.</DialogDescription>
        </DialogHeader>
        {Array.from({ length: 60 }, (_, i) => (
          <Text key={i}>{`Row ${i + 1}`}</Text>
        ))}
        <DialogFooter>
          <Button variant="primary">
            <Text>Confirm</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: async () => {
    const panel = (await screen.findByText('Long dialog')).closest('[role="dialog"]') as HTMLElement
    const rect = panel.getBoundingClientRect()

    expect(rect.height).toBeLessThanOrEqual(window.innerHeight * 0.9 + 1)
    expect(rect.top).toBeGreaterThanOrEqual(0)
    expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 1)

    const confirm = screen.getByRole('button', { name: 'Confirm' })
    let scroller: HTMLElement | null = null
    for (let el = confirm.parentElement; el != null && el !== panel; el = el.parentElement) {
      const overflowY = getComputedStyle(el).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll') {
        scroller = el
        break
      }
    }
    expect(scroller).not.toBeNull()
    expect(scroller!.scrollHeight).toBeGreaterThan(scroller!.clientHeight)

    // Reachability is the point, not the overflow value: scroll to the end and
    // require the actions to be both on screen and the topmost paint there.
    scroller!.scrollTop = scroller!.scrollHeight
    const box = confirm.getBoundingClientRect()
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 1)
    const topMost = document.elementFromPoint(
      Math.floor(box.left + box.width / 2),
      Math.floor(box.top + box.height / 2),
    )
    expect(confirm.contains(topMost) || confirm === topMost).toBe(true)

    // The × lives outside the scroll region, so scrolling to the end must not
    // carry it off the top of the panel.
    const close = screen.getByRole('button', { name: 'Close' })
    expect(close.getBoundingClientRect().top - rect.top).toBeLessThan(64)
  },
}

// The shape the scene editor ships: the form owns a bounded scroll region and pins its
// own actions below it, so the primitive must add no scroller of its own — two nested
// scrollables fight for the gesture on Android — while the height cap still applies.
export const TallContentFormOwnedScroll: Story = {
  render: () => (
    <Dialog open>
      <DialogContent scrollable={false}>
        <DialogHeader>
          <DialogTitle>Form-owned scroll</DialogTitle>
        </DialogHeader>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 240 }}>
          {Array.from({ length: 60 }, (_, i) => (
            <Text key={i}>{`Row ${i + 1}`}</Text>
          ))}
        </ScrollView>
        <DialogFooter>
          <Button variant="primary">
            <Text>Confirm</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: async () => {
    const panel = (await screen.findByText('Form-owned scroll')).closest(
      '[role="dialog"]',
    ) as HTMLElement
    const rect = panel.getBoundingClientRect()
    expect(rect.height).toBeLessThanOrEqual(window.innerHeight * 0.9 + 1)

    const confirm = screen.getByRole('button', { name: 'Confirm' })
    // Exactly one scroll region between the actions and the panel — the form's. A
    // second would mean the primitive re-added the one this prop opts out of.
    const scrollers: HTMLElement[] = []
    for (let el = confirm.parentElement; el != null && el !== panel; el = el.parentElement) {
      const overflowY = getComputedStyle(el).overflowY
      if (overflowY === 'auto' || overflowY === 'scroll') scrollers.push(el)
    }
    expect(scrollers).toHaveLength(0)

    // The actions sit outside the form's scroller, so they stay put and on top.
    const box = confirm.getBoundingClientRect()
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 1)
    const topMost = document.elementFromPoint(
      Math.floor(box.left + box.width / 2),
      Math.floor(box.top + box.height / 2),
    )
    expect(confirm.contains(topMost) || confirm === topMost).toBe(true)
  },
}

function SavingDialog() {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open>
      <DialogContent busy={busy} hideCloseButton>
        <DialogHeader>
          <DialogTitle>Saving</DialogTitle>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" disabled={busy}>
            <Text>Cancel</Text>
          </Button>
          <Button variant="primary" loading={busy} onPress={() => setBusy(true)}>
            <Text>Save</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Every action disables at once, the focused one too: the dialog takes focus so Tab stays in. */
export const FocusStaysWhenBusy: Story = {
  render: () => <SavingDialog />,
  play: async () => {
    const dialog = (await screen.findByText('Saving')).closest('[role="dialog"]') as HTMLElement
    const save = screen.getByRole('button', { name: 'Save' })
    save.focus()
    await expect(save).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(save).toBeDisabled())
    await waitFor(() => expect(save).not.toHaveFocus())
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    await userEvent.tab()
    expect(dialog.contains(document.activeElement)).toBe(true)
  },
}

function OpenedFromState({
  named = false,
  hideNamed = false,
  autoFocusField = false,
}: {
  named?: boolean
  hideNamed?: boolean
  autoFocusField?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(false)
  const target = useRef<View>(null)
  return (
    <View className="flex-row gap-2">
      <Button
        variant="secondary"
        onPress={() => {
          setOpen(true)
          setOpened(true)
        }}
      >
        <Text>Open from state</Text>
      </Button>
      <Pressable
        ref={target}
        role="button"
        className={cn(
          'rounded-md border border-border px-3 py-2',
          hideNamed && opened && 'invisible',
        )}
      >
        <Text>Named target</Text>
      </Pressable>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent returnFocusTo={named ? target : undefined}>
          <DialogTitle>Opened from state</DialogTitle>
          {autoFocusField ? <Input aria-label="Name" autoFocus /> : null}
        </DialogContent>
      </Dialog>
    </View>
  )
}

const openedDialog = () => screen.findByRole('dialog', { name: /Opened from/ })

async function closeWithEscape() {
  await openedDialog()
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

/** overlays.md → Close focus: no trigger, so focus goes back to what held it as the dialog opened. */
export const ReturnsFocusToItsOpener: Story = {
  render: () => <OpenedFromState />,
  play: async () => {
    const opener = screen.getByRole('button', { name: 'Open from state' })
    await userEvent.click(opener)
    await closeWithEscape()
    await waitFor(() => expect(opener).toHaveFocus())
  },
}

/** A field of its own that focuses itself on open doesn't displace the opener. */
export const ReturnsFocusToItsOpenerPastAnAutoFocusedField: Story = {
  render: () => <OpenedFromState autoFocusField />,
  play: async () => {
    const opener = screen.getByRole('button', { name: 'Open from state' })
    await userEvent.click(opener)
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus())
    await closeWithEscape()
    await waitFor(() => expect(opener).toHaveFocus())
  },
}

export const ReturnsFocusToItsNamedTarget: Story = {
  render: () => <OpenedFromState named />,
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Open from state' }))
    await closeWithEscape()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Named target' })).toHaveFocus())
  },
}

/** A named target that can't take focus (hidden while the dialog was open) yields to the opener. */
export const ReturnsFocusPastAHiddenTarget: Story = {
  render: () => <OpenedFromState named hideNamed />,
  play: async () => {
    const opener = screen.getByRole('button', { name: 'Open from state' })
    await userEvent.click(opener)
    await closeWithEscape()
    await waitFor(() => expect(opener).toHaveFocus())
  },
}

function OpenedFromAMenu({ autoFocusField = false }: { autoFocusField?: boolean }) {
  const [open, setOpen] = useState(false)
  const menu = useRef<ComponentRef<typeof PopoverTrigger>>(null)
  return (
    <>
      <Popover ariaLabel="Menu">
        <PopoverTrigger ref={menu} asChild>
          <Button variant="secondary">
            <Text>Menu</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          <Button
            variant="secondary"
            onPress={() => {
              menu.current?.close()
              setOpen(true)
            }}
          >
            <Text>Open dialog</Text>
          </Button>
        </PopoverContent>
      </Popover>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Opened from a menu</DialogTitle>
          {autoFocusField ? <Input aria-label="Name" autoFocus /> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The menu row that opened it unmounts with the menu, so focus goes to the menu's trigger. */
export const ReturnsFocusToTheMenuItOpenedFrom: Story = {
  render: () => <OpenedFromAMenu />,
  play: async () => {
    const menu = screen.getByRole('button', { name: 'Menu' })
    await userEvent.click(menu)
    await userEvent.click(await screen.findByRole('button', { name: 'Open dialog' }))
    await closeWithEscape()
    await waitFor(() => expect(menu).toHaveFocus())
  },
}

export const ReturnsFocusToTheMenuPastAnAutoFocusedField: Story = {
  render: () => <OpenedFromAMenu autoFocusField />,
  play: async () => {
    const menu = screen.getByRole('button', { name: 'Menu' })
    await userEvent.click(menu)
    await userEvent.click(await screen.findByRole('button', { name: 'Open dialog' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus())
    await closeWithEscape()
    await waitFor(() => expect(menu).toHaveFocus())
  },
}

function DialogLeadsToDialog() {
  const [step, setStep] = useState<'none' | 'first' | 'second'>('none')
  return (
    <>
      <Button variant="secondary" onPress={() => setStep('first')}>
        <Text>Review</Text>
      </Button>
      <Dialog open={step === 'first'} onOpenChange={(open) => setStep(open ? 'first' : 'none')}>
        <DialogContent>
          <DialogTitle>First</DialogTitle>
          <Button variant="secondary" onPress={() => setStep('second')}>
            <Text>Re-run…</Text>
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog open={step === 'second'} onOpenChange={(open) => setStep(open ? 'second' : 'none')}>
        <DialogContent>
          <DialogTitle>Opened from the first</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** A dialog that closes as it opens another hands its opener on, as the review window's re-run does. */
export const ReturnsFocusThroughADialogThatClosed: Story = {
  render: () => <DialogLeadsToDialog />,
  play: async () => {
    const opener = screen.getByRole('button', { name: 'Review' })
    await userEvent.click(opener)
    await userEvent.click(await screen.findByRole('button', { name: 'Re-run…' }))
    await closeWithEscape()
    await waitFor(() => expect(opener).toHaveFocus())
  },
}

// spacing.md → Depth metaphor: the scrim is 0.4 on light themes, 0.6 on dark.
const scrimDialog = (
  <Dialog open>
    <DialogContent>
      <DialogTitle>Scrim</DialogTitle>
    </DialogContent>
  </Dialog>
)

function panelWidth(name: string): number {
  const panel = screen.getByRole('dialog', { name }).firstElementChild as HTMLElement
  return panel.getBoundingClientRect().width
}

// Radix wraps the panel in an element that shrinks to fit: a one-word dialog opens at its cap
// all the same, rather than at its content's width.
export const OpensAtItsCapWhateverItHolds: Story = {
  render: () => scrimDialog,
  play: async () => {
    await screen.findByRole('dialog', { name: 'Scrim' })
    expect(panelWidth('Scrim')).toBe(512)
  },
}

export const FillsAPhoneLessAlertDialogsInset: Story = {
  globals: { viewport: { value: 'phone390' } },
  render: () => scrimDialog,
  play: async () => {
    await screen.findByRole('dialog', { name: 'Scrim' })
    await waitFor(() => expect(panelWidth('Scrim')).toBe(window.innerWidth - 48))
  },
}

export const ScrimLight: Story = {
  render: () => scrimDialog,
  play: async () => {
    await screen.findByRole('dialog', { name: 'Scrim' })
    expect(modalScrimColor()).toBe('rgba(0, 0, 0, 0.4)')
  },
}

export const ScrimDark: Story = {
  globals: { theme: 'default-dark' },
  render: () => scrimDialog,
  play: async () => {
    await screen.findByRole('dialog', { name: 'Scrim' })
    expect(modalScrimColor()).toBe('rgba(0, 0, 0, 0.6)')
  },
}

type Layer = 'Dialog' | 'AlertDialog' | 'Right Sheet' | 'Popover'
const LAYERS: Layer[] = ['Dialog', 'AlertDialog', 'Right Sheet', 'Popover']

function EveryRadixLayer() {
  const [open, setOpen] = useState<Layer | null>(null)
  const layer = (name: Layer) => ({
    open: open === name,
    onOpenChange: (next: boolean) => setOpen(next ? name : null),
  })
  const opener = (name: Layer) => (
    <Button onPress={() => setOpen(name)}>
      <Text>{`Open ${name}`}</Text>
    </Button>
  )
  const field = <Input aria-label="Name" />
  return (
    <View className="items-start gap-3 p-8">
      {opener('Dialog')}
      <Dialog {...layer('Dialog')}>
        <DialogContent>
          <DialogTitle>Rename</DialogTitle>
          {field}
        </DialogContent>
      </Dialog>
      {opener('AlertDialog')}
      <AlertDialog {...layer('AlertDialog')}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this?</AlertDialogTitle>
          </AlertDialogHeader>
          {field}
          <AlertDialogFooter>
            <AlertDialogCancel>
              <Text>Cancel</Text>
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {opener('Right Sheet')}
      <Sheet ariaLabel="Right Sheet" {...layer('Right Sheet')}>
        <SheetContent anchor="right">{field}</SheetContent>
      </Sheet>
      <Popover ariaLabel="Popover">
        <PopoverTrigger asChild>
          <Button>
            <Text>Open Popover</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent>{field}</PopoverContent>
      </Popover>
    </View>
  )
}

/** overlays.md: an Escape that ends an IME composition closes no layer; the root's guard sees to it. */
export const CompositionEscapeClosesNoLayer: Story = {
  render: () => <EveryRadixLayer />,
  play: async () => {
    const unregister = registerImeEscapeGuard()
    try {
      for (const name of LAYERS) {
        await userEvent.click(screen.getByRole('button', { name: `Open ${name}` }))
        const field = await screen.findByRole('textbox', { name: 'Name' })
        await userEvent.click(field)
        fireEvent.keyDown(field, { key: 'Escape', isComposing: true })
        await new Promise((resolve) => setTimeout(resolve, 300))
        expect(screen.queryByRole('textbox', { name: 'Name' })).toBe(field)

        await userEvent.keyboard('{Escape}')
        await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull())
      }
    } finally {
      unregister()
    }
  },
}
