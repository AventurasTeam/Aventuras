// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProfilesPanel } from './profiles-panel'
import type { ProvidersPanelProps } from './providers-panel'
import type { StoryDefaultsMemoryPanelProps } from './story-defaults-memory-panel'
import {
  APP_SETTINGS_PANELS,
  renderAppSettingsPanel,
  type AppSettingsPanelData,
} from './tab-panels'
import { APP_SETTINGS_RAIL_TAB_IDS, type AppSettingsRailTabId } from './tabs'

// The unit project can't load the panels' real chrome; each stub names the body the map chose.
vi.mock('./providers-panel', () => ({
  ProvidersPanel: ({ linkRequest, active }: ProvidersPanelProps) => (
    <p data-testid="panel">{`providers ${linkRequest.seq} ${active ? 'shown' : 'hidden'}`}</p>
  ),
}))
vi.mock('./profiles-panel', () => ({
  ProfilesPanel: ({ linkRequest, active, requestTab }: Parameters<typeof ProfilesPanel>[0]) => (
    <button type="button" data-testid="panel" onClick={() => requestTab('providers')}>
      {`profiles ${linkRequest.seq} ${active ? 'shown' : 'hidden'}`}
    </button>
  ),
}))
vi.mock('./story-defaults-composer-panel', () => ({
  StoryDefaultsComposerPanel: () => <p data-testid="panel">story defaults composer</p>,
}))
vi.mock('./story-defaults-memory-panel', () => ({
  StoryDefaultsMemoryPanel: ({
    linkRequest,
    active,
    requestTab,
  }: StoryDefaultsMemoryPanelProps) => (
    <button
      type="button"
      data-testid="panel"
      data-landing={`${linkRequest.seq} ${active ? 'shown' : 'hidden'}`}
      onClick={() => requestTab('embedding-models')}
    >
      story defaults memory
    </button>
  ),
}))
vi.mock('./panels/about-tab-panel', () => ({
  AboutTabPanel: () => <p data-testid="panel">about</p>,
}))
vi.mock('./panels/appearance-tab-panel', () => ({
  AppearanceTabPanel: () => <p data-testid="panel">appearance</p>,
}))
vi.mock('./panels/language-tab-panel', () => ({
  LanguageTabPanel: () => <p data-testid="panel">language</p>,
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

const BODY: Record<AppSettingsRailTabId, string> = {
  providers: 'providers 3 shown',
  profiles: 'profiles 3 hidden',
  'embedding-models': 'embedding models',
  memory: 'story defaults memory',
  composer: 'story defaults composer',
  appearance: 'appearance',
  language: 'language',
  data: 'data',
  about: 'about',
  diagnostics: 'diagnostics',
}

function data(overrides: Partial<AppSettingsPanelData> = {}): AppSettingsPanelData {
  return {
    requestTab: vi.fn(),
    activeTab: 'providers',
    linkRequest: { seq: 3, link: { tab: 'providers', request: { kind: 'add-provider' } } },
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
})

describe('APP_SETTINGS_PANELS', () => {
  it('maps every rail tab and nothing else', () => {
    expect(Object.keys(APP_SETTINGS_PANELS).sort()).toEqual([...APP_SETTINGS_RAIL_TAB_IDS].sort())
  })

  it.each([...APP_SETTINGS_RAIL_TAB_IDS])('renders the %s tab body', (id) => {
    render(renderAppSettingsPanel(id, data()))
    expect(screen.getByTestId('panel').textContent).toBe(BODY[id])
  })

  it.each([
    ['providers', 'shown'],
    ['profiles', 'hidden'],
    [null, 'hidden'],
  ] as [AppSettingsRailTabId | null, string][])(
    'passes the link request to the Providers panel, read as active tab %s: %s',
    (activeTab, shown) => {
      const linkRequest = {
        seq: 7,
        link: { tab: 'profiles', request: null },
      } as const
      render(renderAppSettingsPanel('providers', data({ activeTab, linkRequest })))
      expect(screen.getByTestId('panel').textContent).toBe(`providers 7 ${shown}`)
    },
  )

  it.each([
    ['profiles', 'shown'],
    ['providers', 'hidden'],
    [null, 'hidden'],
  ] as [AppSettingsRailTabId | null, string][])(
    'passes the link request to the Profiles panel, read as active tab %s: %s',
    (activeTab, shown) => {
      const linkRequest = { seq: 7, link: { tab: 'profiles', request: null } } as const
      render(renderAppSettingsPanel('profiles', data({ activeTab, linkRequest })))
      expect(screen.getByTestId('panel').textContent).toBe(`profiles 7 ${shown}`)
    },
  )

  it.each([
    ['memory', 'shown'],
    ['providers', 'hidden'],
    [null, 'hidden'],
  ] as [AppSettingsRailTabId | null, string][])(
    'passes the link request to the Memory panel, read as active tab %s: %s',
    (activeTab, shown) => {
      const linkRequest = { seq: 7, link: { tab: 'memory', request: null } } as const
      render(renderAppSettingsPanel('memory', data({ activeTab, linkRequest })))
      expect(screen.getByTestId('panel').dataset.landing).toBe(`7 ${shown}`)
    },
  )

  it("routes the Profiles panel's tab change through requestTab", () => {
    const requestTab = vi.fn()
    render(renderAppSettingsPanel('profiles', data({ requestTab })))
    fireEvent.click(screen.getByTestId('panel'))
    expect(requestTab).toHaveBeenCalledTimes(1)
    expect(requestTab).toHaveBeenCalledWith('providers')
  })

  it("routes Memory's Manage to Embedding models through requestTab", () => {
    const requestTab = vi.fn()
    render(renderAppSettingsPanel('memory', data({ requestTab })))
    fireEvent.click(screen.getByTestId('panel'))
    expect(requestTab).toHaveBeenCalledTimes(1)
    expect(requestTab).toHaveBeenCalledWith('embedding-models')
  })
})
