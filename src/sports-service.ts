import {
  fetchMatchDetail,
  fetchSportSchedule,
  fetchSportScoreboard,
} from '../shared/espn'
import { assembleFeedPayload } from '../shared/formatter'
import type {
  LaneMode,
  LaneTelemetry,
  MatchItem,
  SportKey,
  SportsFeedPayload,
  WatchlistConfig,
} from '../shared/types'
import { DEFAULT_WORKER_URL, type FetchMode } from './config'
import fallbackSportsJson from './fallback-sports.json'

const BUNDLED_FALLBACK = fallbackSportsJson as unknown as SportsFeedPayload
const ALL_SPORTS: ReadonlyArray<SportKey> = ['nba', 'soccer', 'nfl', 'mlb', 'f1']

interface LocalLaneCache {
  items: MatchItem[]
  nextKickoffMs?: number
  lastScheduleSyncMs: number
  lastLiveFetchMs: number
  upstreamCallsToday: number
  lastError?: string
}

const directLanes = new Map<SportKey, LocalLaneCache>()

export function isPlaceholderWorkerUrl(url: string): boolean {
  const trimmed = url.trim()
  return !trimmed || trimmed.includes('YOUR_SUBDOMAIN')
}

export function normalizeWorkerBase(url: string): string {
  return url.trim().replace(/\/+(feed|sports\.json)?$/i, '')
}

export function getBundledFallbackFeed(): SportsFeedPayload {
  return BUNDLED_FALLBACK
}

function evaluateLocalMode(
  lane: LocalLaneCache,
  nowMs: number,
  enabled: boolean,
): { mode: LaneMode; ttlMs: number; nextKickoffMs?: number } {
  if (!enabled) return { mode: 'OFFSEASON', ttlMs: 12 * 3600_000 }
  let hasLive = false
  let soonest: number | undefined
  let hasNearSeason = false

  for (const m of lane.items) {
    const ms = Date.parse(m.startTime)
    if (Number.isFinite(ms) && Math.abs(ms - nowMs) <= 14 * 86_400_000) hasNearSeason = true
    if (m.state === 'in') {
      hasLive = true
    } else if (m.state === 'pre' && Number.isFinite(ms)) {
      if (nowMs >= ms - 5 * 60_000 && nowMs <= ms + 8 * 3600_000) {
        hasLive = true
      } else if (ms > nowMs && (soonest === undefined || ms < soonest)) {
        soonest = ms
      }
    }
  }
  if (lane.nextKickoffMs && lane.nextKickoffMs > nowMs && (soonest === undefined || lane.nextKickoffMs < soonest)) {
    soonest = lane.nextKickoffMs
  }
  if (hasLive) return { mode: 'LIVE', ttlMs: 30_000, nextKickoffMs: soonest }
  if (soonest !== undefined) {
    const d = soonest - nowMs
    if (d <= 5 * 60_000) return { mode: 'LIVE', ttlMs: 30_000, nextKickoffMs: soonest }
    if (d <= 30 * 60_000) return { mode: 'PRE', ttlMs: 5 * 60_000, nextKickoffMs: soonest }
    if (d <= 14 * 86_400_000) return { mode: 'SLEEP', ttlMs: 6 * 3600_000, nextKickoffMs: soonest }
  }
  if (hasNearSeason) return { mode: 'SLEEP', ttlMs: 6 * 3600_000, nextKickoffMs: soonest }
  return { mode: 'OFFSEASON', ttlMs: 12 * 3600_000, nextKickoffMs: soonest }
}

/**
 * Browser-side Direct ESPN fallback (works because site.api.espn.com sends Access-Control-Allow-Origin: *).
 * Uses the exact same schedule-driven state machine so even direct mode never wastes calls in SLEEP/OFFSEASON.
 */
