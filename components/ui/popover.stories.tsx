import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useRef, useState, type ComponentRef } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { isMouseBackInert } from '@/hooks/use-inert-mouse-back'

import { Button } from './button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './dialog'
import { expectFocusHeld } from './focus-held-probe'
import { Heading } from './heading'
import { Input } from './input'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Text } from './text'

const meta: Meta<typeof Popover> = {
  title: 'Primitives/Popover',
  component: Popover,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof Popover>

const TALL_BLOCK = { height: 2_000 }
// overlays.md → Popover → Anchor positioning. Written out, so a changed constant is caught.
const EDGE_GAP_PX = 8
const TRIGGER_GAP_PX = 4

export const Default: Story = {
  render: () => (
    <View className="items-center justify-center p-8">
      <Popover ariaLabel="Popover heading">
        <PopoverTrigger asChild>
          <Button>
            <Text>Open popover</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          <View className="flex-col gap-2">
            <Heading level={4}>Popover heading</Heading>
            <Text variant="muted" size="sm">
              Anchored, content-sized, no scrim. Outside-click and Escape dismiss. State is
              uncontrolled — trigger toggles internally.
            </Text>
          </View>
        </PopoverContent>
      </Popover>
    </View>
  ),
}

export const Placements: Story = {
  render: () => (
    <View className="flex-col items-center gap-8 p-8">
      <Text variant="muted" size="xs">
        rn-primitives popover positions on the vertical axis only — side=&quot;top&quot; |
        &quot;bottom&quot; combined with align=&quot;start&quot; | &quot;center&quot; |
        &quot;end&quot;.
      </Text>
      <View className="flex-row flex-wrap items-center gap-4">
        <Popover ariaLabel="top start placement">
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Text>top + start</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="w-48">
            <Text size="sm">side=&quot;top&quot; align=&quot;start&quot;</Text>
          </PopoverContent>
        </Popover>
        <Popover ariaLabel="top center placement">
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Text>top + center</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="center" className="w-48">
            <Text size="sm">side=&quot;top&quot; align=&quot;center&quot;</Text>
          </PopoverContent>
        </Popover>
        <Popover ariaLabel="top end placement">
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Text>top + end</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" className="w-48">
            <Text size="sm">side=&quot;top&quot; align=&quot;end&quot;</Text>
          </PopoverContent>
        </Popover>
      </View>
      <View className="flex-row flex-wrap items-center gap-4">
        <Popover ariaLabel="bottom start placement">
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Text>bottom + start</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="start" className="w-48">
            <Text size="sm">side=&quot;bottom&quot; align=&quot;start&quot;</Text>
          </PopoverContent>
        </Popover>
        <Popover ariaLabel="bottom center placement">
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Text>bottom + center</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="center" className="w-48">
            <Text size="sm">side=&quot;bottom&quot; align=&quot;center&quot;</Text>
          </PopoverContent>
        </Popover>
        <Popover ariaLabel="bottom end placement">
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Text>bottom + end</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="w-48">
            <Text size="sm">side=&quot;bottom&quot; align=&quot;end&quot;</Text>
          </PopoverContent>
        </Popover>
      </View>
    </View>
  ),
}

export const RichContent: Story = {
  render: () => (
    <View className="items-center justify-center p-8">
      <Popover ariaLabel="Settings">
        <PopoverTrigger asChild>
          <Button>
            <Text>Settings</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <View className="flex-col gap-3">
            <Heading level={3}>Settings</Heading>
            <Text variant="secondary" size="sm">
              Popovers can host arbitrary content — headings, body copy, form controls, action rows.
            </Text>
            <View className="mt-2 border-t border-border pt-3">
              <Button variant="ghost" size="sm">
                <Text>Action</Text>
              </Button>
            </View>
          </View>
        </PopoverContent>
      </Popover>
    </View>
  ),
}

export const Accessibility: Story = {
  render: () => (
    <View className="items-center justify-center p-8">
      <Popover ariaLabel="Account options" ariaDescribedBy="popover-a11y-desc">
        <PopoverTrigger asChild>
          <Button>
            <Text>Account</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent accessibilityRole="dialog">
          <View className="flex-col gap-2">
            <Heading level={4}>Account</Heading>
            <Text id="popover-a11y-desc" variant="muted" size="sm">
              The trigger advertises aria-haspopup; the content carries role=dialog plus an
              accessible name and description. Inspect the accessibility tree to verify.
            </Text>
          </View>
        </PopoverContent>
      </Popover>
    </View>
  ),
}

// No ThemeMatrix story for Popover: the popover content portals to
// document body, which escapes the per-row `dataSet={{theme}}` scope
// used by other primitives' ThemeMatrix stories. Use the Storybook
// toolbar's global theme switcher to verify the open popover's theming
// (one theme at a time), or visit the native dev page at /dev/popover
// where the ThemePicker drives data-theme globally and portals
// inherit correctly.

// layout.md → Stacking: "Popover over anything — they fire over a Sheet or Modal
// when their trigger is visible." At the Dialog's own z-50 a popover ties with the
// modal it was opened from and loses on paint order, which is how the scene editor's
// multi-select ended up rendering behind its own dialog.
export const OverAModal: Story = {
  render: () => (
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Host modal</DialogTitle>
        </DialogHeader>
        <Popover ariaLabel="Nested popover">
          <PopoverTrigger asChild>
            <Button>
              <Text>Open popover</Text>
            </Button>
          </PopoverTrigger>
          <PopoverContent>
            <Text>Above the modal</Text>
          </PopoverContent>
        </Popover>
      </DialogContent>
    </Dialog>
  ),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Open popover' }))
    const content = await screen.findByText('Above the modal')

    // Occlusion, not z-index values: the popover was once trapped in a stacking
    // context whose own z-index capped it below the dialog, so every element in the
    // subtree still reported a winning z-index while painting underneath. Hit-testing
    // the rendered pixel is the only assertion that catches that.
    const box = content.getBoundingClientRect()
    const topMost = document.elementFromPoint(
      Math.floor(box.left + box.width / 2),
      Math.floor(box.top + box.height / 2),
    )
    expect(topMost).not.toBeNull()
    expect(content.contains(topMost) || content === topMost).toBe(true)
  },
}

