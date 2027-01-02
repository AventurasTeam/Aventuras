import { readFileSync } from 'node:fs'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { getName, getVersion } from '@tauri-apps/api/app'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { httpFetch } from '#lib/services/http/index.ts'
import { updaterService } from './updater.ts'

vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/app', () => ({
  getName: vi.fn(),
  getVersion: vi.fn(),
  getBundleType: vi.fn(async () => 'nsis'),
}))
vi.mock('#lib/services/http/index.ts', () => ({ httpFetch: vi.fn() }))

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36'
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'

/** The name of a build with these config files, merged in order as the Tauri CLI does it. */
const nameWith = (...configs: string[]): string =>
  configs
    .map((config) => JSON.parse(readFileSync(`src-tauri/${config}`, 'utf8')).productName)
    .findLast((name) => name !== undefined)

describe('looking for updates', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.unstubAllGlobals())

  it('asks the updater plugin in an official desktop build', async () => {
    vi.stubGlobal('navigator', { userAgent: DESKTOP_UA })
    vi.mocked(getName).mockResolvedValue(nameWith('tauri.conf.json', 'tauri.release.conf.json'))

    expect(await updaterService.unsupportedReason()).toBeNull()
    expect(await updaterService.checkForUpdates()).toMatchObject({ available: false })
    expect(check).toHaveBeenCalledOnce()
    expect(httpFetch).not.toHaveBeenCalled()
  })

  it('asks GitHub in an official Android build', async () => {
    vi.stubGlobal('navigator', { userAgent: ANDROID_UA })
    vi.mocked(getName).mockResolvedValue(
      nameWith('tauri.conf.json', 'tauri.release.conf.json', 'tauri.android.conf.json'),
    )
    vi.mocked(getVersion).mockResolvedValue('1.0.0')
    const downloadUrl = 'https://example.com/Aventuras_v1.1.0.apk'
    vi.mocked(httpFetch).mockResolvedValue(
      Response.json({
        tag_name: 'v1.1.0',
        assets: [{ name: 'Aventuras_v1.1.0.apk', browser_download_url: downloadUrl }],
      }),
    )

    expect(await updaterService.unsupportedReason()).toBeNull()
    expect(await updaterService.checkForUpdates()).toMatchObject({
      available: true,
      version: '1.1.0',
      downloadUrl,
      canInstallInApp: false,
    })
    expect(httpFetch).toHaveBeenCalledOnce()
    expect(check).not.toHaveBeenCalled()
  })

  it.each([
    ['0.7.14-sha1a2b3c4', '0.7.14', false],
    ['0.7.14-sha1a2b3c4', '0.7.15', true],
    ['0.7.15-pre.1-sha1a2b3c4', '0.7.15', true],
    ['0.7.15-pre.1', '0.7.15', true],
  ])('in a %s build, with %s released, offers it: %s', async (current, released, available) => {
    vi.mocked(getName).mockResolvedValue(nameWith('tauri.conf.json', 'tauri.release.conf.json'))
    vi.mocked(getVersion).mockResolvedValue(current)
    vi.mocked(check).mockResolvedValueOnce({ version: released, currentVersion: current } as Update)
    vi.mocked(httpFetch).mockImplementation(async () => Response.json({ tag_name: `v${released}` }))

    vi.stubGlobal('navigator', { userAgent: DESKTOP_UA })
    expect(await updaterService.checkForUpdates()).toMatchObject({ available })

    vi.stubGlobal('navigator', { userAgent: ANDROID_UA })
    expect(await updaterService.checkForUpdates()).toMatchObject({ available })
  })

  it.each([
    ['homemade desktop', DESKTOP_UA, ['tauri.conf.json']],
    ['homemade Android', ANDROID_UA, ['tauri.conf.json', 'tauri.android.conf.json']],
    ['branch CI', DESKTOP_UA, ['tauri.conf.json', 'tauri.ci.conf.json']],
  ])('is refused in a %s build, without asking the server', async (_build, userAgent, configs) => {
    vi.stubGlobal('navigator', { userAgent })
    vi.mocked(getName).mockResolvedValue(nameWith(...configs))

    await expect(updaterService.checkForUpdates()).rejects.toMatchObject({ kind: 'unsupported' })
    expect(check).not.toHaveBeenCalled()
    expect(httpFetch).not.toHaveBeenCalled()
  })
})