export async function fetchDirectEspnFeed(
  watchlist: WatchlistConfig,
  forceRefresh = false,
): Promise<SportsFeedPayload> {
  const nowMs = Date.now()
  const allItems: MatchItem[] = []
  const scheduler = {} as Record<SportKey, LaneTelemetry>

  await Promise.all(
    ALL_SPORTS.map(async (sport) => {
      const enabled =
        sport === 'f1'
          ? watchlist.f1Enabled
          : watchlist.teams.some((t) => t.sport === sport && t.enabled)

      let lane = directLanes.get(sport)
      if (!lane) {
        lane = { items: [], lastScheduleSyncMs: 0, lastLiveFetchMs: 0, upstreamCallsToday: 0 }
        directLanes.set(sport, lane)
      }

      if (!enabled) {
        scheduler[sport] = {
          sport,
          mode: 'OFFSEASON',
          ttlSeconds: 43200,
          liveCount: 0,
          upstreamCallsToday: lane.upstreamCallsToday,
        }
        return
      }

      let evalRes = evaluateLocalMode(lane, nowMs, enabled)
      const schedTtl = evalRes.mode === 'OFFSEASON' ? 12 * 3600_000 : 6 * 3600_000
      if (forceRefresh || lane.lastScheduleSyncMs === 0 || nowMs - lane.lastScheduleSyncMs >= schedTtl) {
        try {
          const sched = await fetchSportSchedule(sport, watchlist.teams, watchlist.tzOffsetMinutes, nowMs)
          lane.items = sched.items
          lane.nextKickoffMs = sched.nextKickoffMs
          lane.lastScheduleSyncMs = nowMs
          lane.upstreamCallsToday += sched.upstreamCalls
          lane.lastError = undefined
          evalRes = evaluateLocalMode(lane, nowMs, enabled)
        } catch (err) {
          lane.lastError = err instanceof Error ? err.message : String(err)
        }
      }

      const inLiveOrPre = evalRes.mode === 'LIVE' || evalRes.mode === 'PRE'
      if (inLiveOrPre && (forceRefresh || nowMs - lane.lastLiveFetchMs >= evalRes.ttlMs)) {
        try {
          const sb = await fetchSportScoreboard(sport, watchlist.teams, watchlist.tzOffsetMinutes, nowMs)
          if (sport === 'f1' && sb.items.length) {
            lane.items = sb.items
          } else {
            const byId = new Map(lane.items.map((m) => [m.id, m]))
            for (const fresh of sb.items) byId.set(fresh.id, fresh)
            lane.items = Array.from(byId.values())
          }
          if (sb.nextKickoffMs !== undefined) lane.nextKickoffMs = sb.nextKickoffMs
          lane.lastLiveFetchMs = nowMs
          lane.upstreamCallsToday += sb.upstreamCalls
          lane.lastError = undefined
          evalRes = evaluateLocalMode(lane, nowMs, enabled)
        } catch (err) {
          lane.lastError = err instanceof Error ? err.message : String(err)
        }
      }

      allItems.push(...lane.items)
      scheduler[sport] = {
        sport,
        mode: evalRes.mode,
        ttlSeconds: Math.round(evalRes.ttlMs / 1000),
        liveCount: lane.items.filter((i) => i.state === 'in').length,
        nextKickoff: evalRes.nextKickoffMs ? new Date(evalRes.nextKickoffMs).toISOString() : undefined,
        lastUpstreamFetchAt: lane.lastLiveFetchMs ? new Date(lane.lastLiveFetchMs).toISOString() : undefined,
        lastScheduleSyncAt: lane.lastScheduleSyncMs ? new Date(lane.lastScheduleSyncMs).toISOString() : undefined,
        upstreamCallsToday: lane.upstreamCallsToday,
        lastError: lane.lastError,
      }
    }),
  )

  return assembleFeedPayload({
    items: allItems,
    scheduler,
    watchlist,
    source: 'direct-espn',
    nowMs,
  })
}

export function clearDirectEspnCache(): void {
  directLanes.clear()
}

