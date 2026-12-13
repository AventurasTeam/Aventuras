import type { MenuItemConstructorOptions } from 'electron'

import type { MainContextMenuStrings, MainMenuStrings } from './main-strings'

/**
 * The packaged build's menu. Electron's default ships Reload and Toggle Developer Tools, and a
 * reload remounts the current route with nothing beneath it; dev keeps the default.
 */
export function appMenuTemplate(
  platform: NodeJS.Platform,
  strings: MainMenuStrings,
  appName: string,
): MenuItemConstructorOptions[] {
  // A replacer function: a string replacement would read `$&` and the like in the name.
  const withAppName = (label: string) => label.replaceAll('{app}', () => appName)
  const view: MenuItemConstructorOptions = {
    label: strings.view,
    submenu: [
      { role: 'resetZoom', label: strings.resetZoom },
      { role: 'zoomIn', label: strings.zoomIn },
      { role: 'zoomOut', label: strings.zoomOut },
      { type: 'separator' },
      { role: 'togglefullscreen', label: strings.toggleFullscreen },
    ],
  }
  // A key combo exists only on its menu item. macOS routes ⌘Q through the app menu, ⌘W through
  // File, ⌘M through Window and text-field ⌘C / ⌘V / ⌘A through Edit.
  if (platform === 'darwin') {
    // A role menu left to fill itself takes Electron's English labels, so each brings its own
    // labelled items and keeps its role.
    return [
      {
        role: 'appMenu',
        submenu: [
          { role: 'about', label: withAppName(strings.aboutApp) },
          { type: 'separator' },
          { role: 'services', label: strings.services },
          { type: 'separator' },
          { role: 'hide', label: withAppName(strings.hideApp) },
          { role: 'hideOthers', label: strings.hideOthers },
          { role: 'unhide', label: strings.unhide },
          { type: 'separator' },
          { role: 'quit', label: withAppName(strings.quitApp) },
        ],
      },
      {
        role: 'fileMenu',
        label: strings.file,
        submenu: [{ role: 'close', label: strings.closeWindow }],
      },
      {
        role: 'editMenu',
        label: strings.edit,
        submenu: [
          { role: 'undo', label: strings.undo },
          { role: 'redo', label: strings.redo },
          { type: 'separator' },
          { role: 'cut', label: strings.cut },
          { role: 'copy', label: strings.copy },
          { role: 'paste', label: strings.paste },
          { role: 'pasteAndMatchStyle', label: strings.pasteAndMatchStyle },
          { role: 'delete', label: strings.delete },
          { role: 'selectAll', label: strings.selectAll },
          { type: 'separator' },
          {
            label: strings.substitutions,
            submenu: [
              { role: 'showSubstitutions', label: strings.showSubstitutions },
              { type: 'separator' },
              { role: 'toggleSmartQuotes', label: strings.smartQuotes },
              { role: 'toggleSmartDashes', label: strings.smartDashes },
              { role: 'toggleTextReplacement', label: strings.textReplacement },
            ],
          },
          {
            label: strings.speech,
            submenu: [
              { role: 'startSpeaking', label: strings.startSpeaking },
              { role: 'stopSpeaking', label: strings.stopSpeaking },
            ],
          },
        ],
      },
      view,
      {
        role: 'windowMenu',
        label: strings.window,
        submenu: [
          { role: 'minimize', label: strings.minimize },
          { role: 'zoom', label: strings.zoom },
          { type: 'separator' },
          { role: 'front', label: strings.front },
        ],
      },
    ]
  }
  // Ctrl+W and Ctrl+Q; quit takes no accelerator on Windows, where Alt+F4 is native.
  return [
    {
      label: strings.file,
      submenu: [
        { role: 'close', label: strings.close },
        { role: 'quit', label: platform === 'win32' ? strings.exit : strings.quit },
      ],
    },
    view,
  ]
}

/** electron-context-menu's options: today's flags plus the table's labels. */
export function contextMenuOptions(
  strings: MainContextMenuStrings,
  isDev: boolean,
): { showSearchWithGoogle: false; showInspectElement: boolean; labels: MainContextMenuStrings } {
  return { showSearchWithGoogle: false, showInspectElement: isDev, labels: strings }
}