/** Content taller than the room below its trigger scrolls inside the box, not past its border. */
export const TallContentScrollsInsideItsBox: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="items-start p-8">
      <Popover ariaLabel="Tall popover">
        <PopoverTrigger asChild>
          <Button>
            <Text>Open tall popover</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          <View style={TALL_BLOCK} />
          <Text>Last line</Text>
        </PopoverContent>
      </Popover>
    </View>
  ),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Open tall popover' }))
    const box = await screen.findByRole('dialog', { name: 'Tall popover' })
    const last = await screen.findByText('Last line')
    expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight - EDGE_GAP_PX)
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    box.scrollTop = box.scrollHeight
    await waitFor(() =>
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        box.getBoundingClientRect().bottom,
      ),
    )
    expect(box.scrollTop).toBeGreaterThan(0)
  },
}

function EdgePopover({
  name,
  align,
  side,
}: {
  name: string
  align: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom'
}) {
  return (
    <Popover ariaLabel={name}>
      <PopoverTrigger asChild>
        <Button>
          <Text>{name}</Text>
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} side={side}>
        <Text>Anchored</Text>
      </PopoverContent>
    </Popover>
  )
}

async function openedRects(name: string) {
  const trigger = screen.getByRole('button', { name })
  await userEvent.click(trigger)
  const content = await screen.findByRole('dialog', { name })
  // Radix mounts the content above the window and places it a frame later.
  await waitFor(() => expect(content.getBoundingClientRect().top).toBeGreaterThan(0))
  return { trigger, at: trigger.getBoundingClientRect(), box: content.getBoundingClientRect() }
}

/** The room to the window's edge is on top of the 4 px to the trigger, on whichever side it opens. */
export const KeepsClearOfTheWindowEdge: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="min-h-screen justify-between py-16">
      <View className="flex-row justify-between px-1">
        <EdgePopover name="At the left" align="end" />
        <EdgePopover name="At the right" align="start" />
      </View>
      <View className="flex-row justify-end px-1">
        <EdgePopover name="Upwards" align="center" side="top" />
      </View>
    </View>
  ),
  play: async () => {
    const left = await openedRects('At the left')
    expect(left.box.left).toBeCloseTo(EDGE_GAP_PX, 0)
    expect(left.box.top - left.at.bottom).toBeCloseTo(TRIGGER_GAP_PX, 0)
    await userEvent.keyboard('{Escape}')

    const right = await openedRects('At the right')
    expect(window.innerWidth - right.box.right).toBeCloseTo(EDGE_GAP_PX, 0)
    expect(right.box.top - right.at.bottom).toBeCloseTo(TRIGGER_GAP_PX, 0)
    // The trigger keeps its whole face: a press at its lower edge still closes the popover.
    const lowest = document.elementFromPoint(right.at.left + 8, right.at.bottom - 1)
    expect(right.trigger.contains(lowest)).toBe(true)
    await userEvent.keyboard('{Escape}')

    const up = await openedRects('Upwards')
    expect(window.innerWidth - up.box.right).toBeCloseTo(EDGE_GAP_PX, 0)
    expect(up.at.top - up.box.bottom).toBeCloseTo(TRIGGER_GAP_PX, 0)
    const highest = document.elementFromPoint(up.at.left + 8, up.at.top + 1)
    expect(up.trigger.contains(highest)).toBe(true)
  },
}