export async function fetchSportsFeed(opts: {
  workerUrl?: string
  mode: FetchMode
  watchlist: WatchlistConfig
  forceRefresh?: boolean
}): Promise<{
  payload: SportsFeedPayload
  sourceLabel: string
  isFallback: boolean
  errorDetail?: string
}> {
  const effectiveWorker = (opts.workerUrl ?? '').trim() || DEFAULT_WORKER_URL
  let workerErr = ''

  // 1. Try Cloudflare Worker first when in 'auto' mode and a real Worker URL is configured
  if (opts.mode === 'auto' && !isPlaceholderWorkerUrl(effectiveWorker)) {
    const base = normalizeWorkerBase(effectiveWorker)
    const params = new URLSearchParams()
    params.set('tz', String(opts.watchlist.tzOffsetMinutes))
    if (opts.forceRefresh) params.set('force', '1')
    params.set('t', String(Date.now()))
    const reqUrl = `${base}/feed?${params.toString()}`

    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 9000)
      const resp = await fetch(reqUrl, { cache: 'no-store', signal: controller.signal })
      clearTimeout(timer)
      if (!resp.ok) throw new Error(`Worker HTTP ${resp.status}`)
      const data = (await resp.json()) as SportsFeedPayload
      if (!data || !Array.isArray(data.items) || !data.widget) {
        throw new Error('Invalid Worker JSON')
      }
      return { payload: data, sourceLabel: 'WORKER', isFallback: false }
    } catch (err) {
      workerErr = err instanceof Error ? err.message : String(err)
    }
  }

  // 2. Direct ESPN fallback (works immediately with zero backend & zero API key!)
  try {
    const direct = await fetchDirectEspnFeed(opts.watchlist, Boolean(opts.forceRefresh))
    if (direct.items.length > 0) {
      return {
        payload: direct,
        sourceLabel: 'ESPN DIRECT',
        isFallback: false,
        errorDetail: workerErr ? `Worker fallback (${workerErr})` : undefined,
      }
    }
  } catch (err) {
    const directErr = err instanceof Error ? err.message : String(err)
    workerErr = workerErr ? `${workerErr}; Direct: ${directErr}` : directErr
  }

  // 3. Offline bundled cache
  return {
    payload: BUNDLED_FALLBACK,
    sourceLabel: 'CACHED',
    isFallback: true,
    errorDetail: workerErr || 'Offline cache',
  }
}

export async function fetchEnrichedMatchDetail(
  item: MatchItem,
  workerUrl: string,
  mode: FetchMode,
  tzOffsetMinutes: number,
): Promise<string[] | null> {
  if (item.sport === 'f1') {
    // F1 classification is already embedded in item.detailLines from scoreboard
    return item.detailLines
  }

  const effectiveWorker = workerUrl.trim() || DEFAULT_WORKER_URL
  if (mode === 'auto' && !isPlaceholderWorkerUrl(effectiveWorker)) {
    const base = normalizeWorkerBase(effectiveWorker)
    const cleanId = item.id.includes(':') ? item.id.split(':')[1] : item.id
    const url = `${base}/event?sport=${encodeURIComponent(item.sport)}&league=${encodeURIComponent(item.leagueSlug)}&id=${encodeURIComponent(cleanId)}&tz=${tzOffsetMinutes}`
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 7000)
      const resp = await fetch(url, { cache: 'no-store', signal: controller.signal })
      clearTimeout(timer)
      if (resp.ok) {
        const data = (await resp.json()) as { ok?: boolean; lines?: string[] }
        if (data.ok && Array.isArray(data.lines) && data.lines.length) {
          return data.lines
        }
      }
    } catch {
      // Fall through to direct ESPN summary
    }
  }

  try {
    const direct = await fetchMatchDetail(item.sport, item.leagueSlug, item.id, tzOffsetMinutes)
    return direct.lines.length ? direct.lines : null
  } catch {
    return null
  }
}

export async function pushWatchlistToWorker(
  workerUrl: string,
  watchlist: WatchlistConfig,
): Promise<{ ok: boolean; persistedToKv?: boolean; error?: string }> {
  const effective = workerUrl.trim() || DEFAULT_WORKER_URL
  if (isPlaceholderWorkerUrl(effective)) {
    return { ok: false, error: 'Worker URL not configured yet (saved locally)' }
  }
  const base = normalizeWorkerBase(effective)
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    const resp = await fetch(`${base}/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(watchlist),
      signal: controller.signal,
    })
    clearTimeout(timer)
    const data = (await resp.json()) as { ok?: boolean; persistedToKv?: boolean; error?: string }
    if (!resp.ok || !data.ok) {
      return { ok: false, error: data.error || `HTTP ${resp.status}` }
    }
    return { ok: true, persistedToKv: Boolean(data.persistedToKv) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
