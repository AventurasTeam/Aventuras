import type { LaunchedApp } from './launch'

// Resize the real BrowserWindow, each returning the size it replaced.
export function setWindowWidth(app: LaunchedApp, width: number): Promise<number> {
  return app.app.evaluate(({ BrowserWindow }, next) => {
    const win = BrowserWindow.getAllWindows()[0]
    const [previous, height] = win.getSize()
    win.setSize(next, height)
    return previous
  }, width)
}

export function setWindowHeight(app: LaunchedApp, height: number): Promise<number> {
  return app.app.evaluate(({ BrowserWindow }, next) => {
    const win = BrowserWindow.getAllWindows()[0]
    const [width, previous] = win.getSize()
    const [minWidth, minHeight] = win.getMinimumSize()
    // `setSize` stops at the app's minimum, which a tiling window manager ignores.
    if (next < minHeight) win.setMinimumSize(minWidth, next)
    win.setSize(width, next)
    return previous
  }, height)
}
