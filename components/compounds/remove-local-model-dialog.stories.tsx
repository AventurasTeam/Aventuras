import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { RemoveLocalModelDialog } from './remove-local-model-dialog'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }

// model-management.md → Removal's copy, with the dialog's own lines.
const COPY = {
  title: 'Remove model',
  confirmBody: 'Remove MiniLM-L6 (lightweight)? This deletes the model file.',
  usedByTwo: 'Stories "The Long Night", "Ash and Ember" use this embedding model.',
  preserved: 'Already-computed embeddings are preserved.',
  defaultLine: "It's also the default embedder for new stories.",
  cancel: 'Cancel',
  confirm: 'Remove',
  refusal:
    'MiniLM-L6 (lightweight) is in use: "The Long Night" is generating. Remove it when that finishes.',
  failure: "Couldn't remove the model: EBUSY: resource busy",
}

const TWO_USERS = [
  { storyId: 's1', title: 'The Long Night' },
  { storyId: 's2', title: 'Ash and Ember' },
]

function findDialog() {
  return screen.findByRole('alertdialog', { name: COPY.title }, WAIT)
}

const meta: Meta<typeof RemoveLocalModelDialog> = {
  title: 'Compounds/RemoveLocalModelDialog',
  component: RemoveLocalModelDialog,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  args: {
    open: true,
    modelLabel: 'MiniLM-L6 (lightweight)',
    users: [],
    isAppDefault: false,
    phase: 'idle',
    message: null,
    onOpenChange: fn(),
    onConfirm: fn(),
  },
}

export default meta
type Story = StoryObj<typeof meta>

/** No story uses the model: the confirm alone. */
export const Unused: Story = {
  play: async ({ args }) => {
    const dialog = await findDialog()
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.confirmBody))
    await expect(dialog).not.toHaveAccessibleDescription(/use this embedding model/)
    await expect(dialog).not.toHaveAccessibleDescription(/default embedder/)
    expect(within(dialog).queryByRole('status')).toBeNull()
    expect(within(dialog).queryByRole('alert')).toBeNull()

    await userEvent.click(within(dialog).getByRole('button', { name: COPY.confirm }))
    await waitFor(() => expect(args.onConfirm).toHaveBeenCalledTimes(1), WAIT)
    // Not a closer: the hook closes the dialog on the remove's result.
    expect(args.onOpenChange).not.toHaveBeenCalled()
  },
}

/** Two stories use the model: the warn-and-confirm names both. */
export const UsedByTwo: Story = {
  args: { users: TWO_USERS },
  play: async () => {
    const dialog = await findDialog()
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.confirmBody))
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.usedByTwo))
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.preserved))
  },
}

/** The users are still being read: `Remove` waits, so the warning can't be skipped. */
export const ReadingUsers: Story = {
  args: { users: null },
  play: async ({ args }) => {
    const dialog = await findDialog()
    const confirm = within(dialog).getByRole('button', { name: COPY.confirm })
    expect(confirm).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(confirm, { pointerEventsCheck: 0 })
    expect(args.onConfirm).not.toHaveBeenCalled()
  },
}

/** The model is the default for new stories (D17). */
export const DefaultLine: Story = {
  args: { isAppDefault: true },
  play: async () => {
    const dialog = await findDialog()
    await expect(dialog).toHaveAccessibleDescription(expect.stringContaining(COPY.defaultLine))
  },
}

/** The remove is running: nothing answers until it settles. */
export const Pending: Story = {
  args: { phase: 'pending' },
  play: async ({ args }) => {
    const dialog = await findDialog()
    const cancel = within(dialog).getByRole('button', { name: COPY.cancel })
    const confirm = within(dialog).getByRole('button', { name: COPY.confirm })
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    for (const button of [cancel, confirm]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      await userEvent.click(button, { pointerEventsCheck: 0 })
    }
    await userEvent.keyboard('{Escape}')
    expect(args.onConfirm).not.toHaveBeenCalled()
    expect(args.onOpenChange).not.toHaveBeenCalled()
    await expect(dialog).toBeInTheDocument()
  },
}

/** The remove was refused: the line shows with the dialog open, and `Remove` re-checks. */
export const Refused: Story = {
  args: { users: [TWO_USERS[0]], phase: 'refused', message: COPY.refusal },
  play: async ({ args }) => {
    const dialog = await findDialog()
    // One user: the singular warn line.
    await expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining('Story "The Long Night" uses this embedding model.'),
    )
    await expect(within(dialog).getByRole('status')).toHaveTextContent(COPY.refusal)
    const confirm = within(dialog).getByRole('button', { name: COPY.confirm })
    expect(confirm).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(confirm)
    await waitFor(() => expect(args.onConfirm).toHaveBeenCalledTimes(1), WAIT)
    expect(args.onOpenChange).not.toHaveBeenCalled()
  },
}

/** The delete failed: the line shows, and both buttons stay live for a retry or Cancel. */
export const Failed: Story = {
  args: { phase: 'failed', message: COPY.failure },
  play: async () => {
    const dialog = await findDialog()
    await expect(within(dialog).getByRole('alert')).toHaveTextContent(COPY.failure)
    for (const name of [COPY.cancel, COPY.confirm]) {
      expect(within(dialog).getByRole('button', { name })).not.toHaveAttribute(
        'aria-disabled',
        'true',
      )
    }
  },
}

export const CancelCloses: Story = {
  play: async ({ args }) => {
    const dialog = await findDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.cancel }))
    await waitFor(() => expect(args.onOpenChange).toHaveBeenCalledWith(false), WAIT)
    expect(args.onConfirm).not.toHaveBeenCalled()
  },
}
