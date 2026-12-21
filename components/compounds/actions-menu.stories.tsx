import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { useRegisteredOverlay } from '@/lib/stores'

import { ActionsMenu, type ActionGroup } from './actions-menu'
import { Text } from '../ui/text'

const noop = () => undefined

const GO_TO: ActionGroup = {
  id: 'go-to',
  header: 'Go to',
  entries: [
    { id: 'open-world', label: 'Open World', onActivate: noop },
    { id: 'open-plot', label: 'Open Plot', onActivate: noop },
    { id: 'open-chapter-timeline', label: 'Open Chapter Timeline', onActivate: noop },
    { id: 'open-story-settings', label: 'Open Story Settings', onActivate: noop },
  ],
}

const STORY_TOOLS: ActionGroup = {
  id: 'story-tools',
  header: 'Story tools',
  entries: [
    { id: 'set-lead', label: 'Set lead character…', onActivate: noop },
    { id: 'flip-era', label: 'Flip era…', onActivate: noop },
    { id: 'close-chapter', label: 'Close chapter…', onActivate: noop },
  ],
}

const APP: ActionGroup = {
  id: 'app',
  header: 'App',
  entries: [
    { id: 'return-library', label: 'Return to Library', onActivate: noop },
    { id: 'open-app-settings', label: 'Open App Settings', onActivate: noop },
    { id: 'open-diagnostics', label: 'Open Diagnostics Hub', onActivate: noop },
  ],
}

const READER_CONTEXT: ActionGroup = {
  id: 'reader-context',
  header: 'On this screen',
  entries: [{ id: 'jump-bottom', label: 'Jump to bottom', onActivate: noop }],
}

const WORLD_CONTEXT: ActionGroup = {
  id: 'world-context',
  header: 'On this screen',
  entries: [
    { id: 'add-entity', label: 'Add entity…', onActivate: noop },
    { id: 'add-lore', label: 'Add lore…', onActivate: noop },
  ],
}

const STORY_LIST_CONTEXT: ActionGroup = {
  id: 'story-list-context',
  header: 'On this screen',
  entries: [
    { id: 'new-story', label: 'New story…', onActivate: noop },
    { id: 'import-story', label: 'Import story…', onActivate: noop },
  ],
}

const meta: Meta<typeof ActionsMenu> = {
  title: 'Compounds/ActionsMenu',
  component: ActionsMenu,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      // The trigger renders as a 24px IconAction; the decorator gives the
      // popover anchor enough vertical room and the page enough horizontal
      // room to open without clipping at viewport edges.
      <View className="flex-col items-end gap-3" style={{ width: 420, minHeight: 480 }}>
        <Text size="xs" variant="muted">
          ⚲ trigger lives at the top-right · click or press Cmd/Ctrl-K to open
        </Text>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof ActionsMenu>

// On the Reader — the richest case. Contextual + all three core groups.
// `Open Reader` is self-omitted by the screen (not present in the array).
export const Reader: Story = {
  render: () => <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />,
  // actions-menu.md → Keyboard & ARIA: each section is a group named by its header.
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    const goTo = await screen.findByRole('group', { name: 'Go to' })
    expect(within(goTo).getByRole('option', { name: 'Open World' })).toBeInTheDocument()
    expect(within(goTo).queryByRole('option', { name: STORY_TOOLS.entries[0]!.label })).toBeNull()
    expect(screen.getByRole('group', { name: 'Story tools' })).toBeInTheDocument()
  },
}

// Same core, different contextual zone. `Open Reader` returns when not on Reader.
export const World: Story = {
  render: () => (
    <ActionsMenu
      contextual={WORLD_CONTEXT}
      coreGroups={[
        {
          ...GO_TO,
          entries: [
            { id: 'open-reader', label: 'Open Reader', onActivate: noop },
            ...GO_TO.entries.filter((e) => e.id !== 'open-world'),
          ],
        },
        STORY_TOOLS,
        APP,
      ]}
    />
  ),
}

// Off-story (Story List): GO TO + STORY TOOLS vanish entirely. APP survives.
// `Return to Library` self-omits on its own surface.
export const StoryList: Story = {
  render: () => (
    <ActionsMenu
      contextual={STORY_LIST_CONTEXT}
      coreGroups={[
        {
          ...APP,
          entries: APP.entries.filter((e) => e.id !== 'return-library'),
        },
      ]}
    />
  ),
}

// Thinnest case — App Settings with diagnostics off shows a single APP entry.
// Accepted per spec: the menu stays consistent and fills in as features land.
export const AppSettings: Story = {
  render: () => (
    <ActionsMenu
      coreGroups={[
        {
          ...APP,
          entries: APP.entries.filter(
            (e) => e.id !== 'open-app-settings' && e.id !== 'open-diagnostics',
          ),
        },
      ]}
    />
  ),
}

