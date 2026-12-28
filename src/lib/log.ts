/**
 * Debug configuration.
 * Controls logging behavior across all AI services.
 */
const DEBUG = {
  /** Master switch for all AI service logging - enabled in dev mode only */
  enabled: import.meta.env.DEV,
} as const

const LEVEL_COLORS = { warn: '#c77700', error: '#e5484d' } as const

/**
 * Creates a logger object for an AI service with multiple severity levels.
 * Logs are only output when DEBUG.enabled is true (dev mode).
 * All methods include stack traces.
 *
 * @param serviceName - Name of the service (shown as prefix in logs)
 * @returns A logger function that can be called directly or via severity methods
 *
 * @example
 * const log = createLogger('Classifier');
 * log('Processing entry'); // Uses info level
 * log.info('Processing entry', { id: entry.id });
 * log.warn('Unexpected state');
 * log.error('Failed to process', error);
 */
export function createLogger(serviceName: string) {
  const prefix = `[${serviceName}]`

  const createLogFn = (level: 'log' | 'info' | 'warn' | 'error') => {
    return (...args: unknown[]) => {
      if (DEBUG.enabled) {
        const label = args.length > 0 && typeof args[0] === 'string' ? args[0] : ''
        // Browsers log group headers at info level, so a collapsed warning or error needs its own tag.
        if (level === 'warn' || level === 'error') {
          const tag = `%c${prefix} ${level.toUpperCase()}`
          console.groupCollapsed(tag, `color: ${LEVEL_COLORS[level]}`, label)
        } else {
          console.groupCollapsed(prefix, label)
        }
        console[level](...args)
        console.trace('Stack trace:')
        console.groupEnd()
      }
    }
  }

  type Logger = {
    (...args: unknown[]): void
    log: (...args: unknown[]) => void
    info: (...args: unknown[]) => void
    warn: (...args: unknown[]) => void
    error: (...args: unknown[]) => void
  }

  const logger = createLogFn('info') as Logger
  logger.log = createLogFn('log')
  logger.info = createLogFn('info')
  logger.warn = createLogFn('warn')
  logger.error = createLogFn('error')

  return logger
}
