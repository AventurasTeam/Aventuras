// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DiagnosticsSettingsPanelProps } from '@/components/compounds/diagnostics-settings-panel'
import { storiesDb } from '@/components/diagnostics/stories/stories-db'
import { AppSettingsStaleStoreError } from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  db,
  runInTransaction,
  STORY_SETTINGS_DEFAULTS,
  storyDefinitionSchema,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import {
  currentStoryStore,
  hydrateAppSettings,
  rehydrateStories,
  resetAllStores,
} from '@/lib/stores'
import { toast } from '@/lib/toast'

import { DiagnosticsTabPanel } from './diagnostics-tab-panel'

const writes = vi.hoisted(() => ({
  setDiagnosticsEnabled: vi.fn(),
  setDebugLevelEnabled: vi.fn(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...writes,
}))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

// The real one reads @react-navigation/native, which the unit bundler can't parse.
const surfaceNavigate = vi.hoisted(() => vi.fn<(path: string) => void>())
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => surfaceNavigate }))

vi.mock('@/lib/stores', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  rehydrateStories: vi.fn<typeof rehydrateStories>(async () => true),
}))

// The panel calls the spy above; rows reach the store through the real one, its only way in.
let fillStories: typeof rehydrateStories
beforeAll(async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@/lib/stores')
  fillStories = actual.rehydrateStories as typeof rehydrateStories
})
const seedStories = (rows: Parameters<typeof storiesDb>[0]) => fillStories(storiesDb(rows))

// The unit project can't load the panel's or button's chrome; stubs show what the tab passes and
// fire each switch.
vi.mock('@/components/compounds/diagnostics-settings-panel', () => ({
  DiagnosticsSettingsPanel: (props: DiagnosticsSettingsPanelProps) => (
    <div
      data-testid="panel"
      data-enabled={String(props.enabled)}
      data-forced-on={String(props.forcedOn)}
      data-debug-enabled={String(props.debugEnabled)}
    >
      <span role="switch" aria-checked={props.enabled} onClick={() => props.onToggleEnabled(false)}>
        enabled
      </span>
      <span
        role="switch"
        aria-checked={props.debugEnabled}
        onClick={() => props.onToggleDebug(false)}
      >
        debug
      </span>
      {props.probeStory == null ? null : (
        <span role="link" onClick={props.probeStory.onOpen}>
          {props.probeStory.title}
        </span>
      )}
    </div>
  ),
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))

async function seedStored(enabled: boolean) {
  expect(
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled, debug_level_enabled: true },
    })),
  ).toEqual({ status: 'ok' })
}

beforeEach(() => {
  surfaceNavigate.mockClear()
  vi.mocked(rehydrateStories).mockClear()
  for (const write of Object.values(writes)) {
    write.mockReset()
    write.mockResolvedValue(undefined)
  }
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.warning).mockClear()
  vi.spyOn(logger, 'error').mockImplementation(() => {})
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetAllStores()
})

const SWITCHES = [
  ['enabled', 'setDiagnosticsEnabled', 'enabled'],
  ['debug', 'setDebugLevelEnabled', 'debug_level_enabled'],
] as const

