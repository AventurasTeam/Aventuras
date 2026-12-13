import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import type { ReaderFontScale } from '@/lib/db'
import type { DensitySetting } from '@/lib/density'
import { t } from '@/lib/i18n'
import { ThemeProvider, themes } from '@/lib/themes'

import {
  AppearanceSettingsPanel,
  type AppearanceSettingsPanelProps,
} from './appearance-settings-panel'

// Literals, not registry or palette reads: the expectation isn't the constant the panel renders.
const GREEN = '#16a34a'
const CURATED_HEXES = ['#dc2626', '#ea580c', '#16a34a', '#0d9488', '#2563eb', '#4f46e5', '#db2777']
const DEFAULT_LIGHT_ACCENT_RGB = 'rgb(37, 99, 235)'
// Its better foreground, white, reaches only 4.48:1: one of the few colors no accent-fg lifts to 4.5.
const LOW_CONTRAST_HEX = '#777777'

/** Local state stands in for the store: each change updates it and reaches the story's spy. */
function StatefulPanel(props: AppearanceSettingsPanelProps) {
  const [themeId, setThemeId] = useState(props.themeId)
  const [density, setDensity] = useState<DensitySetting>(props.density)
  const [readerFontScale, setReaderFontScale] = useState<ReaderFontScale>(props.readerFontScale)
  const [accentOverride, setAccentOverride] = useState<string | null>(props.accentOverride)
  const [showJumpToBottom, setShowJumpToBottom] = useState(props.showJumpToBottom)
  // A registry id is in effect as stored; anything else stands for 'system', resolved to the args' id.
  const activeThemeId = themes.some((theme) => theme.id === themeId) ? themeId : props.activeThemeId
  return (
    <AppearanceSettingsPanel
      themeId={themeId}
      activeThemeId={activeThemeId}
      density={density}
      readerFontScale={readerFontScale}
      accentOverride={accentOverride}
      showJumpToBottom={showJumpToBottom}
      onThemeChange={(next) => {
        setThemeId(next)
        props.onThemeChange(next)
      }}
      onDensityChange={(next) => {
        setDensity(next)
        props.onDensityChange(next)
      }}
      onReaderFontScaleChange={(next) => {
        setReaderFontScale(next)
        props.onReaderFontScaleChange(next)
      }}
      onAccentChange={(next) => {
        setAccentOverride(next)
        props.onAccentChange(next)
      }}
      onShowJumpToBottomChange={(next) => {
        setShowJumpToBottom(next)
        props.onShowJumpToBottomChange(next)
      }}
    />
  )
}