function GrowingContent() {
  const [tall, setTall] = useState(true)
  return (
    <View style={{ height: tall ? 460 : 100 }}>
      <Button variant="secondary" onPress={() => setTall((was) => !was)}>
        <Text>Resize</Text>
      </Button>
    </View>
  )
}

/** Low on the screen: content that shrinks moves under the trigger, and back over it as it grows. */
export const TakesTheLargerRoomAsItGrows: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="min-h-screen items-center justify-end pb-44">
      <Popover ariaLabel="Growing">
        <PopoverTrigger asChild>
          <Button variant="secondary">
            <Text>Open</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          <GrowingContent />
        </PopoverContent>
      </Popover>
    </View>
  ),
  play: async () => {
    const trigger = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(trigger)
    const card = await screen.findByRole('dialog', { name: 'Growing' })
    const standsOver = () => {
      const box = card.getBoundingClientRect()
      expect(trigger.getBoundingClientRect().top - box.bottom).toBeCloseTo(TRIGGER_GAP_PX, 0)
      // Its content, padding and border.
      expect(box.height).toBeCloseTo(494, 0)
    }
    await waitFor(standsOver)
    const resize = screen.getByRole('button', { name: 'Resize' })
    await userEvent.click(resize)
    await waitFor(() => {
      const box = card.getBoundingClientRect()
      expect(box.top - trigger.getBoundingClientRect().bottom).toBeCloseTo(TRIGGER_GAP_PX, 0)
    })
    await userEvent.click(resize)
    await waitFor(standsOver)
  },
}

/** Away from the edges the room moves nothing: the box lines up with its trigger. */
export const LinesUpWithItsTrigger: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="min-h-screen items-center gap-4 py-16">
      <EdgePopover name="Start" align="start" />
      <EdgePopover name="Center" align="center" />
      <EdgePopover name="End" align="end" />
    </View>
  ),
  play: async () => {
    const start = await openedRects('Start')
    expect(start.box.left).toBeCloseTo(start.at.left, 0)
    await userEvent.keyboard('{Escape}')
    const center = await openedRects('Center')
    expect(center.box.left + center.box.width / 2).toBeCloseTo(
      center.at.left + center.at.width / 2,
      0,
    )
    await userEvent.keyboard('{Escape}')
    const end = await openedRects('End')
    expect(end.box.right).toBeCloseTo(end.at.right, 0)
  },
}

/** color.md → Focus. Radix's box takes the focus where the card holds nothing that can. */
export const KeyboardFocusRingsTheCard: Story = {
  render: () => (
    <Popover ariaLabel="Read only">
      <PopoverTrigger asChild>
        <Button>
          <Text>Open popover</Text>
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <Text>Nothing here takes the focus.</Text>
      </PopoverContent>
    </Popover>
  ),
  play: async () => {
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    const card = await screen.findByRole('dialog', { name: 'Read only' })
    await waitFor(() => expect(document.activeElement).toBe(card.parentElement))
    expect(getComputedStyle(card.parentElement!).outlineStyle).toBe('none')
    expect(getComputedStyle(card).boxShadow).toMatch(/0px 0px 0px 2px/)
  },
}

/** principles.md → Stack-aware Return: the mouse's Back does nothing while a popover is up. */
export const HoldsTheMouseBackWhileOpen: Story = {
  render: () => (
    <Popover ariaLabel="Held popover">
      <PopoverTrigger asChild>
        <Button>
          <Text>Open popover</Text>
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <Text>Anchored</Text>
      </PopoverContent>
    </Popover>
  ),
  play: async () => {
    expect(isMouseBackInert()).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Open popover' }))
    await screen.findByRole('dialog', { name: 'Held popover' })
    await waitFor(() => expect(isMouseBackInert()).toBe(true))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Held popover' })).toBeNull())
    await waitFor(() => expect(isMouseBackInert()).toBe(false))
  },
}

