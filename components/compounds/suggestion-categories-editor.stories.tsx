import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { t } from '@/lib/i18n'
import { curatedAccentSwatches } from '@/lib/themes'

import { SuggestionCategoriesEditor, type SuggestionCategory } from './suggestion-categories-editor'
import type { ColorValue } from '../ui/color-picker'

const SWATCHES = curatedAccentSwatches()

const FALLBACK: ColorValue = '#9ca3af'

const SEED: SuggestionCategory[] = [
  {
    id: 'cat-action',
    label: 'Action',
    color: '#ef4444',
    promptHint: 'Move the story forward with a decisive action — fight, flee, intervene.',
    enabled: true,
  },
  {
    id: 'cat-dialogue',
    label: 'Dialogue',
    color: '#3b82f6',
    promptHint: 'Suggest something for the protagonist to say next.',
    enabled: true,
  },
  {
    id: 'cat-introspect',
    label: 'Introspect',
    color: '#8b5cf6',
    promptHint: '',
    enabled: false,
  },
  {
    id: 'cat-observe',
    label: 'Observe',
    color: '#22c55e',
    promptHint: 'Suggest something the protagonist could examine more closely.',
    enabled: true,
  },
]

type DemoProps = {
  initial?: SuggestionCategory[]
  disabled?: boolean
  onRequestDelete?: (id: string) => void
  minRows?: number
}

function Demo({ initial = SEED, disabled, onRequestDelete, minRows }: DemoProps) {
  const [categories, setCategories] = useState<SuggestionCategory[]>(initial)
  return (
    <View className="w-full flex-col gap-3" style={{ minHeight: 480 }}>
      <SuggestionCategoriesEditor
        categories={categories}
        onChange={setCategories}
        swatches={SWATCHES}
        fallbackColor={FALLBACK}
        disabled={disabled}
        onRequestDelete={onRequestDelete}
        minRows={minRows}
      />
    </View>
  )
}

