import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { expectFocusHeld } from '@/components/ui/focus-held-probe'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { BUILT_PROVIDER_TYPES, type ProviderType } from '@/lib/ai'
import { t } from '@/lib/i18n'

import { AddProviderControl, type AddProviderControlProps } from './add-provider'
import { recordMutationOrder } from './mutation-order'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const TABLET = { viewport: { value: 'tablet' } }
const PHONE = { viewport: { value: 'phone390' } }

const SEVEN_TYPES: readonly ProviderType[] = [
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'nanogpt',
  'nvidia-nim',
  'openai-compatible',
]
const OPEN_FROM_LINK = 'Open as a link would'

const typeName = (type: ProviderType) => t(`settings:providers.types.${type}`)
const COPY = {
  add: t('settings:providers.add.button'),
  title: t('settings:providers.add.endpoint.title'),
  field: t('settings:providers.add.endpoint.label'),
  invalid: t('settings:providers.add.endpoint.invalid'),
  confirm: t('settings:providers.add.endpoint.confirm'),
  cancel: t('settings:providers.add.endpoint.cancel'),
}

const isDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true'
const spies = () => ({
  onOpenChange: fn(),
  onAddNative: fn(),
  onAddCompatible: fn(async () => true),
})

/** The panel's side of the control: it holds `open`, as it does for an `add=1` link. */
function Host(props: AddProviderControlProps) {
  const [open, setOpen] = useState(props.open)
  return (
    <View className="items-start gap-3 p-4">
      <TierMark />
      <Button variant="ghost" size="sm" onPress={() => setOpen(true)}>
        <Text>{OPEN_FROM_LINK}</Text>
      </Button>
      <AddProviderControl
        {...props}
        open={open}
        onOpenChange={(next) => {
          props.onOpenChange(next)
          setOpen(next)
        }}
      />
    </View>
  )
}

const meta: Meta<typeof AddProviderControl> = {
  title: 'Compounds/AppSettings/AddProviderControl',
  component: AddProviderControl,
  parameters: { layout: 'padded' },
  args: { types: BUILT_PROVIDER_TYPES, open: false, ...spies() },
  render: (args) => <Host {...args} />,
}

export default meta
type Story = StoryObj<typeof AddProviderControl>

async function openPicker(): Promise<HTMLElement[]> {
  await userEvent.click(screen.getByRole('button', { name: COPY.add }))
  const items = await waitFor(() => screen.getAllByRole('menuitem'), WAIT)
  await waitFor(() => expect(items[0]).toBeVisible(), WAIT)
  return items
}

const names = (items: readonly HTMLElement[]) => items.map((item) => item.textContent)
const inPopover = (element: HTMLElement) =>
  element.closest('[data-radix-popper-content-wrapper]') !== null

async function findEndpointDialog(): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: COPY.title }, WAIT)
  await waitFor(() => expect(dialog).toBeVisible(), WAIT)
  return dialog
}

/** The panel passes BUILT_PROVIDER_TYPES; the picker lists them in order, in a Popover. */
export const ListsTheBuiltTypes: Story = {
  args: spies(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const items = await openPicker()
    expect(names(items)).toEqual(BUILT_PROVIDER_TYPES.map(typeName))
    expect(inPopover(items[0])).toBe(true)
  },
}

/** Seven types in, seven rows out, in the given order: the picker filters and adds nothing. */
export const FollowsItsInput: Story = {
  args: { ...spies(), types: SEVEN_TYPES },
  play: async () => {
    const items = await openPicker()
    expect(names(items)).toEqual(SEVEN_TYPES.map(typeName))
  },
}

/** A native type is added at once: no dialog, and the picker closes. */
export const NativePickAddsAtOnce: Story = {
  args: spies(),
  play: async ({ args }) => {
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: typeName('anthropic') }))
    await waitFor(() => expect(args.onAddNative).toHaveBeenCalledWith('anthropic'), WAIT)
    expect(args.onAddNative).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)
    expect(args.onOpenChange).toHaveBeenLastCalledWith(false)
    expect(screen.queryByRole('dialog', { name: COPY.title })).toBeNull()
    expect(args.onAddCompatible).not.toHaveBeenCalled()
  },
}

/** Each opening takes one pick, whether the user or a link opened it. */
export const EachOpeningTakesAPick: Story = {
  args: spies(),
  play: async ({ args }) => {
    await waitForTier('desktop', WAIT)
    const anthropic = typeName('anthropic')
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: anthropic }))
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: anthropic }))
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)
    await userEvent.click(screen.getByRole('button', { name: OPEN_FROM_LINK }))
    const row = await screen.findByRole('menuitem', { name: anthropic }, WAIT)
    await waitFor(() => expect(row).toBeVisible(), WAIT)
    await userEvent.click(row)
    await waitFor(() => expect(args.onAddNative).toHaveBeenCalledTimes(3), WAIT)
  },
}

