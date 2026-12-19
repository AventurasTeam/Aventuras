import { APP_SETTINGS_SINGLETON_ID } from './app-settings-defaults'
import { rowQuery, type RowQuery, type SqlOp } from '../types'

const STORED = `EXISTS (SELECT 1 FROM json_each(app_settings.providers) p
  WHERE json_extract(p.value, '$.id') = ?)`

/**
 * A batch op that fails the batch, rolling it back whole, once no element of
 * `app_settings.providers` carries `providerId`: it sets the NOT NULL column to NULL.
 */
export function providerStoredGuardOp(providerId: string): SqlOp {
  return {
    sql: `UPDATE app_settings SET providers = CASE WHEN ${STORED} THEN providers ELSE NULL END
      WHERE id = ?`,
    params: [providerId, APP_SETTINGS_SINGLETON_ID],
  }
}

/** One row, `[1]` while the provider is stored and `[0]` once it isn't. */
export function providerStoredQuery(providerId: string): RowQuery {
  return rowQuery(
    `SELECT EXISTS (SELECT 1 FROM app_settings, json_each(app_settings.providers) p
      WHERE app_settings.id = ? AND json_extract(p.value, '$.id') = ?)`,
    [APP_SETTINGS_SINGLETON_ID, providerId],
  )
}
