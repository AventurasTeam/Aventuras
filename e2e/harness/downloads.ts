import type { LaunchedApp } from './launch'

type Download = { path: string; state: string }
type DownloadSpy = typeof globalThis & { e2eDownloads?: Download[] }

// Without a will-download handler Electron raises a native Save dialog nothing here can drive.
export async function captureDownloads(app: LaunchedApp, dir: string): Promise<void> {
  await app.app.evaluate(({ session }, saveDir) => {
    const spy = globalThis as DownloadSpy
    spy.e2eDownloads = []
    session.defaultSession.on('will-download', (_event, item) => {
      const path = `${saveDir}/${item.getFilename()}`
      item.setSavePath(path)
      item.once('done', (_done, state) => {
        spy.e2eDownloads?.push({ path, state })
      })
    })
  }, dir)
}

export function downloads(app: LaunchedApp): Promise<Download[] | undefined> {
  return app.app.evaluate(() => (globalThis as DownloadSpy).e2eDownloads)
}
