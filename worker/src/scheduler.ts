import { fetchSportSchedule, fetchSportScoreboard } from '../../shared/espn'
import { assembleFeedPayload } from '../../shared/formatter'
import type {
  LaneMode,
  LaneTelemetry,
  MatchItem,
  SportKey,
  SportsFeedPayload,
  WatchlistConfig,
} from '../../shared/types'

export interface WorkerEnv {
  SPORTS_KV?: KVNamespace
  ADMIN_TOKEN?: string
  DEFAULT_TZ_OFFSET?: string
}

interface StoredLaneState {
  sport: SportKey
  items: MatchItem[]
  nextKickoffMs?: number
  lastScheduleSyncMs: number
  lastLiveFetchMs: number
  upstreamCallsToday: number
  callsDayKey: string
  lastError?: string
}

const ALL_SPORTS: ReadonlyArray<SportKey> = ['nba', 'soccer', 'nfl', 'mlb', 'f1']

// Smart scheduling windows (in milliseconds)
const LIVE_PRE_WAKE_MS = 5 * 60_000 // Start live polling 5 min before kickoff
const LIVE_MAX_OVERTIME_MS = 8 * 3600_000 // Safety ceiling if ESPN sticks in 'pre' (postponed)
const PRE_WINDOW_MS = 30 * 60_000 // 5~30 min before kickoff -> PRE mode

const LIVE_TTL_MS = 30_000 // 30s during LIVE matches
const PRE_TTL_MS = 5 * 60_000 // 5 min during PRE window
const SCHEDULE_ACTIVE_TTL_MS = 6 * 3600_000 // 6h schedule refresh in-season
const SCHEDULE_OFFSEASON_TTL_MS = 12 * 3600_000 // 12h schedule refresh offseason

// Isolate-local hot cache (keeps KV reads/writes minimal and works even without KV bound)
const memoryLanes = new Map<string, StoredLaneState>()

