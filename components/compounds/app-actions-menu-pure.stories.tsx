import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { AppActionsMenuPure } from './app-actions-menu-pure'
import { buildGoToGroup } from './go-to-group'
import { buildStoryToolsGroup } from './story-tools-group'

const meta: Meta<typeof AppActionsMenuPure> = {
  title: 'Compounds/AppActionsMenuPure',
  component: AppActionsMenuPure,
  parameters: { layout: 'centered' },
}

export default meta
type Story = StoryObj<typeof AppActionsMenuPure>

// Diagnostics on → entry present and activates the handler.
export const DiagnosticsOn: Story = {
  args: { diagnosticsEnabled: true, onOpenDiagnosticsHub: fn() },
  play: async ({ args }) => {
    // The ActionsMenu trigger's accessible name includes a shortcut hint on
    // web ("Actions (Ctrl+K)"), so match by regex, not exact string.
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    const entry = await screen.findByRole('option', { name: 'Open Diagnostics Hub' })
    await userEvent.click(entry)
    await waitFor(() => expect(args.onOpenDiagnosticsHub).toHaveBeenCalled())
  },
}

// Diagnostics off → entry absent (hidden, not disabled).
export const DiagnosticsOff: Story = {
  args: { diagnosticsEnabled: false, onOpenDiagnosticsHub: fn() },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    // Confirm the overlay actually opened (its search input) before asserting absence.
    await screen.findByPlaceholderText('Search actions…')
    expect(screen.queryByRole('option', { name: 'Open Diagnostics Hub' })).toBeNull()
  },
}

// actions-menu.md → Curated core: `APP` lists Open App Settings, then the hub.
export const OpenAppSettingsAheadOfHub: Story = {
  args: { diagnosticsEnabled: true, onOpenDiagnosticsHub: fn(), onOpenAppSettings: fn() },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    const appSettings = await screen.findByRole('option', { name: 'Open App Settings' })
    const hub = screen.getByRole('option', { name: 'Open Diagnostics Hub' })
    expect(appSettings.compareDocumentPosition(hub) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await userEvent.click(appSettings)
    await waitFor(() => expect(args.onOpenAppSettings).toHaveBeenCalledTimes(1))
    expect(args.onOpenDiagnosticsHub).not.toHaveBeenCalled()
  },
}

// No handler (App Settings itself) → entry absent, not disabled.
export const OpenAppSettingsAbsentWithoutHandler: Story = {
  args: { diagnosticsEnabled: true, onOpenDiagnosticsHub: fn() },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    // The hub row proves the overlay rendered its APP group before asserting absence.
    await screen.findByRole('option', { name: 'Open Diagnostics Hub' })
    expect(screen.queryByRole('option', { name: 'Open App Settings' })).toBeNull()
  },
}

// Not gated on diagnostics: the entry stays when the hub entry goes.
export const OpenAppSettingsWithDiagnosticsOff: Story = {
  args: { diagnosticsEnabled: false, onOpenDiagnosticsHub: fn(), onOpenAppSettings: fn() },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    expect(await screen.findByRole('option', { name: 'Open App Settings' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Open Diagnostics Hub' })).toBeNull()
  },
}

// No hub handler (the hub itself) → the hub entry is absent while Open App Settings stays.
export const DiagnosticsHubAbsentWithoutHandler: Story = {
  args: { diagnosticsEnabled: true, onOpenAppSettings: fn() },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    // The App Settings row proves the overlay rendered its APP group before asserting absence.
    await screen.findByRole('option', { name: 'Open App Settings' })
    expect(screen.queryByRole('option', { name: 'Open Diagnostics Hub' })).toBeNull()
  },
}

// `blocked` gates the trigger as well as the shortcut; `hotkeyEnabled` gates only
// the shortcut (actions-menu.md → Inert under a blocking overlay).
export const BlockedIgnoresShortcutAndTrigger: Story = {
  args: { diagnosticsEnabled: true, onOpenDiagnosticsHub: fn(), blocked: true },
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()

    // Not clicked: userEvent refuses a pointer-events:none target, which is itself the
    // assertion — the trigger is inert, not merely unstyled.
    expect(screen.getByRole('button', { name: /Actions/ })).toHaveStyle({
      pointerEvents: 'none',
    })
  },
}

export const HotkeyDisabledStillOpensFromTheTrigger: Story = {
  args: { diagnosticsEnabled: true, onOpenDiagnosticsHub: fn(), hotkeyEnabled: false },
  play: async () => {
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.queryByPlaceholderText('Search actions…')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    expect(await screen.findByPlaceholderText('Search actions…')).toBeInTheDocument()
  },
}

// On World: GO TO renders; `Open World` self-omits, `Open Plot`/`Open Reader` navigate.
const navigateFromWorld = fn()

