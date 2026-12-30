export type SportKey = 'nba' | 'soccer' | 'nfl' | 'mlb' | 'f1'
export type FilterKey = 'all' | SportKey
export type MatchState = 'in' | 'pre' | 'post'
export type LaneMode = 'LIVE' | 'PRE' | 'SLEEP' | 'OFFSEASON'

export interface FollowedTeam {
  id: string
  sport: Exclude<SportKey, 'f1'>
  abbr: string
  name: string
  leagueSlug: string
  enabled: boolean
}

export interface WatchlistConfig {
  teams: FollowedTeam[]
  f1Enabled: boolean
  /** Timezone offset in minutes east of UTC (default 480 = UTC+8 Beijing) */
  tzOffsetMinutes: number
}

export interface TeamSide {
  id: string
  abbr: string
  name: string
  score: string
  homeAway: 'home' | 'away'
  winner?: boolean
  linescores?: string[]
  record?: string
}

export interface F1DriverEntry {
  pos: number
  code: string
  name: string
  status?: string
  gap?: string
}

export interface MatchItem {
  id: string
  sport: SportKey
  /** Short league tag: NBA, EPL, BUN, LAL, UCL, UEL, FAC, NFL, MLB, F1... */
  leagueTag: string
  /** ESPN league slug for detail lookups */
  leagueSlug: string
  state: MatchState
  /** ISO-8601 UTC start time */
  startTime: string
  /** Short status: "Q4 02:18", "78'", "HT", "Top 7th", "FT", "Final", "L42/58", "12/31 03:30" */
  statusShort: string
  /** Longer human status or venue/session description */
  statusDetail: string
  /** True when user follows at least one team (or F1) */
  isFollowed: boolean
  /** Number of followed teams in this match (2 = derby/head-to-head boost) */
  followedCount: number
  /** Ball sports sides (away + home) */
  home?: TeamSide
  away?: TeamSide
  /** Highlight lines: scoring events, top scorers, situation (down & distance, outs) */
  highlights: string[]
  /** F1-specific metadata */
  f1?: {
    gpName: string
    gpShort: string
    sessionCode: string // FP1, FP2, FP3, SQ, Sprint, Qual, Race
    laps?: number
    drivers: F1DriverEntry[]
  }
  /** Pre-formatted crisp lines for Even G2 glasses list */
  glassesLine1: string
  glassesLine2: string
  /** Detail lines for Even G2 detail screen */
  detailLines: string[]
}

export interface WidgetSlots {
  card1: string
  card2: string
  card3: string
  card4: string
  exp1: string
  exp2: string
  exp3: string
  exp4: string
}

export interface LaneTelemetry {
  sport: SportKey
  mode: LaneMode
  ttlSeconds: number
  liveCount: number
  nextKickoff?: string
  lastUpstreamFetchAt?: string
  lastScheduleSyncAt?: string
  upstreamCallsToday: number
  lastError?: string
}

export interface SportsFeedPayload {
  schemaVersion: number
  updatedAt: string
  updatedAtDisplay: string
  source: 'worker' | 'direct-espn' | 'bundled-cache'
  nextPollSec: number
  liveCount: number
  widget: WidgetSlots
  items: MatchItem[]
  scheduler: Record<SportKey, LaneTelemetry>
  watchlist: WatchlistConfig
}