/** OpenAI-compatible asks for its endpoint, refuses anything but an http(s) URL, and trims it. */
export const CompatibleAsksForItsEndpoint: Story = {
  args: spies(),
  play: async ({ args }) => {
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: typeName('openai-compatible') }))
    const dialog = await findEndpointDialog()
    expect(args.onAddNative).not.toHaveBeenCalled()
    const field = within(dialog).getByRole('textbox', { name: COPY.field })
    const add = within(dialog).getByRole('button', { name: COPY.confirm })
    expect(isDisabled(add)).toBe(true)
    expect(within(dialog).queryByText(COPY.invalid)).toBeNull()

    for (const refused of ['ftp://x', 'localhost:11434']) {
      await userEvent.clear(field)
      await userEvent.type(field, refused)
      await waitFor(() => expect(within(dialog).getByText(COPY.invalid)).toBeVisible(), WAIT)
      expect(isDisabled(add)).toBe(true)
      await userEvent.keyboard('{Enter}')
      expect(args.onAddCompatible).not.toHaveBeenCalled()
    }

    await userEvent.clear(field)
    await userEvent.type(field, '  http://localhost:11434/v1 ')
    await waitFor(() => expect(isDisabled(add)).toBe(false), WAIT)
    expect(within(dialog).queryByText(COPY.invalid)).toBeNull()
    await userEvent.click(add)
    await waitFor(() => expect(args.onAddCompatible).toHaveBeenCalledTimes(1), WAIT)
    expect(args.onAddCompatible).toHaveBeenCalledWith('http://localhost:11434/v1')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: COPY.title })).toBeNull(), WAIT)
  },
}

/**
 * The dialog stays up while the add runs, Add pending and the dialog unclosable: a failed add keeps
 * the endpoint typed, and a landed one closes it with focus back on the picker's button.
 */
export const EndpointDialogWaitsForTheAdd: Story = {
  args: spies(),
  play: async ({ args }) => {
    const endpoint = 'http://localhost:11434/v1'
    const settles: ((landed: boolean) => void)[] = []
    ;(args.onAddCompatible as ReturnType<typeof fn>).mockImplementation(
      () => new Promise<boolean>((resolve) => settles.push(resolve)),
    )
    await waitForTier('desktop', WAIT)
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: typeName('openai-compatible') }))
    const dialog = await findEndpointDialog()
    const field = within(dialog).getByRole('textbox', { name: COPY.field })
    const add = within(dialog).getByRole('button', { name: COPY.confirm })
    const cancel = within(dialog).getByRole('button', { name: COPY.cancel })
    await userEvent.type(field, endpoint)
    await waitFor(() => expect(isDisabled(add)).toBe(false), WAIT)

    await userEvent.click(add)
    await waitFor(() => expect(add).toHaveAttribute('aria-busy', 'true'), WAIT)
    // Add blurs as it disables; the dialog takes focus so Tab stays inside.
    await waitFor(() => expect(document.activeElement).toBe(dialog), WAIT)
    await expectFocusHeld(dialog, 300)
    expect(isDisabled(cancel)).toBe(true)
    expect(isDisabled(within(dialog).getByRole('button', { name: t('close') }))).toBe(true)
    // Enter in the field, which no disabled state gates, is the second press.
    await userEvent.click(field)
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Escape}')
    expect(args.onAddCompatible).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)

    settles[0](false)
    await waitFor(() => expect(add).not.toHaveAttribute('aria-busy'), WAIT)
    expect(screen.getByRole('dialog', { name: COPY.title })).toBe(dialog)
    expect(field).toHaveValue(endpoint)
    expect(isDisabled(add)).toBe(false)
    expect(isDisabled(cancel)).toBe(false)

    await userEvent.click(add)
    await waitFor(() => expect(args.onAddCompatible).toHaveBeenCalledTimes(2), WAIT)
    expect(args.onAddCompatible).toHaveBeenLastCalledWith(endpoint)
    settles[1](true)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: COPY.title })).toBeNull(), WAIT)
    await waitFor(
      () => expect(document.activeElement).toBe(screen.getByRole('button', { name: COPY.add })),
      WAIT,
    )
  },
}

/** Cancel closes the dialog with nothing written, even with a valid endpoint typed. */
export const CancelWritesNothing: Story = {
  args: spies(),
  play: async ({ args }) => {
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: typeName('openai-compatible') }))
    const dialog = await findEndpointDialog()
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: COPY.field }),
      'http://localhost:11434/v1',
    )
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: COPY.title })).toBeNull(), WAIT)
    // overlays.md → Close focus: the menu row it opened from is gone, so the picker's trigger.
    await waitFor(
      () => expect(document.activeElement).toBe(screen.getByRole('button', { name: COPY.add })),
      WAIT,
    )
    expect(args.onAddCompatible).not.toHaveBeenCalled()
    expect(args.onAddNative).not.toHaveBeenCalled()
  },
}

/** `open` drives the picker with no press, and drives it again after the user closed it. */
export const OpensFromItsProp: Story = {
  args: { ...spies(), open: true },
  play: async ({ args }) => {
    const anthropic = await screen.findByRole('menuitem', { name: typeName('anthropic') }, WAIT)
    await waitFor(() => expect(anthropic).toBeVisible(), WAIT)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)
    expect(args.onOpenChange).toHaveBeenLastCalledWith(false)

    await userEvent.click(screen.getByRole('button', { name: OPEN_FROM_LINK }))
    await waitFor(
      () => expect(screen.getByRole('menuitem', { name: typeName('anthropic') })).toBeVisible(),
      WAIT,
    )
  },
}

