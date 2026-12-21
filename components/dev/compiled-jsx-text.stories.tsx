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
    // Proves the story runs the compiler's output, not plain JSX: a compiled component reads its
    // memo cache through `_c(n)`. A production build may rename `_c`, so it asserts only outside one.
    if (process.env.NODE_ENV !== 'production')
      await expect(String(CompiledJsxText)).toMatch(/\b_c\(\d+\)/)
    await expect(screen.getByTestId('compiled-jsx-text-lead').textContent).toBe('⚠ model')
    await expect(screen.getByTestId('compiled-jsx-text-around').textContent).toBe(
      'Hello model world',
    )
  },
}
