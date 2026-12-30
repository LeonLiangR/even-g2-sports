import type { FollowedTeam, WatchlistConfig } from './types'

/**
 * Exact ESPN team IDs verified live against site.api.espn.com (2026-27 season).
 * All display abbreviations use crisp universal English codes.
 */
export const DEFAULT_TEAMS: ReadonlyArray<FollowedTeam> = [
  // NBA
  { id: '2', sport: 'nba', abbr: 'BOS', name: 'Boston Celtics', leagueSlug: 'nba', enabled: true },
  { id: '24', sport: 'nba', abbr: 'SAS', name: 'San Antonio Spurs', leagueSlug: 'nba', enabled: true },

  // Soccer (team schedule uses soccer/all so EPL, Bundesliga, La Liga, UCL, UEL, FA Cup, etc. are all covered)
  { id: '124', sport: 'soccer', abbr: 'BVB', name: 'Borussia Dortmund', leagueSlug: 'ger.1', enabled: true },
  { id: '359', sport: 'soccer', abbr: 'ARS', name: 'Arsenal', leagueSlug: 'eng.1', enabled: true },
  { id: '363', sport: 'soccer', abbr: 'CHE', name: 'Chelsea', leagueSlug: 'eng.1', enabled: true },
  { id: '349', sport: 'soccer', abbr: 'BOU', name: 'AFC Bournemouth', leagueSlug: 'eng.1', enabled: true },
  { id: '366', sport: 'soccer', abbr: 'SUN', name: 'Sunderland', leagueSlug: 'eng.1', enabled: true },
  { id: '83', sport: 'soccer', abbr: 'BAR', name: 'Barcelona', leagueSlug: 'esp.1', enabled: true },

  // NFL
  { id: '33', sport: 'nfl', abbr: 'BAL', name: 'Baltimore Ravens', leagueSlug: 'nfl', enabled: true },
  { id: '26', sport: 'nfl', abbr: 'SEA', name: 'Seattle Seahawks', leagueSlug: 'nfl', enabled: true },
  { id: '25', sport: 'nfl', abbr: 'SF', name: 'San Francisco 49ers', leagueSlug: 'nfl', enabled: true },
  { id: '28', sport: 'nfl', abbr: 'WAS', name: 'Washington Commanders', leagueSlug: 'nfl', enabled: true },

  // MLB
  { id: '2', sport: 'mlb', abbr: 'BOS', name: 'Boston Red Sox', leagueSlug: 'mlb', enabled: true },
  { id: '19', sport: 'mlb', abbr: 'LAD', name: 'Los Angeles Dodgers', leagueSlug: 'mlb', enabled: true },
]

export const DEFAULT_WATCHLIST: WatchlistConfig = {
  teams: DEFAULT_TEAMS.map((t) => ({ ...t })),
  f1Enabled: true,
  tzOffsetMinutes: 480, // UTC+8 (Beijing / CST)
}

/**
 * Clean override map for ESPN abbreviations that differ from common fan shorthand.
 */
export const ABBR_OVERRIDES: Record<string, string> = {
  'nba:24': 'SAS',
  'soccer:124': 'BVB',
  'nfl:28': 'WAS',
}

export function normalizeAbbr(sport: string, teamId: string, rawAbbr?: string, fallbackName?: string): string {
  const override = ABBR_OVERRIDES[`${sport}:${teamId}`]
  if (override) return override
  const cleaned = (rawAbbr ?? '').trim().toUpperCase()
  if (cleaned) return cleaned.slice(0, 4)
  const letters = (fallbackName ?? 'TBD').replace(/[^A-Za-z]/g, '').toUpperCase()
  return (letters.slice(0, 3) || 'TBD')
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
    teams.push({
      id,
      sport: t.sport,
      abbr: normalizeAbbr(t.sport, id, t.abbr, t.name),
      name: String(t.name ?? t.abbr ?? id).trim().slice(0, 48),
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