describe('DiagnosticsTabPanel', () => {
  it('in a dev build passes the stored flag off with forcedOn, and shows Dev routes', async () => {
    vi.stubGlobal('__DEV__', true)
    await seedStored(false)
    render(<DiagnosticsTabPanel activeTab="diagnostics" />)
    const panel = screen.getByTestId('panel')
    expect(panel.getAttribute('data-enabled')).toBe('false')
    expect(panel.getAttribute('data-forced-on')).toBe('true')
    expect(panel.getAttribute('data-debug-enabled')).toBe('true')
    expect(
      screen.queryByRole('button', { name: t('settings:diagnostics.devRoutes') }),
    ).not.toBeNull()
  })

  it('outside a dev build passes the stored flag unforced, with no Dev routes', async () => {
    vi.stubGlobal('__DEV__', false)
    await seedStored(true)
    render(<DiagnosticsTabPanel activeTab="diagnostics" />)
    const panel = screen.getByTestId('panel')
    expect(panel.getAttribute('data-enabled')).toBe('true')
    expect(panel.getAttribute('data-forced-on')).toBe('false')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('writes each switch through its setter on the app database', async () => {
    vi.stubGlobal('__DEV__', false)
    await seedStored(true)
    render(<DiagnosticsTabPanel activeTab="diagnostics" />)
    fireEvent.click(screen.getByRole('switch', { name: 'enabled' }))
    fireEvent.click(screen.getByRole('switch', { name: 'debug' }))
    await act(async () => {})
    const ctx = { db, runInTransaction }
    expect(writes.setDiagnosticsEnabled).toHaveBeenCalledExactlyOnceWith(false, ctx)
    expect(writes.setDebugLevelEnabled).toHaveBeenCalledExactlyOnceWith(false, ctx)
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it.each(SWITCHES)(
    'logs a failed %s write with its key and value, and toasts',
    async (name, setter, key) => {
      vi.stubGlobal('__DEV__', false)
      writes[setter].mockRejectedValue(new Error('database is locked'))
      await seedStored(true)
      render(<DiagnosticsTabPanel activeTab="diagnostics" />)
      fireEvent.click(screen.getByRole('switch', { name }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
      expect(toast.error).toHaveBeenCalledWith(t('settings:diagnostics.writeFailed'))
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        'action_layer.diagnostics_write_failed',
        {
          key,
          value: false,
          error: 'database is locked',
        },
      )
      expect(toast.warning).not.toHaveBeenCalled()
    },
  )

  // The write landed (C2), so the tab says it saved, never that it failed.
  it.each(SWITCHES)(
    'shows the stale warning when the %s write lands but the store is not re-read',
    async (name, setter, key) => {
      vi.stubGlobal('__DEV__', false)
      writes[setter].mockRejectedValue(new AppSettingsStaleStoreError())
      await seedStored(true)
      render(<DiagnosticsTabPanel activeTab="diagnostics" />)
      fireEvent.click(screen.getByRole('switch', { name }))
      await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1))
      expect(toast.warning).toHaveBeenCalledWith(t('settings:save.stale'))
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith('action_layer.diagnostics_write_stale', {
        key,
        value: false,
      })
      expect(toast.error).not.toHaveBeenCalled()
      expect(logger.error).not.toHaveBeenCalled()
    },
  )
})

describe("DiagnosticsTabPanel's link to a story", () => {
  const TOWER = { id: 'story_tower', title: 'The Tower of Aria', lastOpenedAt: 100 }
  const HARBOR = { id: 'story_harbor', title: 'The Harbor at Dusk', lastOpenedAt: 200 }
  const show = () => render(<DiagnosticsTabPanel activeTab="diagnostics" />)

  function openStory(storyId: string) {
    currentStoryStore.set({
      storyId,
      branchId: 'br_1',
      definition: storyDefinitionSchema.parse({
        mode: 'adventure',
        narration: 'second',
        genre: { label: 'Fantasy', promptBody: '' },
        tone: { label: 'Wry', promptBody: '' },
        setting: '',
        calendarSystemId: 'gregorian',
        worldTimeOrigin: { year: 0 },
      }),
      settings: STORY_SETTINGS_DEFAULTS,
    })
  }

  // The master gate is off throughout: the link doesn't wait for it.
  beforeEach(async () => {
    vi.stubGlobal('__DEV__', false)
    await seedStored(false)
  })

  it('reads the stories once its tab is shown, and not before', () => {
    const view = render(<DiagnosticsTabPanel activeTab="about" />)
    view.rerender(<DiagnosticsTabPanel activeTab={null} />)
    expect(rehydrateStories).not.toHaveBeenCalled()
    view.rerender(<DiagnosticsTabPanel activeTab="diagnostics" />)
    expect(rehydrateStories).toHaveBeenCalledExactlyOnceWith(db)
  })

  it('has none until the stories are read, then names one', async () => {
    show()
    expect(screen.queryByRole('link')).toBeNull()
    await act(async () => {
      await seedStories([TOWER])
    })
    expect(screen.getByRole('link').textContent).toBe(TOWER.title)
  })

  it('names the most recently opened story, and a press opens its Memory tab', async () => {
    await seedStories([TOWER, HARBOR])
    show()
    expect(screen.getByRole('link').textContent).toBe(HARBOR.title)
    fireEvent.click(screen.getByRole('link'))
    expect(surfaceNavigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_harbor?tab=memory',
    )
  })

  it('names the open story over one opened later', async () => {
    await seedStories([TOWER, HARBOR])
    openStory(TOWER.id)
    show()
    expect(screen.getByRole('link').textContent).toBe(TOWER.title)
    fireEvent.click(screen.getByRole('link'))
    expect(surfaceNavigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_tower?tab=memory',
    )
  })

  it.each(['', '   '])('reads a blank title (%j) as untitled, and opens it', async (title) => {
    await seedStories([{ ...TOWER, title }])
    show()
    expect(screen.getByRole('link').textContent).toBe(t('settings:embedding.remove.untitled'))
    fireEvent.click(screen.getByRole('link'))
    expect(surfaceNavigate).toHaveBeenCalledExactlyOnceWith(
      '/story-settings/story_tower?tab=memory',
    )
  })
})