/** Tablet keeps the desktop Popover. */
export const TabletPopover: Story = {
  globals: TABLET,
  args: spies(),
  play: async () => {
    await waitForTier('tablet', WAIT)
    const items = await openPicker()
    expect(inPopover(items[0])).toBe(true)
    expect(names(items)).toEqual(BUILT_PROVIDER_TYPES.map(typeName))
  },
}

/** Phone lists the types in a bottom Sheet; a native pick adds and closes it. */
export const PhoneSheet: Story = {
  globals: PHONE,
  args: spies(),
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const trigger = screen.getByRole('button', { name: COPY.add })
    await userEvent.click(trigger)
    // The bottom Sheet presents a tick after the press (gorhom registers before present()).
    const items = await waitFor(() => screen.getAllByRole('menuitem'), WAIT)
    await waitFor(() => expect(items[0]).toBeVisible(), WAIT)
    expect(inPopover(items[0])).toBe(false)
    expect(names(items)).toEqual(BUILT_PROVIDER_TYPES.map(typeName))

    await userEvent.click(screen.getByRole('menuitem', { name: typeName('anthropic') }))
    await waitFor(() => expect(args.onAddNative).toHaveBeenCalledWith('anthropic'), WAIT)
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'), WAIT)
  },
}

/** Phone: the Sheet's rows go inert through its exit, so a second tap adds nothing. */
export const PhoneSecondTapAddsNothing: Story = {
  globals: PHONE,
  args: spies(),
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const trigger = screen.getByRole('button', { name: COPY.add })
    const anthropic = async () => {
      const row = await waitFor(
        () => screen.getByRole('menuitem', { name: typeName('anthropic') }),
        WAIT,
      )
      await waitFor(() => expect(row).toBeVisible(), WAIT)
      return row
    }
    await userEvent.click(trigger)
    const row = await anthropic()
    await userEvent.click(row)
    // userEvent refuses a target hit-testing can't reach, as a real tap would miss it.
    await expect(userEvent.click(row)).rejects.toThrow(/pointer-events/)
    // The Sheet unmounts its rows as its exit ends: no later tap can land.
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)
    expect(args.onAddNative).toHaveBeenCalledTimes(1)

    await userEvent.click(trigger)
    await userEvent.click(await anthropic())
    await waitFor(() => expect(args.onAddNative).toHaveBeenCalledTimes(2), WAIT)
  },
}

/** Phone: the closing Sheet blocks taps only, so a second Enter on the focused row adds nothing. */
export const PhoneSecondEnterAddsNothing: Story = {
  globals: PHONE,
  args: spies(),
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    await userEvent.click(screen.getByRole('button', { name: COPY.add }))
    const row = await waitFor(
      () => screen.getByRole('menuitem', { name: typeName('anthropic') }),
      WAIT,
    )
    await waitFor(() => expect(row).toBeVisible(), WAIT)
    row.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onAddNative).toHaveBeenCalledTimes(1), WAIT)
    expect(row).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.queryByRole('menuitem')).toBeNull(), WAIT)
    expect(args.onAddNative).toHaveBeenCalledTimes(1)
  },
}

const isEndpointDialog = (element: Element) =>
  element.getAttribute('role') === 'dialog' && (element.textContent ?? '').includes(COPY.title)

/** Phone: the endpoint modal follows the Sheet's exit instead of covering it. */
export const PhoneCompatibleWaitsForTheSheet: Story = {
  globals: PHONE,
  args: spies(),
  play: async ({ args }) => {
    await waitForTier('phone', WAIT)
    const trigger = screen.getByRole('button', { name: COPY.add })
    await userEvent.click(trigger)
    const compatible = await waitFor(
      () => screen.getByRole('menuitem', { name: typeName('openai-compatible') }),
      WAIT,
    )
    await waitFor(() => expect(compatible).toBeVisible(), WAIT)
    // The Sheet unmounts its content as its exit ends, so its row leaving marks the dismissal.
    const order = recordMutationOrder(document.body, {
      removed: compatible,
      isAdded: isEndpointDialog,
    })
    try {
      await userEvent.click(compatible)
      const dialog = await findEndpointDialog()
      expect(within(dialog).getByRole('textbox', { name: COPY.field })).toBeVisible()
    } finally {
      order.stop()
    }
    expect(order.events).toEqual(['removed', 'added'])
    expect(args.onAddNative).not.toHaveBeenCalled()
  },
}

/** The field takes focus when the dialog opens, and the closing picker doesn't take it back. */
export const EndpointFieldKeepsFocus: Story = {
  args: spies(),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await openPicker()
    await userEvent.click(screen.getByRole('menuitem', { name: typeName('openai-compatible') }))
    const dialog = await findEndpointDialog()
    const field = within(dialog).getByRole('textbox', { name: COPY.field })
    await expectFocusHeld(field, 300)
  },
}
