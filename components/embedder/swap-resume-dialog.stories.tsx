import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { t } from '@/lib/i18n'

import { SwapResumeDialog, type SwapResumeDialogProps } from './swap-resume-dialog'

const meta: Meta<typeof SwapResumeDialog> = {
  title: 'Compounds/Embedder/SwapResumeDialog',
  component: SwapResumeDialog,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
}

export default meta
type Story = StoryObj<typeof meta>

const baseArgs: SwapResumeDialogProps = {
  open: true,
  targetModelName: 'BGE-small-en-v1.5',
  preflight: { status: 'resolvable' },
  lastError: null,
  onResume: fn(),
  onCancelSwap: fn(),
  onLater: fn(),
}

export const Open: Story = {
  args: { ...baseArgs },
}

export const ResumeFires: Story = {
  args: { ...baseArgs, onResume: fn() },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.resume') }))
    await waitFor(() => expect(args.onResume).toHaveBeenCalledTimes(1))
    expect(args.onCancelSwap).not.toHaveBeenCalled()
    expect(args.onLater).not.toHaveBeenCalled()
  },
}

export const CancelSwapFires: Story = {
  args: { ...baseArgs, onCancelSwap: fn() },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.cancelSwap') }))
    await waitFor(() => expect(args.onCancelSwap).toHaveBeenCalledTimes(1))
    expect(args.onResume).not.toHaveBeenCalled()
    expect(args.onLater).not.toHaveBeenCalled()
  },
}

export const LaterFires: Story = {
  args: { ...baseArgs, onLater: fn() },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.resumeLater') }))
    await waitFor(() => expect(args.onLater).toHaveBeenCalledTimes(1))
    // Deferring must not decide the swap either way — the marker survives, and
    // the reader's pill keeps reporting it.
    expect(args.onResume).not.toHaveBeenCalled()
    expect(args.onCancelSwap).not.toHaveBeenCalled()
  },
}

export const EscapeDefers: Story = {
  args: { ...baseArgs, onLater: fn() },
  play: async ({ args }) => {
    await screen.findByRole('button', { name: t('storySettings:swap.resume') })
    await userEvent.keyboard('{Escape}')
    // Escape routes to Later rather than being swallowed: a modal whose only
    // exits can both fail is a trap, and deferring decides nothing.
    await waitFor(() => expect(args.onLater).toHaveBeenCalledTimes(1))
    expect(args.onResume).not.toHaveBeenCalled()
    expect(args.onCancelSwap).not.toHaveBeenCalled()
  },
}

// Neither exit may wait on the check (retrieval.md → Model swap UX → Crash recovery).
function expectExitsEnabled(): void {
  expect(
    screen.getByRole('button', { name: t('storySettings:swap.cancelSwap') }),
  ).not.toBeDisabled()
  expect(
    screen.getByRole('button', { name: t('storySettings:swap.resumeLater') }),
  ).not.toBeDisabled()
}

export const Checking: Story = {
  args: { ...baseArgs, preflight: { status: 'checking' } },
  play: async () => {
    expect(await screen.findByText(t('storySettings:swap.preflight.checking'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('storySettings:swap.resume') })).toBeDisabled()
    expectExitsEnabled()
  },
}

export const UnresolvableTarget: Story = {
  args: {
    ...baseArgs,
    preflight: {
      status: 'unresolvable',
      reason: 'model-files-missing',
      missingFiles: ['tokenizer.json'],
      corruptMeta: false,
    },
    lastError: 'provider down',
  },
  play: async () => {
    expect(
      await screen.findByText(
        t('storySettings:swap.preflight.reason.model-files-missing', { files: 'tokenizer.json' }),
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('storySettings:swap.resume') })).toBeDisabled()
    // A definitive pre-flight failure outranks an older runtime error.
    expect(
      screen.queryByText(t('storySettings:swap.preflight.lastError', { message: 'provider down' })),
    ).not.toBeInTheDocument()
    expectExitsEnabled()
  },
}

export const RemovedProvider: Story = {
  args: { ...baseArgs, preflight: { status: 'unresolvable', reason: 'no-provider' } },
  play: async () => {
    expect(
      await screen.findByText(t('storySettings:swap.preflight.reason.no-provider')),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t('storySettings:swap.resume') })).toBeDisabled()
    expectExitsEnabled()
  },
}

export const LastError: Story = {
  args: { ...baseArgs, lastError: 'provider down', onResume: fn() },
  play: async ({ args }) => {
    expect(
      await screen.findByText(
        t('storySettings:swap.preflight.lastError', { message: 'provider down' }),
      ),
    ).toBeInTheDocument()
    expectExitsEnabled()
    // A resolvable target keeps Resume live for the retry.
    await userEvent.click(screen.getByRole('button', { name: t('storySettings:swap.resume') }))
    await waitFor(() => expect(args.onResume).toHaveBeenCalledTimes(1))
  },
}