/** What lies `EDGE_GAP_PX / 2` beside the open card, inside the room it keeps. */
function besideCard(box: DOMRect): Element {
  return document.elementFromPoint(box.left - EDGE_GAP_PX / 2, box.top + box.height / 2)!
}

const underSpy = fn()

/** A press in the room beside the card is a press outside: it closes, and lands on what is there. */
export const APressBesideTheCardIsOutside: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <View className="min-h-screen items-center py-16">
      <Button className="absolute inset-0 h-full" onPress={underSpy}>
        <Text>Under</Text>
      </Button>
      <EdgePopover name="Over a button" align="center" />
    </View>
  ),
  play: async () => {
    underSpy.mockClear()
    const { box } = await openedRects('Over a button')
    const card = screen.getByRole('dialog', { name: 'Over a button' })
    expect(card).toContainElement(
      document.elementFromPoint(box.left + 4, box.top + 4) as HTMLElement,
    )
    const beside = besideCard(box)
    expect(screen.getByText('Under').closest('[role="button"], button')).toContainElement(
      beside as HTMLElement,
    )
    await userEvent.click(beside)
    expect(underSpy).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Over a button' })).toBeNull())
  },
}

/** A modal turns the page's presses off and Radix's box on again, with the room round the card. */
export const APressBesideTheCardIsOutsideInAModal: Story = {
  render: () => (
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Host modal</DialogTitle>
        </DialogHeader>
        <EdgePopover name="Nested" align="center" />
      </DialogContent>
    </Dialog>
  ),
  play: async () => {
    const { box } = await openedRects('Nested')
    const beside = besideCard(box)
    expect(beside.closest('[data-radix-popper-content-wrapper]')).toBeNull()
    await userEvent.click(beside)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nested' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Host modal' })).toBeVisible()
  },
}

function HeldUnderADialog() {
  const [over, setOver] = useState(false)
  return (
    <>
      <Popover ariaLabel="Held">
        <PopoverTrigger asChild>
          <Button>
            <Text>Held</Text>
          </Button>
        </PopoverTrigger>
        <PopoverContent dismissable={false}>
          <Button onPress={() => setOver(true)}>
            <Text>Open a dialog</Text>
          </Button>
        </PopoverContent>
      </Popover>
      <Dialog open={over} onOpenChange={setOver}>
        <DialogContent>
          <DialogTitle>Over it all</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  )
}

export const ACardUnderADialogTakesNoPress: Story = {
  render: () => <HeldUnderADialog />,
  play: async () => {
    await openedRects('Held')
    const card = screen.getByRole('dialog', { name: 'Held' })
    expect(getComputedStyle(card).pointerEvents).toBe('auto')
    await userEvent.click(screen.getByRole('button', { name: 'Open a dialog' }))
    await screen.findByRole('dialog', { name: 'Over it all' })
    expect(card).toBeInTheDocument()
    await waitFor(() => expect(getComputedStyle(card).pointerEvents).toBe('none'))
  },
}

function EntryOpensADialog({ autoFocus, onBlur }: { autoFocus: boolean; onBlur: () => void }) {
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
        <PopoverContent accessibilityRole="menu">
          <Button
            variant="secondary"
            onPress={() => {
              menu.current?.close()
              setOpen(true)
            }}
          >
            <Text>Rename…</Text>
          </Button>
        </PopoverContent>
      </Popover>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Rename</DialogTitle>
          <Input aria-label="Name" autoFocus={autoFocus} onBlur={onBlur} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function keepsTheDialogsField(autoFocus: boolean): Story {
  const onBlur = fn()
  return {
    render: () => <EntryOpensADialog autoFocus={autoFocus} onBlur={onBlur} />,
    play: async () => {
      onBlur.mockClear()
      await userEvent.click(screen.getByRole('button', { name: 'Menu' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Rename…' }))
      const field = await screen.findByRole('textbox', { name: 'Name' })
      await waitFor(() => expect(field).toHaveFocus())
      await expectFocusHeld(field, 300)
      expect(onBlur).not.toHaveBeenCalled()
    },
  }
}

/** An entry that opens a Dialog as the popover closes leaves the dialog's field its focus. */
export const AnEntrysDialogKeepsItsField = keepsTheDialogsField(false)

export const AnEntrysDialogKeepsItsAutoFocusedField = keepsTheDialogsField(true)