function dayKeyForTz(nowMs: number, tzOffsetMinutes: number): string {
  const d = new Date(nowMs + tzOffsetMinutes * 60_000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function laneStorageKey(sport: SportKey, watchlistHash: string): string {
  return `lane:v2:${sport}:${watchlistHash}`
}

export function hashWatchlist(watchlist: WatchlistConfig): string {
  const parts = watchlist.teams
    .filter((t) => t.enabled)
    .map((t) => `${t.sport}:${t.id}`)
    .sort()
    .join(',')
  const raw = `${parts}|f1:${watchlist.f1Enabled ? 1 : 0}`
  let h = 2166136261
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

function emptyLane(sport: SportKey, dayKey: string): StoredLaneState {
  return {
    sport,
    items: [],
    lastScheduleSyncMs: 0,
    lastLiveFetchMs: 0,
    upstreamCallsToday: 0,
    callsDayKey: dayKey,
  }
}

async function loadLane(
  env: WorkerEnv,
  sport: SportKey,
  wHash: string,
  dayKey: string,
): Promise<StoredLaneState> {
  const key = laneStorageKey(sport, wHash)
  let state = memoryLanes.get(key)
  if (!state && env.SPORTS_KV) {
    try {
      const raw = await env.SPORTS_KV.get(key)
      if (raw) {
        state = JSON.parse(raw) as StoredLaneState
        memoryLanes.set(key, state)
      }
    } catch {
      // Ignore corrupt cache and rebuild
    }
  }
  if (!state) {
    state = emptyLane(sport, dayKey)
  }
  if (state.callsDayKey !== dayKey) {
    state.callsDayKey = dayKey
    state.upstreamCallsToday = 0
  }
  return state
}

async function saveLane(
  env: WorkerEnv,
  sport: SportKey,
  wHash: string,
  state: StoredLaneState,
  persistToKv: boolean,
): Promise<void> {
  const key = laneStorageKey(sport, wHash)
  memoryLanes.set(key, state)
  if (persistToKv && env.SPORTS_KV) {
    try {
      await env.SPORTS_KV.put(key, JSON.stringify(state), { expirationTtl: 86_400 * 3 })
    } catch {
      // Stay resilient if KV daily write cap is reached
    }
  }
}

/**
 * Evaluate the schedule-driven state machine for a single sport lane.
 * - LIVE: any match in progress, OR kickoff within 5m..+8h and not yet confirmed 'post'
 * - PRE: next kickoff is 5m..30m away
 * - SLEEP: matches exist in [-7d, +14d] but none starting within 30m -> 0 live scoreboard calls
 * - OFFSEASON: no matches in [-7d, +14d] -> 0 live scoreboard calls, 12h schedule check
 */
export function evaluateLaneMode(
  state: StoredLaneState,
  nowMs: number,
  enabled: boolean,
): { mode: LaneMode; ttlMs: number; nextKickoffMs?: number } {
  if (!enabled) {
    return { mode: 'OFFSEASON', ttlMs: SCHEDULE_OFFSEASON_TTL_MS }
  }

  let hasLiveWindow = false
  let soonestUpcomingMs: number | undefined
  let hasNearSeasonMatch = false

  for (const item of state.items) {
    const startMs = Date.parse(item.startTime)
    const validMs = Number.isFinite(startMs) ? startMs : 0

    if (validMs && Math.abs(validMs - nowMs) <= 14 * 86_400_000) {
      hasNearSeasonMatch = true
    }

    if (item.state === 'in') {
      hasLiveWindow = true
    } else if (item.state === 'pre' && validMs) {
      if (nowMs >= validMs - LIVE_PRE_WAKE_MS && nowMs <= validMs + LIVE_MAX_OVERTIME_MS) {
        // Inside active match window (also catches post-game final sweep if user was asleep!)
        hasLiveWindow = true
      } else if (validMs > nowMs) {
        if (soonestUpcomingMs === undefined || validMs < soonestUpcomingMs) {
          soonestUpcomingMs = validMs
        }
      }
    }
  }

  if (
    state.nextKickoffMs &&
    state.nextKickoffMs > nowMs &&
    (soonestUpcomingMs === undefined || state.nextKickoffMs < soonestUpcomingMs)
  ) {
    soonestUpcomingMs = state.nextKickoffMs
  }

  if (hasLiveWindow) {
    return { mode: 'LIVE', ttlMs: LIVE_TTL_MS, nextKickoffMs: soonestUpcomingMs }
  }

  if (soonestUpcomingMs !== undefined) {
    const delta = soonestUpcomingMs - nowMs
    if (delta <= LIVE_PRE_WAKE_MS) {
      return { mode: 'LIVE', ttlMs: LIVE_TTL_MS, nextKickoffMs: soonestUpcomingMs }
    }
    if (delta <= PRE_WINDOW_MS) {
      return { mode: 'PRE', ttlMs: PRE_TTL_MS, nextKickoffMs: soonestUpcomingMs }
    }
    if (delta <= 14 * 86_400_000) {
      return { mode: 'SLEEP', ttlMs: SCHEDULE_ACTIVE_TTL_MS, nextKickoffMs: soonestUpcomingMs }
    }
  }

  if (hasNearSeasonMatch) {
    return { mode: 'SLEEP', ttlMs: SCHEDULE_ACTIVE_TTL_MS, nextKickoffMs: soonestUpcomingMs }
  }

  return { mode: 'OFFSEASON', ttlMs: SCHEDULE_OFFSEASON_TTL_MS, nextKickoffMs: soonestUpcomingMs }
}

function mergeScoreboardIntoLane(existing: MatchItem[], liveItems: MatchItem[]): MatchItem[] {
  const byId = new Map<string, MatchItem>()
  for (const item of existing) {
    byId.set(item.id, item)
  }
  for (const fresh of liveItems) {
    byId.set(fresh.id, fresh)
  }
  return Array.from(byId.values())
}

async function refreshSingleLane(
  env: WorkerEnv,
  sport: SportKey,
  watchlist: WatchlistConfig,
  wHash: string,
  nowMs: number,
  forceRefresh: boolean,
): Promise<{ items: MatchItem[]; telemetry: LaneTelemetry }> {
  const dayKey = dayKeyForTz(nowMs, watchlist.tzOffsetMinutes)
  const enabled =
    sport === 'f1'
      ? watchlist.f1Enabled
      : watchlist.teams.some((t) => t.sport === sport && t.enabled)

  const state = await loadLane(env, sport, wHash, dayKey)

  if (!enabled) {
    return {
      items: [],
      telemetry: {
        sport,
        mode: 'OFFSEASON',
        ttlSeconds: Math.round(SCHEDULE_OFFSEASON_TTL_MS / 1000),
        liveCount: 0,
        upstreamCallsToday: state.upstreamCallsToday,
      },
    }
  }

  let evalResult = evaluateLaneMode(state, nowMs, enabled)
  const scheduleTtl =
    evalResult.mode === 'OFFSEASON' ? SCHEDULE_OFFSEASON_TTL_MS : SCHEDULE_ACTIVE_TTL_MS
  const needsScheduleSync =
    forceRefresh || state.lastScheduleSyncMs === 0 || nowMs - state.lastScheduleSyncMs >= scheduleTtl

  let didUpdate = false
  let persistKv = false

  // Step 1: Low-frequency schedule discovery (6h in-season / 12h offseason)
  if (needsScheduleSync) {
    try {
      const sched = await fetchSportSchedule(
        sport,
        watchlist.teams,
        watchlist.tzOffsetMinutes,
        nowMs,
      )
      state.items = sched.items
      state.nextKickoffMs = sched.nextKickoffMs
      state.lastScheduleSyncMs = nowMs
      state.upstreamCallsToday += sched.upstreamCalls
      state.lastError = undefined
      didUpdate = true
      persistKv = true
      evalResult = evaluateLaneMode(state, nowMs, enabled)
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err)
    }
  }

  const prevLiveFetchMs = state.lastLiveFetchMs
  // Step 2: Scoreboard live fetch ONLY when lane is in LIVE (30s) or PRE (5m) window!
  const inLiveOrPre = evalResult.mode === 'LIVE' || evalResult.mode === 'PRE'
  const needsLiveScoreboard =
    inLiveOrPre && (forceRefresh || nowMs - state.lastLiveFetchMs >= evalResult.ttlMs)

  if (needsLiveScoreboard) {
    try {
      const sb = await fetchSportScoreboard(
        sport,
        watchlist.teams,
        watchlist.tzOffsetMinutes,
        nowMs,
      )
      state.items = sport === 'f1' && sb.items.length ? sb.items : mergeScoreboardIntoLane(state.items, sb.items)
      if (sb.nextKickoffMs !== undefined) {
        state.nextKickoffMs = sb.nextKickoffMs
      }
      state.lastLiveFetchMs = nowMs
      state.upstreamCallsToday += sb.upstreamCalls
      state.lastError = undefined
      didUpdate = true
      // Re-evaluate after fresh live data (e.g. if match just flipped to FINAL, persist immediately to lock it!)
      const nextEval = evaluateLaneMode(state, nowMs, enabled)
      if (nextEval.mode !== evalResult.mode) {
        persistKv = true
      }
      evalResult = nextEval
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err)
    }
  }

  if (didUpdate) {
    // Persist to KV on schedule sync, state transitions, or every ~3 minutes during live to stay well under 1k writes/day
    const kvWriteDue =
      persistKv ||
      (inLiveOrPre && Math.floor(nowMs / 180_000) !== Math.floor(prevLiveFetchMs / 180_000))
    await saveLane(env, sport, wHash, state, kvWriteDue)
  }

  const telemetry: LaneTelemetry = {
    sport,
    mode: evalResult.mode,
    ttlSeconds: Math.round(evalResult.ttlMs / 1000),
    liveCount: state.items.filter((i) => i.state === 'in').length,
    nextKickoff: evalResult.nextKickoffMs ? new Date(evalResult.nextKickoffMs).toISOString() : undefined,
    lastUpstreamFetchAt: state.lastLiveFetchMs ? new Date(state.lastLiveFetchMs).toISOString() : undefined,
    lastScheduleSyncAt: state.lastScheduleSyncMs ? new Date(state.lastScheduleSyncMs).toISOString() : undefined,
    upstreamCallsToday: state.upstreamCallsToday,
    lastError: state.lastError,
  }

  return { items: state.items, telemetry }
}

export async function buildSmartFeed(
  env: WorkerEnv,
  watchlist: WatchlistConfig,
  forceRefresh = false,
): Promise<SportsFeedPayload> {
  const nowMs = Date.now()
  const wHash = hashWatchlist(watchlist)

  const laneResults = await Promise.all(
    ALL_SPORTS.map((sport) => refreshSingleLane(env, sport, watchlist, wHash, nowMs, forceRefresh)),
  )

  const allItems: MatchItem[] = []
  const scheduler = {} as Record<SportKey, LaneTelemetry>

  for (const r of laneResults) {
    allItems.push(...r.items)
    scheduler[r.telemetry.sport] = r.telemetry
  }

  return assembleFeedPayload({
    items: allItems,
    scheduler,
    watchlist,
    source: 'worker',
    nowMs,
  })
}

export function clearMemoryLanes(): void {
  memoryLanes.clear()
}