export const InStoryWorld: Story = {
  args: {
    diagnosticsEnabled: false,
    onOpenDiagnosticsHub: fn(),
    goTo: buildGoToGroup(
      { storyId: 'story_1', branchId: 'br_1', surface: 'world' },
      navigateFromWorld,
    ),
  },
  play: async () => {
    const trigger = screen.getByRole('button', { name: /Actions/ })

    await userEvent.click(trigger)
    await screen.findByPlaceholderText('Search actions…')
    expect(screen.queryByRole('option', { name: 'Open World' })).toBeNull()
    await userEvent.click(await screen.findByRole('option', { name: 'Open Plot' }))
    await waitFor(() => expect(navigateFromWorld).toHaveBeenCalledWith('/plot/br_1'))

    // The overlay auto-closes on activation — reopen it to check the other entry too.
    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Open Reader' }))
    await waitFor(() => expect(navigateFromWorld).toHaveBeenCalledWith('/reader-composer/br_1'))
  },
}

// actions-menu.md → Anatomy: the curated core runs GO TO, STORY TOOLS, APP.
const openCloseModalFromWorld = fn()
const openLeadPickerFromWorld = fn()

export const InStoryCoreGroups: Story = {
  args: {
    diagnosticsEnabled: true,
    onOpenDiagnosticsHub: fn(),
    goTo: buildGoToGroup({ storyId: 'story_1', branchId: 'br_1', surface: 'world' }, fn()),
    storyTools: buildStoryToolsGroup({
      branchId: 'br_1',
      gateReason: undefined,
      hasCharacter: true,
      openLeadPicker: openLeadPickerFromWorld,
      close: { branchId: 'br_1', canClose: true, openCloseModal: openCloseModalFromWorld },
    }),
  },
  play: async () => {
    const trigger = screen.getByRole('button', { name: /Actions/ })
    await userEvent.click(trigger)
    await screen.findByPlaceholderText('Search actions…')
    // The headers render uppercase through CSS; the DOM keeps the copy as written.
    const goTo = screen.getByText('Go to')
    const storyTools = screen.getByText('Story tools')
    const app = screen.getByText('App')
    expect(goTo.compareDocumentPosition(storyTools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(storyTools.compareDocumentPosition(app) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const setLead = await screen.findByRole('option', { name: 'Set lead character…' })
    const close = screen.getByRole('option', { name: 'Close chapter…' })
    expect(setLead.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(close)
    await waitFor(() => expect(openCloseModalFromWorld).toHaveBeenCalledTimes(1))
    expect(openCloseModalFromWorld).toHaveBeenCalledWith({ branchId: 'br_1' })
    expect(openLeadPickerFromWorld).not.toHaveBeenCalled()

    // The overlay closes on activation; reopen it for the other entry.
    await userEvent.click(trigger)
    await userEvent.click(await screen.findByRole('option', { name: 'Set lead character…' }))
    await waitFor(() => expect(openLeadPickerFromWorld).toHaveBeenCalledTimes(1))
    expect(openLeadPickerFromWorld).toHaveBeenCalledWith({ branchId: 'br_1' })
    expect(openCloseModalFromWorld).toHaveBeenCalledTimes(1)
  },
}

/** A new story, or one that isn't open: no chapter to close, and the lead can still be set. */
export const StoryToolsWithNoClosableChapter: Story = {
  args: {
    diagnosticsEnabled: false,
    onOpenDiagnosticsHub: fn(),
    storyTools: buildStoryToolsGroup({
      branchId: 'br_1',
      gateReason: undefined,
      hasCharacter: true,
      openLeadPicker: fn(),
      close: { branchId: 'br_1', canClose: false, openCloseModal: fn() },
    }),
  },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    const group = await screen.findByRole('group', { name: 'Story tools' })
    const [only, ...rest] = within(group).getAllByRole('option')
    expect(only).toHaveAccessibleName('Set lead character…')
    expect(rest).toEqual([])
  },
}

// actions-menu.md → Gating: a run in flight shows the entry disabled with the uniform tooltip.
const GATE_REASON = 'Generation is in flight. Cancel to edit.'

export const StoryToolsWhileARunHolds: Story = {
  args: {
    diagnosticsEnabled: false,
    onOpenDiagnosticsHub: fn(),
    storyTools: buildStoryToolsGroup({
      branchId: 'br_1',
      gateReason: GATE_REASON,
      hasCharacter: true,
      openLeadPicker: fn(),
      close: { branchId: 'br_1', canClose: true, openCloseModal: fn() },
    }),
  },
  play: async () => {
    await userEvent.click(screen.getByRole('button', { name: /Actions/ }))
    for (const name of ['Set lead character…', 'Close chapter…']) {
      const entry = await screen.findByRole('option', { name })
      await expect(entry).toHaveAttribute('aria-disabled', 'true')
      await expect(within(entry).getByTitle(GATE_REASON)).toBeInTheDocument()
    }
  },
}