// Fresh spies per story, so one story's calls never satisfy another's assertion.
function panelArgs(
  overrides: Partial<AppearanceSettingsPanelProps> = {},
): AppearanceSettingsPanelProps {
  return {
    themeId: 'default-light',
    activeThemeId: 'default-light',
    density: 'default',
    readerFontScale: 'md',
    accentOverride: null,
    showJumpToBottom: true,
    onThemeChange: fn(),
    onDensityChange: fn(),
    onReaderFontScaleChange: fn(),
    onAccentChange: fn(),
    onShowJumpToBottomChange: fn(),
    ...overrides,
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The warning's copy with any one-decimal ratio, so its absence isn't checked against one value.
function lowContrastCopy(): RegExp {
  const sentinel = '__ratio__'
  const [before, after] = t('settings:appearance.accent.lowContrast', { ratio: sentinel }).split(
    sentinel,
  )
  return new RegExp(`^${escapeRegExp(before)}\\d+\\.\\d${escapeRegExp(after)}$`)
}

async function pickTheme(name: string) {
  await userEvent.click(screen.getByRole('button', { name: t('settings:appearance.theme.label') }))
  await userEvent.click(await screen.findByRole('option', { name }))
  await waitFor(() => expect(screen.queryByRole('option')).toBeNull())
}

const themeAccentLabel = () => t('settings:appearance.accent.useThemeAccent')

const meta: Meta<typeof AppearanceSettingsPanel> = {
  title: 'Compounds/AppearanceSettingsPanel',
  component: AppearanceSettingsPanel,
  parameters: { layout: 'centered' },
  // Wider than FormRow's 640 px stacking point, so its first-frame guess and its measure agree.
  decorators: [
    (Story) => (
      <View style={{ width: 720 }}>
        <Story />
      </View>
    ),
  ],
  render: (args) => <StatefulPanel {...args} />,
}

export default meta
type Story = StoryObj<typeof AppearanceSettingsPanel>

/** Theme, Density, Reader font size, the accent override, then the jump-to-bottom switch. */
export const ControlOrder: Story = {
  args: panelArgs(),
  play: async () => {
    const first = await screen.findByText(t('settings:appearance.theme.label'))
    const labels = [
      first,
      screen.getByText(t('settings:appearance.density.label')),
      screen.getByText(t('settings:appearance.fontSize.label')),
      screen.getByText(t('settings:appearance.accent.label')),
      screen.getByText(t('settings:appearance.jumpToBottom.label')),
    ]
    for (let i = 1; i < labels.length; i++) {
      expect(
        labels[i - 1].compareDocumentPosition(labels[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.toBe(0)
    }
  },
}

/** Default Light is accent-overridable: the row shows the palette, the override selected, and a
 * fallback swatch in the registry's authored accent. The app's provider carries the override, so
 * this one does too: a swatch read from the effective theme would paint green. */
export const AccentRowOnDefaultLight: Story = {
  args: panelArgs({ accentOverride: GREEN }),
  decorators: [
    (Story) => (
      <ThemeProvider themeId="default-light" accentOverride={GREEN}>
        <Story />
      </ThemeProvider>
    ),
  ],
  play: async () => {
    const fallback = await screen.findByRole('button', { name: themeAccentLabel() })
    expect(getComputedStyle(fallback).backgroundColor).toBe(DEFAULT_LIGHT_ACCENT_RGB)
    expect(fallback).toHaveAttribute('aria-pressed', 'false')
    for (const hex of CURATED_HEXES) {
      expect(screen.getByRole('button', { name: hex })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: GREEN })).toHaveAttribute('aria-pressed', 'true')
  },
}

/** Parchment's accent is part of the theme: no row, though an override is stored. */
export const AccentRowHiddenOnParchment: Story = {
  args: panelArgs({ themeId: 'parchment', activeThemeId: 'parchment', accentOverride: GREEN }),
  play: async () => {
    await screen.findByText(t('settings:appearance.fontSize.label'))
    expect(screen.queryByRole('button', { name: themeAccentLabel() })).toBeNull()
    expect(screen.queryByRole('button', { name: GREEN })).toBeNull()
  },
}

/** A stored 'system' shows System in the picker, and the row follows the theme it resolved to. */
export const AccentRowFollowsResolvedSystemTheme: Story = {
  args: panelArgs({ themeId: 'system', activeThemeId: 'default-dark' }),
  play: async () => {
    expect(
      await screen.findByRole('button', { name: t('settings:appearance.theme.label') }),
    ).toHaveTextContent(t('settings:themes.system'))
    expect(screen.getByRole('button', { name: themeAccentLabel() })).toBeInTheDocument()
  },
}

/** A stored value that isn't a hex shows the theme accent selected, as the app applies it. */
export const MalformedOverrideShowsThemeAccent: Story = {
  args: panelArgs({ accentOverride: 'chartreuse' }),
  play: async () => {
    const fallback = await screen.findByRole('button', { name: themeAccentLabel() })
    expect(fallback).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: t('colorPicker.pickCustomColor') }),
    ).toBeInTheDocument()
  },
}

/** A custom hex whose better foreground stays under 4.5:1 warns, and Apply still sets it. */
export const CustomLowContrastWarns: Story = {
  args: panelArgs(),
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole('button', { name: t('colorPicker.pickCustomColor') }),
    )
    const input = await screen.findByLabelText(t('colorPicker.hexColor'))
    // The editor opens on its default hex, which reads fine.
    expect(screen.queryByText(lowContrastCopy())).toBeNull()
    await userEvent.clear(input)
    await userEvent.type(input, LOW_CONTRAST_HEX)
    expect(await screen.findByText(lowContrastCopy())).toBeInTheDocument()
    expect(
      screen.getByText(t('settings:appearance.accent.lowContrast', { ratio: '4.4' })),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: t('colorPicker.apply') }))
    await waitFor(() => expect(args.onAccentChange).toHaveBeenCalledWith(LOW_CONTRAST_HEX))
  },
}

/** The font size is a four-option segment: S to XL on one line, writing the pick. */
export const FontSizeSegment: Story = {
  args: panelArgs(),
  play: async ({ args }) => {
    const group = await screen.findByRole('radiogroup', {
      name: t('settings:appearance.fontSize.label'),
    })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((radio) => radio.textContent)).toEqual([
      t('settings:appearance.fontSize.sm'),
      t('settings:appearance.fontSize.md'),
      t('settings:appearance.fontSize.lg'),
      t('settings:appearance.fontSize.xl'),
    ])
    // A radio-mode list stacks its options; a segment sets them on one line.
    expect(new Set(radios.map((radio) => Math.round(radio.getBoundingClientRect().top))).size).toBe(
      1,
    )
    const md = within(group).getByRole('radio', { name: t('settings:appearance.fontSize.md') })
    expect(md).toHaveAttribute('aria-checked', 'true')
    const xl = within(group).getByRole('radio', { name: t('settings:appearance.fontSize.xl') })
    await userEvent.click(xl)
    await waitFor(() => expect(args.onReaderFontScaleChange).toHaveBeenCalledWith('xl'))
    await waitFor(() => expect(xl).toHaveAttribute('aria-checked', 'true'))
  },
}

/** The jump-to-bottom switch writes its value. */
export const JumpToBottomSwitch: Story = {
  args: panelArgs(),
  play: async ({ args }) => {
    const toggle = await screen.findByRole('switch', {
      name: t('settings:appearance.jumpToBottom.label'),
    })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(toggle)
    await waitFor(() => expect(args.onShowJumpToBottomChange).toHaveBeenCalledWith(false))
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
  },
}

/** Switching to Parchment hides the row and keeps the override; back on Default Light the row
 * returns with that swatch selected, and nothing cleared it on the way. */
export const AccentDormantAcrossThemeSwitch: Story = {
  args: panelArgs({ accentOverride: GREEN }),
  play: async ({ args }) => {
    expect(await screen.findByRole('button', { name: GREEN })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await pickTheme(t('settings:themes.parchment'))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: themeAccentLabel() })).toBeNull(),
    )
    expect(args.onThemeChange).toHaveBeenLastCalledWith('parchment')

    await pickTheme(t('settings:themes.defaultLight'))
    expect(await screen.findByRole('button', { name: GREEN })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: themeAccentLabel() })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(args.onThemeChange).toHaveBeenLastCalledWith('default-light')
    expect(args.onAccentChange).not.toHaveBeenCalled()
  },
}
