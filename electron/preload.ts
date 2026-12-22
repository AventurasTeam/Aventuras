import { contextBridge, ipcRenderer } from 'electron'

import type { DbBridge } from './db/types'
import type { EmbedderBridge, EmbedderDownloadProgress } from './embedder/types'
import { NATIVE_CHANNELS } from './native/channels'
import { createMainLogListener } from './native/main-log-listener'
import type { NativeApi } from './native/types'

const api: NativeApi = {
  platform: process.platform,
  osVersion: process.getSystemVersion(),
  revealDbFile: (): Promise<void> => ipcRenderer.invoke(NATIVE_CHANNELS.revealDbFile),
  setCloseGuard: (active: boolean): void => {
    ipcRenderer.send(NATIVE_CHANNELS.setCloseGuard, active)
  },
  confirmClose: (): void => {
    ipcRenderer.send(NATIVE_CHANNELS.confirmClose)
  },
  onCloseRequested: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on(NATIVE_CHANNELS.closeRequested, listener)
    return () => ipcRenderer.removeListener(NATIVE_CHANNELS.closeRequested, listener)
  },
  confirmReload: (): void => {
    ipcRenderer.send(NATIVE_CHANNELS.confirmReload)
  },
  onReloadRequested: (cb: () => void): (() => void) => {
    const listener = (): void => cb()
    ipcRenderer.on(NATIVE_CHANNELS.reloadRequested, listener)
    return () => ipcRenderer.removeListener(NATIVE_CHANNELS.reloadRequested, listener)
  },
  onMainLog: createMainLogListener(ipcRenderer),
}

contextBridge.exposeInMainWorld('native', api)

const dbBridge: DbBridge = {
  query: (sql, params, method) => ipcRenderer.invoke('db:query', sql, params, method),
  exec: (sql) => ipcRenderer.invoke('db:exec', sql),
  transaction: (ops) => ipcRenderer.invoke('db:transaction', ops),
  batch: (queries) => ipcRenderer.invoke('db:batch', queries),
}

contextBridge.exposeInMainWorld('aventurasDb', dbBridge)

const embedderBridge: EmbedderBridge & {
  onDownloadProgress(cb: (progress: EmbedderDownloadProgress) => void): () => void
} = {
  embed: (args) => ipcRenderer.invoke('embedder:embed', args),
  countTokens: (args) => ipcRenderer.invoke('embedder:count-tokens', args),
  smokeTest: (args) => ipcRenderer.invoke('embedder:smoke-test', args),
  recordTestOutcome: (args) => ipcRenderer.invoke('embedder:record-test', args),
  setRuntimeEp: (args) => ipcRenderer.invoke('embedder:set-runtime-ep', args),
  listInstalled: () => ipcRenderer.invoke('embedder:list-installed'),
  downloadFile: (args) => ipcRenderer.invoke('embedder:download-file', args),
  persistInstall: (args) => ipcRenderer.invoke('embedder:persist-install', args),
  cancelDownload: (args) => ipcRenderer.invoke('embedder:cancel-download', args),
  cancelEmbed: (args) => ipcRenderer.invoke('embedder:cancel-embed', args),
  deletePartial: (args) => ipcRenderer.invoke('embedder:delete-partial', args),
  pickImportFiles: () => ipcRenderer.invoke('embedder:pick-import'),
  stageImport: (args) => ipcRenderer.invoke('embedder:stage-import', args),
  cancelStage: (args) => ipcRenderer.invoke('embedder:cancel-stage', args),
  releaseImportPick: (args) => ipcRenderer.invoke('embedder:release-import', args),
  removeInstalled: (args) => ipcRenderer.invoke('embedder:remove-installed', args),
  onDownloadProgress: (cb) => {
    const listener = (_e: unknown, progress: EmbedderDownloadProgress): void => cb(progress)
    ipcRenderer.on('embedder:download-progress', listener)
    return () => ipcRenderer.removeListener('embedder:download-progress', listener)
  },
}

contextBridge.exposeInMainWorld('aventurasEmbedder', embedderBridge)
