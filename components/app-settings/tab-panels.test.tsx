// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProvidersPanelProps } from './providers-panel'
import {
  APP_SETTINGS_PANELS,
  renderAppSettingsPanel,
  type AppSettingsPanelData,
} from './tab-panels'
import { APP_SETTINGS_RAIL_TAB_IDS, type AppSettingsRailTabId } from './tabs'

// The unit project can't load the panels' real chrome; each stub names the body the map chose.
vi.mock('./providers-panel', () => ({
  ProvidersPanel: ({ addProviderRequest }: ProvidersPanelProps) => (
    <p data-testid="panel">{`providers ${addProviderRequest}`}</p>
  ),
}))
vi.mock('./panels/profiles-tab-panel', () => ({
  ProfilesTabPanel: () => <p data-testid="panel">profiles</p>,
}))
vi.mock('./panels/about-tab-panel', () => ({
  AboutTabPanel: () => <p data-testid="panel">about</p>,
}))
vi.mock('./panels/appearance-tab-panel', () => ({
  AppearanceTabPanel: () => <p data-testid="panel">appearance</p>,
}))
vi.mock('./panels/coming-soon-panel', () => ({
  ComingSoonPanel: () => <p data-testid="panel">coming soon</p>,
}))
vi.mock('./panels/data-tab-panel', () => ({
  DataTabPanel: () => <p data-testid="panel">data</p>,
}))
vi.mock('./panels/diagnostics-tab-panel', () => ({
  DiagnosticsTabPanel: () => <p data-testid="panel">diagnostics</p>,
}))
vi.mock('@/components/compounds/embedding-models-panel', () => ({
  EmbeddingModelsPanel: () => <p data-testid="panel">embedding models</p>,
}))
vi.mock('@/components/compounds/embedder-default-card', () => ({
  EmbedderDefaultCard: ({ onManage }: { onManage?: () => void }) => (
    <button type="button" data-testid="panel" onClick={onManage}>
      embedder default
    </button>
  ),
}))

const BODY: Record<AppSettingsRailTabId, string> = {
  providers: 'providers 3',
  profiles: 'profiles',
  'embedding-models': 'embedding models',
  memory: 'embedder default',
  appearance: 'appearance',
  language: 'coming soon',
  data: 'data',
  about: 'about',
  diagnostics: 'diagnostics',
}

function data(overrides: Partial<AppSettingsPanelData> = {}): AppSettingsPanelData {
  return { requestTab: vi.fn(), addProviderRequest: 3, ...overrides }
}

afterEach(() => {
  cleanup()
})

describe('APP_SETTINGS_PANELS', () => {
  it('maps every rail tab and nothing else', () => {
    expect(Object.keys(APP_SETTINGS_PANELS).sort()).toEqual([...APP_SETTINGS_RAIL_TAB_IDS].sort())
    expect(Object.keys(APP_SETTINGS_PANELS)).not.toContain('composer')
  })

  it.each([...APP_SETTINGS_RAIL_TAB_IDS])('renders the %s tab body', (id) => {
    render(renderAppSettingsPanel(id, data()))
    expect(screen.getByTestId('panel').textContent).toBe(BODY[id])
  })

  it('passes the add request to the Providers panel', () => {
    render(renderAppSettingsPanel('providers', data({ addProviderRequest: 7 })))
    expect(screen.getByTestId('panel').textContent).toBe('providers 7')
  })

  it("routes Memory's Manage to Embedding models through requestTab", () => {
    const requestTab = vi.fn()
    render(renderAppSettingsPanel('memory', data({ requestTab })))
    fireEvent.click(screen.getByTestId('panel'))
    expect(requestTab).toHaveBeenCalledTimes(1)
    expect(requestTab).toHaveBeenCalledWith('embedding-models')
  })
})