// In-flight: mutating entries (Flip era, Close chapter, Set lead, Add *) render
// disabled with the uniform tooltip. Navigation and jump commands stay enabled.
const IN_FLIGHT_REASON = 'Generation in progress — fields lock until complete'
export const InFlight: Story = {
  render: () => (
    <ActionsMenu
      contextual={{
        ...WORLD_CONTEXT,
        entries: WORLD_CONTEXT.entries.map((e) => ({
          ...e,
          disabled: true,
          disabledReason: IN_FLIGHT_REASON,
        })),
      }}
      coreGroups={[
        GO_TO,
        {
          ...STORY_TOOLS,
          entries: STORY_TOOLS.entries.map((e) => ({
            ...e,
            disabled: true,
            disabledReason: IN_FLIGHT_REASON,
          })),
        },
        APP,
      ]}
    />
  ),
}

// Blocked: Cmd/Ctrl-K and the trigger no-op while a modal owns the surface.
export const Blocked: Story = {
  render: () => (
    <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} blocked />
  ),
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
  },
}

// A sheet the route cannot see: primitives (a Select, a picker) open their own on
// phone, so this half is derived from the store rather than passed down. Registered
// through the real hook so the story covers hook, store and menu as one path.
function ForeignSheet({ children }: { children: ReactNode }) {
  useRegisteredOverlay(true)
  return <>{children}</>
}

export const ForeignSheetSuppressesTheMenu: Story = {
  render: () => (
    <ForeignSheet>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </ForeignSheet>
  ),
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    // The gate is trigger AND shortcut: on phone the trigger is what a touch
    // user reaches for, so asserting only the shortcut leaves half of it open.
    expect(screen.getByRole('button', { name: /Actions/ })).toHaveStyle({
      pointerEvents: 'none',
    })
  },
}

const openWorldOnce = fn()

/** Phone: a second press before the closing Sheet's inert re-render still runs the entry once. */
export const SecondPressOnClosingSheetRunsOncePhone: Story = {
  globals: { viewport: { value: 'mobile1' } },
  render: () => (
    <ActionsMenu
      coreGroups={[
        {
          id: 'go-to',
          header: 'Go to',
          entries: [{ id: 'open-world', label: 'Open World', onActivate: openWorldOnce }],
        },
      ]}
    />
  ),
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    const row = await waitFor(() => screen.getByText('Open World'))
    await waitFor(() => expect(row).toBeVisible())
    // fireEvent skips the pointer-events check, as a native tap does before that style commits.
    fireEvent.click(row)
    fireEvent.click(row)
    await waitFor(() => expect(screen.queryByText('Open World')).toBeNull(), { timeout: 5000 })
    expect(openWorldOnce).toHaveBeenCalledTimes(1)
  },
}

// The crash-recovery and swap-resume hosts mount above every route, so their
// state can never reach a route's `blocked` prop — the menu has to see the
// modal itself or Cmd/Ctrl-K stays live over an unanswered decision.
export const ModalSuppressesTheMenu: Story = {
  render: () => (
    <>
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Recover unsaved work?</AlertDialogTitle>
          <AlertDialogDescription>A draft was left behind.</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </>
  ),
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    // `hidden: true` because the modal aria-hides its siblings. That covers the
    // trigger for assistive tech but not the shortcut, which is a window-level
    // listener outside the focus trap — hence the assertion above.
    expect(screen.getByRole('button', { name: /Actions/, hidden: true })).toHaveStyle({
      pointerEvents: 'none',
    })
  },
}

// The regression the `open` gate exists for: AlertDialogContent renders the Portal
// rather than living inside one, so it stays mounted with the surface whether or not
// the dialog is showing. Registering mount-scoped left every route that merely *has*
// a confirm dialog with a permanently inert menu.
export const AClosedModalLeavesTheMenuLive: Story = {
  render: () => (
    <>
      <AlertDialog open={false}>
        <AlertDialogContent>
          <AlertDialogTitle>Recover unsaved work?</AlertDialogTitle>
          <AlertDialogDescription>A draft was left behind.</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </>
  ),
  play: async () => {
    expect(screen.getByRole('button', { name: /Actions/ })).not.toBeDisabled()
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
  },
}

// actions-menu.md → Open / close: the shortcut toggles, so the menu's own popover must not
// register as the overlay that makes the menu inert.
export const ShortcutTogglesClosed: Story = {
  render: () => <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />,
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
    await userEvent.keyboard('{Control>}k{/Control}')
    await waitFor(() =>
      expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument(),
    )
  },
}

// A plain Dialog is modal too: the entry card's world-time and scene editors are Dialogs, and
// the reader's Ctrl+Z reverted an edit behind one while it stood unregistered.
export const DialogSuppressesTheMenu: Story = {
  render: () => (
    <>
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit world time</DialogTitle>
        </DialogContent>
      </Dialog>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </>
  ),
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Actions/, hidden: true })).toHaveStyle({
      pointerEvents: 'none',
    })
  },
}

