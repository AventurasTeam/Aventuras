import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, screen } from 'storybook/test'

import { CompiledJsxText } from './compiled-jsx-text'

const meta: Meta<typeof CompiledJsxText> = {
  title: 'Dev/CompiledJsxText',
  component: CompiledJsxText,
}

export default meta
type Story = StoryObj<typeof CompiledJsxText>

/** lessons-learned/vite-targets-dont-read-babel-config.md: compiled JSX text keeps its spaces. */
export const KeepsTheSpaceBesideAnExpression: Story = {
  args: { value: 'model' },
  play: async () => {
    // Vitest and the dev server serve modules unminified: a compiled component reads its memo
    // cache, so the story is testing the compiler's output, not plain JSX.
    await expect(String(CompiledJsxText)).toMatch(/\b_c\(\d+\)/)
    await expect(screen.getByTestId('compiled-jsx-text-lead').textContent).toBe('⚠ model')
    await expect(screen.getByTestId('compiled-jsx-text-around').textContent).toBe(
      'Hello model world',
    )
  },
}
