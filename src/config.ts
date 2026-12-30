import type { FilterKey } from '../shared/types'

export const DEFAULT_WORKER_URL = 'https://even-g2-sports.YOUR_SUBDOMAIN.workers.dev'

export const STORAGE_KEY_WORKER_URL = 'liveSportsWorkerUrl'
export const STORAGE_KEY_FILTER = 'liveSportsFilter'
export const STORAGE_KEY_WATCHLIST = 'liveSportsWatchlist'
export const STORAGE_KEY_FETCH_MODE = 'liveSportsFetchMode' // 'auto' | 'direct'

export type FetchMode = 'auto' | 'direct'

// 6 sport channels + 1 force-refresh = 7 menu items (strictly <= Even G2 10-item limit; each <= 32 UTF-8 bytes)
export const CHANNELS: ReadonlyArray<{
  key: FilterKey
  label: string
  short: string
  menuId: number
}> = [
  { key: 'all', label: 'ALL', short: 'ALL', menuId: 1 },
  { key: 'nba', label: 'NBA', short: 'NBA', menuId: 2 },
  { key: 'soccer', label: 'SOCCER', short: 'SOC', menuId: 3 },
  { key: 'nfl', label: 'NFL', short: 'NFL', menuId: 4 },
  { key: 'mlb', label: 'MLB', short: 'MLB', menuId: 5 },
  { key: 'f1', label: 'F1', short: 'F1', menuId: 6 },
]

export const MENU_REFRESH_ID = 7
