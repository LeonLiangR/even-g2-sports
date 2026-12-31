import type { FollowedTeam, SportKey, WatchlistConfig } from './types'
import { resolveTeamZhName } from './zh-names'

/**
 * Exact ESPN team IDs verified live against site.api.espn.com (2026-27 season).
 * Full Simplified Chinese club/team names (e.g., 多特蒙德, 巴塞罗那, 凯尔特人).
 */
export const DEFAULT_TEAMS: ReadonlyArray<FollowedTeam> = [
  // NBA
  { id: '2', sport: 'nba', abbr: '凯尔特人', name: '波士顿凯尔特人', leagueSlug: 'nba', enabled: true },
  { id: '24', sport: 'nba', abbr: '马刺', name: '圣安东尼奥马刺', leagueSlug: 'nba', enabled: true },

  // 足球（自动覆盖联赛 + 欧冠/欧联 + 各国杯赛）
  { id: '124', sport: 'soccer', abbr: '多特蒙德', name: '多特蒙德', leagueSlug: 'ger.1', enabled: true },
  { id: '359', sport: 'soccer', abbr: '阿森纳', name: '阿森纳', leagueSlug: 'eng.1', enabled: true },
  { id: '363', sport: 'soccer', abbr: '切尔西', name: '切尔西', leagueSlug: 'eng.1', enabled: true },
  { id: '349', sport: 'soccer', abbr: '伯恩茅斯', name: '伯恩茅斯', leagueSlug: 'eng.1', enabled: true },
  { id: '366', sport: 'soccer', abbr: '桑德兰', name: '桑德兰', leagueSlug: 'eng.1', enabled: true },
  { id: '83', sport: 'soccer', abbr: '巴塞罗那', name: '巴塞罗那', leagueSlug: 'esp.1', enabled: true },

  // NFL
  { id: '33', sport: 'nfl', abbr: '乌鸦', name: '巴尔的摩乌鸦', leagueSlug: 'nfl', enabled: true },
  { id: '26', sport: 'nfl', abbr: '海鹰', name: '西雅图海鹰', leagueSlug: 'nfl', enabled: true },
  { id: '25', sport: 'nfl', abbr: '49人', name: '旧金山49人', leagueSlug: 'nfl', enabled: true },
  { id: '28', sport: 'nfl', abbr: '指挥官', name: '华盛顿指挥官', leagueSlug: 'nfl', enabled: true },

  // MLB
  { id: '2', sport: 'mlb', abbr: '红袜', name: '波士顿红袜', leagueSlug: 'mlb', enabled: true },
  { id: '19', sport: 'mlb', abbr: '道奇', name: '洛杉矶道奇', leagueSlug: 'mlb', enabled: true },
]

export const DEFAULT_WATCHLIST: WatchlistConfig = {
  teams: DEFAULT_TEAMS.map((t) => ({ ...t })),
  f1Enabled: true,
  tzOffsetMinutes: 480, // UTC+8 北京时间
}

export function normalizeAbbr(
  sport: Exclude<SportKey, 'f1'>,
  teamId: string,
  rawAbbr?: string,
  fallbackName?: string,
): string {
  return resolveTeamZhName(sport, teamId, fallbackName, rawAbbr)
}

export function cloneDefaultWatchlist(): WatchlistConfig {
  return {
    teams: DEFAULT_TEAMS.map((t) => ({ ...t })),
    f1Enabled: true,
    tzOffsetMinutes: 480,
  }
}

export function sanitizeWatchlist(input: unknown): WatchlistConfig {
  if (!input || typeof input !== 'object') return cloneDefaultWatchlist()
  const raw = input as Partial<WatchlistConfig>
  const tz =
    typeof raw.tzOffsetMinutes === 'number' &&
    Number.isFinite(raw.tzOffsetMinutes) &&
    raw.tzOffsetMinutes >= -720 &&
    raw.tzOffsetMinutes <= 840
      ? Math.round(raw.tzOffsetMinutes)
      : 480

  const f1Enabled = typeof raw.f1Enabled === 'boolean' ? raw.f1Enabled : true

  if (!Array.isArray(raw.teams) || raw.teams.length === 0) {
    return { teams: DEFAULT_TEAMS.map((t) => ({ ...t })), f1Enabled, tzOffsetMinutes: tz }
  }

  const validSports = new Set(['nba', 'soccer', 'nfl', 'mlb'])
  const seen = new Set<string>()
  const teams: FollowedTeam[] = []
  for (const item of raw.teams) {
    if (!item || typeof item !== 'object') continue
    const t = item as Partial<FollowedTeam>
    if (!t.sport || !validSports.has(t.sport)) continue
    const id = String(t.id ?? '').trim()
    if (!id) continue
    const key = `${t.sport}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    const zhLabel = resolveTeamZhName(t.sport, id, t.name, t.abbr)
    teams.push({
      id,
      sport: t.sport,
      abbr: zhLabel,
      name: zhLabel,
      leagueSlug: String(t.leagueSlug ?? (t.sport === 'soccer' ? 'eng.1' : t.sport)).trim(),
      enabled: t.enabled !== false,
    })
  }

  return {
    teams: teams.length ? teams : DEFAULT_TEAMS.map((t) => ({ ...t })),
    f1Enabled,
    tzOffsetMinutes: tz,
  }
}