export const AClosedDialogLeavesTheMenuLive: Story = {
  render: () => (
    <>
      <Dialog open={false}>
        <DialogContent>
          <DialogTitle>Edit world time</DialogTitle>
        </DialogContent>
      </Dialog>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </>
  ),
  play: async () => {
    expect(screen.getByRole('button', { name: /Actions/ })).not.toBeDisabled()
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
  },
}

// Same shape as the modal above — a closed right sheet mounts with its surface.
export const AClosedRightSheetLeavesTheMenuLive: Story = {
  render: () => (
    <>
      <Sheet open={false} ariaLabel="Entity details">
        <SheetContent anchor="right">
          <Text>Entity details</Text>
        </SheetContent>
      </Sheet>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </>
  ),
  play: async () => {
    expect(screen.getByRole('button', { name: /Actions/ })).not.toBeDisabled()
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
  },
}

// The right anchor is the desktop side panel: its own branch of SheetContent, and
// the only one whose registration a `useRegisteredOverlay(true)` stand-in cannot
// reach. Rendered as a real Sheet so the story covers the component's wiring.
export const RightSheetSuppressesTheMenu: Story = {
  render: () => (
    <>
      <Sheet open ariaLabel="Entity details">
        <SheetContent anchor="right">
          <Text>Entity details</Text>
        </SheetContent>
      </Sheet>
      <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />
    </>
  ),
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    // `hidden: true` for the same reason ModalSuppressesTheMenu needs it — the
    // right sheet is a Radix dialog, so it aria-hides the chrome behind it.
    expect(screen.getByRole('button', { name: /Actions/, hidden: true })).toHaveStyle({
      pointerEvents: 'none',
    })
  },
}

// Cmd/Ctrl-K is a window-level listener; these two pin that the focus gate, not
// the trigger, is what decides whether it fires.
export const ShortcutOpensTheMenu: Story = {
  render: () => <ActionsMenu contextual={READER_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />,
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
  },
}

export const FocusGateSuppressesTheShortcut: Story = {
  render: () => (
    <ActionsMenu
      contextual={READER_CONTEXT}
      coreGroups={[GO_TO, STORY_TOOLS, APP]}
      hotkeyEnabled={false}
    />
  ),
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    // The trigger itself is untouched — only the listener is gated, unlike `blocked`.
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
  },
}

// onCloseAutoFocus skips its default focus restore only once another surface
// has focus; on every ordinary close it must still return focus to the trigger,
// or keyboard users land nowhere across every consumer that uses this menu.
export const ClosingReturnsFocusToTheTrigger: Story = {
  render: () => <ActionsMenu contextual={WORLD_CONTEXT} coreGroups={[GO_TO, STORY_TOOLS, APP]} />,
  play: async () => {
    const trigger = screen.getByRole('button', { name: /Actions/ })

    await userEvent.click(trigger)
    const entry = await screen.findByRole('option', { name: 'Add entity…' })
    await userEvent.click(entry)
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toBe(trigger))

    await userEvent.click(trigger)
    await screen.findByRole('option', { name: 'Add entity…' })
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toBe(trigger))

    await userEvent.click(trigger)
    await screen.findByPlaceholderText('Search actions…')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  },
}

// A surface resolves an entry's label as the menu opens (the reader's Undo): told on open and
// close, from the shortcut as from the trigger.
const onOpenChange = fn()
export const ReportsOpenChange: Story = {
  render: () => (
    <ActionsMenu
      contextual={READER_CONTEXT}
      coreGroups={[GO_TO, STORY_TOOLS, APP]}
      onOpenChange={onOpenChange}
    />
  ),
  play: async () => {
    onOpenChange.mockClear()
    await userEvent.keyboard('{Control>}k{/Control}')
    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(true))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false))
  },
}

const heldEnterActivate = fn()
/** A held Enter picks once: its repeats don't reach the ⋯ trigger that focus returns to. */
export const HeldEnterPicksOnce: Story = {
  render: () => (
    <ActionsMenu
      contextual={READER_CONTEXT}
      coreGroups={[
        {
          id: 'go-to',
          header: 'Go to',
          entries: [{ id: 'open-world', label: 'Open World', onActivate: heldEnterActivate }],
        },
      ]}
    />
  ),
  play: async () => {
    heldEnterActivate.mockClear()
    const trigger = screen.getByRole('button', { name: /Actions/ })
    await userEvent.click(trigger)
    const search = await screen.findByPlaceholderText('Search actions…')
    await waitFor(() => expect(search).toHaveFocus())
    await userEvent.type(search, 'World')
    await userEvent.keyboard('{Enter>4/}')
    await waitFor(() => expect(heldEnterActivate).toHaveBeenCalledOnce())
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
    expect(screen.queryByPlaceholderText('Search actions…')).toBeNull()
  },
}
