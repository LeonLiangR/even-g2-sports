import './styles.css'
import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import type { FilterKey, MatchItem, WatchlistConfig } from '../shared/types'
import { cloneDefaultWatchlist, sanitizeWatchlist } from '../shared/watchlist'
import {
  STORAGE_KEY_FETCH_MODE,
  STORAGE_KEY_FILTER,
  STORAGE_KEY_WATCHLIST,
  STORAGE_KEY_WORKER_URL,
  type FetchMode,
} from './config'
import { G2SportsReader } from './glasses-reader'
import { PhoneUI } from './phone-ui'
import {
  clearDirectEspnCache,
  fetchEnrichedMatchDetail,
  fetchSportsFeed,
  getBundledFallbackFeed,
  pushWatchlistToWorker,
} from './sports-service'

async function tryConnectEvenBridge(timeoutMs = 1500): Promise<EvenAppBridge | null> {
  const w = window as unknown as Record<string, unknown>
  const hasHost = Boolean(w.flutter_inappwebview || w.EvenAppBridge)
  if (!hasHost) return null
  try {
    return await Promise.race([
      waitForEvenAppBridge(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ])
  } catch {
    return null
  }
}

async function readStored(bridge: EvenAppBridge | null, key: string): Promise<string> {
  if (bridge) {
    try {
      const val = await Promise.race([
        bridge.getLocalStorage(key),
        new Promise<string>((resolve) => setTimeout(() => resolve(''), 1200)),
      ])
      if (val) return val
    } catch {
      // Fallback to localStorage
    }
  }
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

async function writeStored(bridge: EvenAppBridge | null, key: string, value: string): Promise<void> {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota errors
  }
  if (bridge) {
    try {
      await Promise.race([
        bridge.setLocalStorage(key, value),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
      ])
    } catch {
      // Ignore bridge storage error
    }
  }
}

function parseFilter(raw: string): FilterKey {
  if (raw === 'nba' || raw === 'soccer' || raw === 'nfl' || raw === 'mlb' || raw === 'f1') {
    return raw
  }
  return 'all'
}

function parseFetchMode(raw: string): FetchMode {
  return raw === 'direct' ? 'direct' : 'auto'
}

function parseWatchlist(raw: string): WatchlistConfig {
  if (!raw) return cloneDefaultWatchlist()
  try {
    return sanitizeWatchlist(JSON.parse(raw))
  } catch {
    return cloneDefaultWatchlist()
  }
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app')
  if (!root) return

  const bridge = await tryConnectEvenBridge()
  const [savedUrl, savedFilterRaw, savedModeRaw, savedWatchlistRaw] = await Promise.all([
    readStored(bridge, STORAGE_KEY_WORKER_URL),
    readStored(bridge, STORAGE_KEY_FILTER),
    readStored(bridge, STORAGE_KEY_FETCH_MODE),
    readStored(bridge, STORAGE_KEY_WATCHLIST),
  ])

  let workerUrl = savedUrl
  let currentFilter: FilterKey = parseFilter(savedFilterRaw)
  let fetchMode: FetchMode = parseFetchMode(savedModeRaw)
  let watchlist: WatchlistConfig = parseWatchlist(savedWatchlistRaw)

  const initialPayload = getBundledFallbackFeed()
  let reader: G2SportsReader | null = null
  let pollTimer: number | null = null
  let lastFetchAt = 0
  let currentNextPollSec = initialPayload.nextPollSec || 60

  const scheduleNextPoll = (seconds: number): void => {
    currentNextPollSec = Math.max(15, Math.min(600, seconds))
    if (pollTimer !== null) {
      window.clearTimeout(pollTimer)
      pollTimer = null
    }
    if (document.hidden) return
    pollTimer = window.setTimeout(() => {
      void refresh(false)
    }, currentNextPollSec * 1000)
  }

  const refresh = async (forceRefresh = false): Promise<void> => {
    ui.setState({ loading: true, statusMsg: 'SYNCING' })
    const result = await fetchSportsFeed({
      workerUrl,
      mode: fetchMode,
      watchlist,
      forceRefresh,
    })
    lastFetchAt = Date.now()

    // If Worker returned its persisted watchlist (from KV), keep phone UI in sync
    if (result.sourceLabel === 'WORKER' && result.payload.watchlist) {
      watchlist = sanitizeWatchlist(result.payload.watchlist)
      void writeStored(bridge, STORAGE_KEY_WATCHLIST, JSON.stringify(watchlist))
    }

    ui.setState({
      payload: result.payload,
      watchlist,
      loading: false,
      statusMsg: result.sourceLabel,
      noticeMsg: result.errorDetail ?? '',
    })
    reader?.updateFeed(result.payload)
    scheduleNextPoll(result.payload.nextPollSec)
  }

  const handleLoadDetail = (item: MatchItem) =>
    fetchEnrichedMatchDetail(item, workerUrl, fetchMode, watchlist.tzOffsetMinutes)

  const ui = new PhoneUI(root, {
    onRefresh: (force) => refresh(force),
    onSelectFilter: (filter) => {
      currentFilter = filter
      void writeStored(bridge, STORAGE_KEY_FILTER, filter)
      ui.setState({ filter })
      reader?.setFilter(filter)
    },
    onSaveSettings: async (nextUrl, nextMode) => {
      workerUrl = nextUrl
      fetchMode = nextMode
      await Promise.all([
        writeStored(bridge, STORAGE_KEY_WORKER_URL, nextUrl),
        writeStored(bridge, STORAGE_KEY_FETCH_MODE, nextMode),
      ])
      clearDirectEspnCache()
      ui.setState({ workerUrl, fetchMode })
      await refresh(true)
    },
    onSaveWatchlist: async (nextWatchlist) => {
      watchlist = sanitizeWatchlist(nextWatchlist)
      await writeStored(bridge, STORAGE_KEY_WATCHLIST, JSON.stringify(watchlist))
      clearDirectEspnCache()
      ui.setState({ watchlist, saveStatusMsg: 'Saving...' })

      const sync = await pushWatchlistToWorker(workerUrl, watchlist)
      const msg = sync.ok
        ? sync.persistedToKv
          ? 'Synced to Worker KV (widget updates in <= 60s)'
          : 'Synced to Worker memory (bind KV to persist)'
        : sync.error || 'Saved locally'

      ui.setState({ saveStatusMsg: msg })
      await refresh(true)
    },
    onLoadDetail: handleLoadDetail,
  })

  ui.setState({
    payload: initialPayload,
    filter: currentFilter,
    workerUrl,
    fetchMode,
    watchlist,
    glassesConnected: Boolean(bridge),
    loading: true,
    statusMsg: 'SYNCING',
  })

  if (bridge) {
    reader = new G2SportsReader({
      bridge,
      initialFilter: currentFilter,
      initialPayload,
      onRequestRefresh: (force) => refresh(force),
      onFilterChanged: (filter) => {
        currentFilter = filter
        void writeStored(bridge, STORAGE_KEY_FILTER, filter)
        ui.setState({ filter })
      },
      onFetchDetail: handleLoadDetail,
    })
    reader.start()
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer)
        pollTimer = null
      }
      return
    }
    const elapsedSec = (Date.now() - lastFetchAt) / 1000
    if (elapsedSec >= currentNextPollSec) {
      void refresh(false)
    } else {
      scheduleNextPoll(Math.max(5, Math.round(currentNextPollSec - elapsedSec)))
    }
  })

  await refresh(false)
}

void bootstrap()