const meta: Meta<typeof SuggestionCategoriesEditor> = {
  title: 'Compounds/SuggestionCategoriesEditor',
  component: SuggestionCategoriesEditor,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <View style={{ width: 720 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof SuggestionCategoriesEditor>

export const Default: Story = { render: () => <Demo /> }

// Validation surfaces: duplicate label (Dialogue x2 + case variant), empty
// label. Inline error appears below the affected row's label input; row
// summary on phone tints danger.
export const ValidationErrors: Story = {
  render: () => (
    <Demo
      initial={[
        ...SEED.slice(0, 2),
        // Duplicate of Dialogue (case-insensitive).
        { ...SEED[1]!, id: 'cat-dialogue-dup', label: 'DIALOGUE' },
        // Empty label.
        { id: 'cat-empty', label: '', color: null, promptHint: '', enabled: true },
      ]}
    />
  ),
}

export const SingleCategory: Story = {
  render: () => <Demo initial={[SEED[0]!]} />,
}

// The floor is the host's rule, so with the default `minRows` the last row is
// still deletable — App Settings treats an empty palette as "not configured".
export const LastRowDeletableByDefault: Story = {
  args: { onRequestDelete: fn() },
  render: (args) => <Demo initial={[SEED[0]!]} onRequestDelete={args.onRequestDelete} />,
  play: async ({ args }) => {
    const target = SEED[0]!
    await userEvent.click(screen.getByTestId(`suggestion-category-delete-${target.id}`))
    await waitFor(() => expect(args.onRequestDelete).toHaveBeenCalledWith(target.id))
  },
}

// Story Settings passes minRows={1}: an empty palette stops emission entirely,
// so the delete is refused at the floor rather than saved and repaired later.
export const MinRowsBlocksLastDelete: Story = {
  args: { onRequestDelete: fn() },
  render: (args) => (
    <Demo initial={[SEED[0]!]} minRows={1} onRequestDelete={args.onRequestDelete} />
  ),
  // Asserts the control is genuinely unclickable, not that its handler no-ops:
  // a gate that only dropped the press would still pass a spy-never-fired check
  // while leaving the button reachable by keyboard.
  play: async () => {
    const target = SEED[0]!
    const deleteButton = screen.getByTestId(`suggestion-category-delete-${target.id}`)
    expect(deleteButton).toBeDisabled()
    expect(deleteButton).toHaveStyle({ pointerEvents: 'none' })
    expect(screen.getByTestId(`suggestion-category-label-${target.id}`)).toBeInTheDocument()
  },
}

// The floor gates only the last row — deleting down *to* it must still work, or
// a palette could never be trimmed.
export const MinRowsAllowsDeleteAboveFloor: Story = {
  args: { onRequestDelete: fn() },
  render: (args) => (
    <Demo initial={SEED.slice(0, 2)} minRows={1} onRequestDelete={args.onRequestDelete} />
  ),
  play: async ({ args }) => {
    const target = SEED[1]!
    await userEvent.click(screen.getByTestId(`suggestion-category-delete-${target.id}`))
    await waitFor(() => expect(args.onRequestDelete).toHaveBeenCalledWith(target.id))
  },
}

export const Empty: Story = {
  render: () => <Demo initial={[]} />,
}

// Disabled when the master `suggestionsEnabled` toggle is off. Whole editor
// dims; rows stay editable shape but inputs are non-editable.
export const Disabled: Story = {
  render: () => <Demo disabled />,
}

// Stress test for the desktop sortable list — 10 categories so the user can
// verify drag-and-drop reordering doesn't choke under longer lists.
export const ManyCategories: Story = {
  render: () => (
    <Demo
      initial={Array.from({ length: 10 }, (_, i) => ({
        id: `cat-${i}`,
        label: `Category ${i + 1}`,
        color: SWATCHES[i % SWATCHES.length]?.color ?? null,
        promptHint: `Hint text for category ${i + 1}.`,
        enabled: i % 3 !== 0,
      }))}
    />
  ),
}

// onRequestDelete routes the delete press to the host instead of removing the
// row — the host owns the confirmation dialog. The row must survive the click;
// a story that only checks the spy fired would still pass if the compound
// removed the row itself.
export const HostOwnedDeleteKeepsRow: Story = {
  args: { onRequestDelete: fn() },
  render: (args) => <Demo onRequestDelete={args.onRequestDelete} />,
  play: async ({ args }) => {
    const target = SEED[0]!
    const deleteButton = screen.getByTestId(`suggestion-category-delete-${target.id}`)
    await userEvent.click(deleteButton)
    await waitFor(() => expect(args.onRequestDelete).toHaveBeenCalledWith(target.id))
    expect(screen.getByTestId(`suggestion-category-label-${target.id}`)).toBeInTheDocument()
  },
}

// Without onRequestDelete, delete falls back to removing the row through onChange.
export const DeleteWithoutHostRemovesRow: Story = {
  render: () => <Demo />,
  play: async () => {
    const target = SEED[0]!
    const deleteButton = screen.getByTestId(`suggestion-category-delete-${target.id}`)
    await userEvent.click(deleteButton)
    await waitFor(() =>
      expect(
        screen.queryByTestId(`suggestion-category-label-${target.id}`),
      ).not.toBeInTheDocument(),
    )
  },
}

const NARROW_PX = 358
const WIDE_PX = 720
const RESIZED = 'resized-box'

function ResizedRow() {
  return (
    <View testID={RESIZED} style={{ width: NARROW_PX }}>
      <Demo initial={[SEED[0]!]} />
    </View>
  )
}

const resizeTo = (width: number) => {
  screen.getByTestId(RESIZED).style.width = `${width}px`
}
const labelInput = () => screen.getByTestId(`suggestion-category-label-${SEED[0]!.id}`)
/** The row's whole picker: the theme's color, the curated ones and the custom one. */
const swatches = () => {
  const found = screen
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-pressed'))
  expect(found).toHaveLength(SWATCHES.length + 2)
  return found
}
/** The swatches' caption, which the stacked row alone has. */
const caption = () => screen.queryByText(t('suggestionCategories.color'))

// A settings tab beside its rail in half a small screen.
export const NarrowRowStacksItsSwatches: Story = {
  render: () => <ResizedRow />,
  play: async () => {
    await waitFor(() => expect(caption()).toBeInTheDocument())

    expect(labelInput().getBoundingClientRect().width).toBeGreaterThanOrEqual(150)
    const deleteButton = screen.getByTestId(`suggestion-category-delete-${SEED[0]!.id}`)
    const { left } = deleteButton.getBoundingClientRect()
    for (const swatch of swatches())
      expect(swatch.getBoundingClientRect().right).toBeLessThanOrEqual(left)
  },
}

// The field being typed in and an open colour popover both live in the row: a second tree for the
// other width would drop them.
export const WidthChangeKeepsTheRow: Story = {
  render: () => <ResizedRow />,
  play: async () => {
    await waitFor(() => expect(caption()).toBeInTheDocument())
    const input = labelInput()
    const [swatch] = swatches()
    await userEvent.type(input, '!')

    resizeTo(WIDE_PX)
    await waitFor(() => expect(caption()).toBeNull())
    expect(labelInput()).toBe(input)
    expect(swatches()[0]).toBe(swatch)
    expect(input).toHaveFocus()
    await userEvent.keyboard('?')
    expect(input).toHaveValue('Action!?')

    // As a settings tab that isn't shown: laid out 0 px wide.
    screen.getByTestId(RESIZED).style.display = 'none'
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(caption()).toBeNull()
    screen.getByTestId(RESIZED).style.display = ''
    input.focus()

    resizeTo(NARROW_PX)
    await waitFor(() => expect(caption()).toBeInTheDocument())
    expect(labelInput()).toBe(input)
    expect(swatches()[0]).toBe(swatch)
    expect(input).toHaveFocus()
  },
}
