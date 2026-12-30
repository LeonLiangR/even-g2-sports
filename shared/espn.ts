import { normalizeSessionCode, toF1DriverCode, toShortGpName } from './f1-codes'
import type { F1DriverEntry, FollowedTeam, MatchItem, MatchState, SportKey, TeamSide } from './types'
import { normalizeAbbr } from './watchlist'

export const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports'

const SOCCER_LEAGUE_TAGS: Record<string, string> = {
  'eng.1': 'EPL',
  'eng.2': 'CHA',
  'eng.fa': 'FAC',
  'eng.league_cup': 'EFL',
  'eng.charity': 'CS',
  'ger.1': 'BUN',
  'ger.2': 'BL2',
  'ger.dfb_pokal': 'DFB',
  'ger.super_cup': 'GSUP',
  'esp.1': 'LAL',
  'esp.copa_del_rey': 'CDR',
  'esp.super_cup': 'ESUP',
  'ita.1': 'SER',
  'fra.1': 'L1',
  'uefa.champions': 'UCL',
  'uefa.europa': 'UEL',
  'uefa.europa.conf': 'UECL',
  'uefa.super_cup': 'USC',
  'club.friendly': 'FRD',
  'fifa.cwc': 'CWC',
  'fifa.world': 'WC',
}

export function getScoreboardUrl(sport: SportKey): string {
  switch (sport) {
    case 'nba':
      return `${ESPN_BASE}/basketball/nba/scoreboard`
    case 'nfl':
      return `${ESPN_BASE}/football/nfl/scoreboard`
    case 'mlb':
      return `${ESPN_BASE}/baseball/mlb/scoreboard`
    case 'f1':
      return `${ESPN_BASE}/racing/f1/scoreboard`
    case 'soccer':
      return `${ESPN_BASE}/soccer/all/scoreboard`
  }
}

export function getTeamInfoUrl(sport: Exclude<SportKey, 'f1'>, teamId: string): string {
  switch (sport) {
    case 'nba':
      return `${ESPN_BASE}/basketball/nba/teams/${encodeURIComponent(teamId)}`
    case 'nfl':
      return `${ESPN_BASE}/football/nfl/teams/${encodeURIComponent(teamId)}`
    case 'mlb':
      return `${ESPN_BASE}/baseball/mlb/teams/${encodeURIComponent(teamId)}`
    case 'soccer':
      return `${ESPN_BASE}/soccer/all/teams/${encodeURIComponent(teamId)}`
  }
}

export function getSummaryUrl(sport: SportKey, leagueSlug: string, eventId: string): string {
  const id = encodeURIComponent(eventId)
  switch (sport) {
    case 'nba':
      return `${ESPN_BASE}/basketball/nba/summary?event=${id}`
    case 'nfl':
      return `${ESPN_BASE}/football/nfl/summary?event=${id}`
    case 'mlb':
      return `${ESPN_BASE}/baseball/mlb/summary?event=${id}`
    case 'f1':
      return `${ESPN_BASE}/racing/f1/summary?event=${id}`
    case 'soccer': {
      const slug = encodeURIComponent(leagueSlug || 'eng.1')
      return `${ESPN_BASE}/soccer/${slug}/summary?event=${id}`
    }
  }
}

const SOCCER_SLUG_PATTERNS: Array<[RegExp, string, string]> = [
  [/premier-league|eng\.1/i, 'EPL', 'eng.1'],
  [/championship|eng\.2/i, 'CHA', 'eng.2'],
  [/fa-cup|eng\.fa/i, 'FAC', 'eng.fa'],
  [/carabao|league-cup|efl-cup|eng\.league_cup/i, 'EFL', 'eng.league_cup'],
  [/community-shield|eng\.charity/i, 'CS', 'eng.charity'],
  [/2-bundesliga|ger\.2/i, 'BL2', 'ger.2'],
  [/bundesliga|ger\.1/i, 'BUN', 'ger.1'],
  [/dfb-pokal|ger\.dfb_pokal/i, 'DFB', 'ger.dfb_pokal'],
  [/laliga|la-liga|primera-division|esp\.1/i, 'LAL', 'esp.1'],
  [/copa-del-rey|esp\.copa_del_rey/i, 'CDR', 'esp.copa_del_rey'],
  [/supercopa|esp\.super_cup/i, 'SUP', 'esp.super_cup'],
  [/serie-a|ita\.1/i, 'SER', 'ita.1'],
  [/ligue-1|fra\.1/i, 'L1', 'fra.1'],
  [/champions-league|uefa\.champions/i, 'UCL', 'uefa.champions'],
  [/conference-league|uefa\.europa\.conf/i, 'UECL', 'uefa.europa.conf'],
  [/europa-league|uefa\.europa/i, 'UEL', 'uefa.europa'],
  [/uefa-super-cup|uefa\.super_cup/i, 'USC', 'uefa.super_cup'],
  [/club-world-cup|fifa\.cwc/i, 'CWC', 'fifa.cwc'],
  [/friendly|club\.friendly/i, 'FRD', 'club.friendly'],
]

export function resolveSoccerLeague(rawSlug?: string, fallbackSlug?: string): { tag: string; slug: string } {
  const candidates = [rawSlug, fallbackSlug].filter((s): s is string => Boolean(s && s.trim()))
  for (const c of candidates) {
    const low = c.toLowerCase()
    if (SOCCER_LEAGUE_TAGS[low]) {
      return { tag: SOCCER_LEAGUE_TAGS[low], slug: low }
    }
    for (const [pattern, tag, canonicalSlug] of SOCCER_SLUG_PATTERNS) {
      if (pattern.test(c)) {
        return { tag, slug: canonicalSlug }
      }
    }
  }
  return { tag: 'SOC', slug: fallbackSlug || 'eng.1' }
}

export function toLeagueTag(sport: SportKey, leagueSlug?: string, leagueAbbr?: string): string {
  if (sport === 'nba') return 'NBA'
  if (sport === 'nfl') return 'NFL'
  if (sport === 'mlb') return 'MLB'
  if (sport === 'f1') return 'F1'
  const resolved = resolveSoccerLeague(leagueSlug)
  if (resolved.tag !== 'SOC') return resolved.tag
  if (leagueAbbr && leagueAbbr.length <= 5) return leagueAbbr.toUpperCase()
  return 'SOC'
}

export function readScore(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  if (typeof raw === 'string') return raw.trim()
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(Math.round(raw))
  if (typeof raw === 'object') {
    const obj = raw as { displayValue?: unknown; value?: unknown }
    if (typeof obj.displayValue === 'string' && obj.displayValue.trim()) {
      return obj.displayValue.trim()
    }
    if (typeof obj.value === 'number' && Number.isFinite(obj.value)) {
      return String(Math.round(obj.value))
    }
  }
  return ''
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function toZonedParts(ms: number, tzOffsetMinutes: number) {
  const d = new Date(ms + tzOffsetMinutes * 60_000)
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  }
}

export function formatShortTime(isoStr: string, tzOffsetMinutes: number, nowMs: number): string {
  const ms = Date.parse(isoStr)
  if (!Number.isFinite(ms)) return 'TBD'
  const t = toZonedParts(ms, tzOffsetMinutes)
  const n = toZonedParts(nowMs, tzOffsetMinutes)
  const hm = `${pad2(t.hour)}:${pad2(t.minute)}`
  if (t.year === n.year && t.month === n.month && t.day === n.day) {
    return `Today ${hm}`
  }
  const tmr = toZonedParts(nowMs + 86_400_000, tzOffsetMinutes)
  if (t.year === tmr.year && t.month === tmr.month && t.day === tmr.day) {
    return `Tmr ${hm}`
  }
  return `${pad2(t.month)}/${pad2(t.day)} ${hm}`
}

export function formatShortDate(isoStr: string, tzOffsetMinutes: number): string {
  const ms = Date.parse(isoStr)
  if (!Number.isFinite(ms)) return ''
  const t = toZonedParts(ms, tzOffsetMinutes)
  return `${pad2(t.month)}/${pad2(t.day)}`
}

export function formatUpdatedDisplay(nowMs: number, tzOffsetMinutes: number): string {
  const t = toZonedParts(nowMs, tzOffsetMinutes)
  return `${pad2(t.month)}/${pad2(t.day)} ${pad2(t.hour)}:${pad2(t.minute)}`
}

function mapState(rawState?: string, completed?: boolean): MatchState {
  if (rawState === 'in') return 'in'
  if (rawState === 'post' || completed) return 'post'
  return 'pre'
}

function extractLinescores(comp: any): string[] {
  const ls = comp?.linescores
  if (!Array.isArray(ls) || !ls.length) return []
  return ls
    .map((entry: any) => {
      if (typeof entry?.displayValue === 'string' && entry.displayValue.trim()) {
        return entry.displayValue.trim()
      }
      if (typeof entry?.value === 'number' && Number.isFinite(entry.value)) {
        return String(Math.round(entry.value))
      }
      return ''
    })
    .filter(Boolean)
}

function cleanLiveShortDetail(sport: SportKey, statusObj: any, fallbackTime: string, state: MatchState): string {
  const st = statusObj?.type ?? {}
  const rawShort = String(st.shortDetail ?? st.description ?? '').trim()
  const displayClock = String(statusObj?.displayClock ?? '').trim()
  const period = typeof statusObj?.period === 'number' ? statusObj.period : 0

  if (state === 'pre') {
    if (/postponed|ppd/i.test(rawShort)) return 'PPD'
    if (/delayed/i.test(rawShort)) return 'DLY'
    return fallbackTime
  }

  if (state === 'post') {
    if (/pen/i.test(rawShort)) return 'FT-P'
    if (/aet/i.test(rawShort)) return 'AET'
    if (/ot/i.test(rawShort)) return rawShort.replace(/Final\//i, 'F/').slice(0, 10)
    if (sport === 'soccer') return 'FT'
    return 'FINAL'
  }

  // LIVE
  if (sport === 'soccer') {
    if (/halftime|ht/i.test(rawShort)) return 'HT'
    if (displayClock) return displayClock.endsWith("'") ? displayClock : `${displayClock}'`
    return rawShort.slice(0, 12) || 'LIVE'
  }
  if (sport === 'nba' || sport === 'nfl') {
    if (/halftime/i.test(rawShort)) return 'HALF'
    if (/end of/i.test(rawShort)) return rawShort.replace(/End of /i, 'END ').slice(0, 12)
    if (rawShort) {
      return rawShort
        .replace(/\s*-\s*/g, ' ')
        .replace(/1st/i, 'Q1')
        .replace(/2nd/i, 'Q2')
        .replace(/3rd/i, 'Q3')
        .replace(/4th/i, 'Q4')
        .slice(0, 12)
    }
    if (period > 0) return `Q${period} ${displayClock}`.trim()
    return 'LIVE'
  }
  if (sport === 'mlb') {
    return rawShort.slice(0, 12) || (period > 0 ? `Inn ${period}` : 'LIVE')
  }
  return rawShort.slice(0, 12) || 'LIVE'
}

function extractHighlights(sport: SportKey, comp: any): string[] {
  const out: string[] = []

  // Soccer goals & red cards
  if (sport === 'soccer' && Array.isArray(comp?.details)) {
    for (const d of comp.details) {
      const clock = d?.clock?.displayValue ? String(d.clock.displayValue) : ''
      const isGoal = Boolean(d?.scoringPlay)
      const isRed = Boolean(d?.redCard)
      if (!isGoal && !isRed) continue
      const player =
        d?.athletesInvolved?.[0]?.shortName ||
        d?.athletesInvolved?.[0]?.displayName ||
        ''
      const last = player.split(' ').slice(-1)[0] || player
      const tag = isRed ? 'RED' : d?.penaltyKick ? '(P)' : d?.ownGoal ? '(OG)' : ''
      const label = [last, clock, tag].filter(Boolean).join(' ').trim()
      if (label) out.push(label)
    }
  }

  // NFL / MLB live situation
  const sit = comp?.situation
  if (sit) {
    if (sport === 'nfl' && sit.shortDownDistanceText) {
      const pos = sit.possessionText ? ` @ ${sit.possessionText}` : ''
      out.push(`${sit.shortDownDistanceText}${pos}`)
    }
    if (sport === 'mlb') {
      const bits: string[] = []
      if (typeof sit.outs === 'number') bits.push(`${sit.outs} Out`)
      if (typeof sit.balls === 'number' && typeof sit.strikes === 'number') {
        bits.push(`${sit.balls}-${sit.strikes}`)
      }
      const runners = [sit.onFirst ? '1B' : '', sit.onSecond ? '2B' : '', sit.onThird ? '3B' : '']
        .filter(Boolean)
        .join('/')
      if (runners) bits.push(runners)
      if (bits.length) out.push(bits.join(' · '))
    }
  }

  // Top performer leaders (NBA / NFL / MLB)
  if (sport !== 'soccer' && Array.isArray(comp?.competitors)) {
    for (const c of comp.competitors) {
      if (!Array.isArray(c?.leaders)) continue
      const primary = c.leaders[0]
      const top = primary?.leaders?.[0]
      if (!top) continue
      const shortName = String(top?.athlete?.shortName ?? top?.athlete?.displayName ?? '').trim()
      const last = shortName.split(' ').slice(-1)[0] || shortName
      const val = String(top?.displayValue ?? '').trim()
      const cat = String(primary?.shortDisplayName ?? '').trim()
      if (last && val) {
        out.push(sport === 'nba' ? `${last} ${val}p` : `${last} ${val} ${cat}`.trim())
      }
    }
  }

  return out.slice(0, 6)
}

function formatLinescoreSummary(sport: SportKey, first: TeamSide, second: TeamSide): string {
  const a = first.linescores ?? []
  const b = second.linescores ?? []
  const count = Math.min(a.length, b.length)
  if (!count) return ''
  if (sport === 'nba' || sport === 'nfl') {
    const pairs: string[] = []
    for (let i = 0; i < Math.min(count, 5); i++) {
      const prefix = i < 4 ? `Q${i + 1}` : `OT${i - 3}`
      pairs.push(`${prefix} ${a[i]}-${b[i]}`)
    }
    return pairs.join('  ')
  }
  if (sport === 'mlb') {
    return `${first.abbr} ${a.join(' ')} | ${second.abbr} ${b.join(' ')}`
  }
  return ''
}

export function buildMatchFormatting(item: MatchItem, tzOffsetMinutes: number, nowMs: number): MatchItem {
  if (item.sport === 'f1' && item.f1) {
    const { gpShort, gpName, sessionCode, laps, drivers } = item.f1
    const top3 = drivers
      .slice(0, 3)
      .map((d) => `${d.pos}.${d.code}`)
      .join(' ')
    const top5 = drivers
      .slice(0, 5)
      .map((d) => `${d.pos}.${d.code}`)
      .join(' ')

    const stateLabel =
      item.state === 'in'
        ? `LIVE ${sessionCode}${laps ? ` L${laps}` : ''}`
        : item.state === 'post'
          ? `${sessionCode} FT`
          : `${sessionCode} ${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`

    const line1 = `F1 ${gpShort} · ${stateLabel}`
    const line2 = top3 || item.statusDetail || gpName

    const detailLines: string[] = [
      `F1 · ${gpName}`,
      `Session: ${sessionCode} · ${item.statusShort}${laps ? ` (${laps} Laps)` : ''}`,
      `Start: ${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`,
    ]
    if (drivers.length) {
      detailLines.push('--- Classification ---')
      for (let i = 0; i < drivers.length; i += 2) {
        const left = drivers[i]
        const right = drivers[i + 1]
        const lStr = `P${String(left.pos).padStart(2, ' ')} ${left.code} ${left.name.split(' ').slice(-1)[0].slice(0, 10).padEnd(10, ' ')}`
        const rStr = right
          ? `  P${String(right.pos).padStart(2, ' ')} ${right.code} ${right.name.split(' ').slice(-1)[0].slice(0, 10)}`
          : ''
        detailLines.push((lStr + rStr).trimEnd())
      }
    } else if (item.highlights.length) {
      detailLines.push(...item.highlights)
    }

    return {
      ...item,
      glassesLine1: line1,
      glassesLine2: top5 || line2,
      detailLines,
    }
  }

  // Ball sports
  const home = item.home!
  const away = item.away!
  // Soccer: HOME vs AWAY; US sports: AWAY @ HOME
  const left = item.sport === 'soccer' ? home : away
  const right = item.sport === 'soccer' ? away : home
  const vsSep = item.sport === 'soccer' ? 'vs' : '@'

  const matchup =
    item.state === 'pre'
      ? `${left.abbr} ${vsSep} ${right.abbr}`
      : `${left.abbr} ${left.score || '0'}-${right.score || '0'} ${right.abbr}`

  const statusTag =
    item.state === 'in'
      ? `LIVE ${item.statusShort}`
      : item.state === 'post'
        ? `${item.statusShort} ${formatShortDate(item.startTime, tzOffsetMinutes)}`.trim()
        : formatShortTime(item.startTime, tzOffsetMinutes, nowMs)

  const lsSummary = formatLinescoreSummary(item.sport, left, right)
  const hlSummary = item.highlights.slice(0, 3).join(', ')

  const detailLines: string[] = [
    `${item.leagueTag} · ${matchup}`,
    `Status: ${statusTag}`,
    `${left.abbr}: ${left.name}${left.record ? ` (${left.record})` : ''}`,
    `${right.abbr}: ${right.name}${right.record ? ` (${right.record})` : ''}`,
  ]
  if (lsSummary) detailLines.push(lsSummary)
  if (item.highlights.length) {
    detailLines.push('--- Highlights ---')
    detailLines.push(...item.highlights)
  } else if (item.state === 'pre') {
    detailLines.push(`Kickoff: ${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`)
  }

  return {
    ...item,
    glassesLine1: `${item.leagueTag} · ${matchup}`,
    glassesLine2: hlSummary ? `${statusTag} | ${hlSummary}` : lsSummary ? `${statusTag} | ${lsSummary}` : statusTag,
    detailLines,
  }
}

export function parseBallEvent(
  rawEvent: any,
  sport: Exclude<SportKey, 'f1'>,
  followedIds: Set<string>,
  tzOffsetMinutes: number,
  nowMs: number,
  fallbackLeagueSlug?: string,
): MatchItem | null {
  const comp = rawEvent?.competitions?.[0]
  if (!comp || !Array.isArray(comp.competitors) || comp.competitors.length < 2) {
    return null
  }

  const rawHome = comp.competitors.find((c: any) => c.homeAway === 'home') ?? comp.competitors[0]
  const rawAway = comp.competitors.find((c: any) => c.homeAway === 'away') ?? comp.competitors[1]

  const homeId = String(rawHome?.team?.id ?? rawHome?.id ?? '')
  const awayId = String(rawAway?.team?.id ?? rawAway?.id ?? '')
  const followedCount = (followedIds.has(homeId) ? 1 : 0) + (followedIds.has(awayId) ? 1 : 0)
  if (followedCount === 0) return null

  const state = mapState(comp?.status?.type?.state, comp?.status?.type?.completed)
  const startTime = String(comp?.date ?? rawEvent?.date ?? '')
  const rawLeagueSlug = String(
    rawEvent?.league?.slug ??
      comp?.league?.slug ??
      rawEvent?.season?.slug ??
      fallbackLeagueSlug ??
      sport,
  )
  const leagueAbbr = String(rawEvent?.league?.abbreviation ?? '')
  const soccerResolved =
    sport === 'soccer' ? resolveSoccerLeague(rawLeagueSlug, fallbackLeagueSlug) : null
  const leagueSlug = soccerResolved ? soccerResolved.slug : rawLeagueSlug
  const leagueTag = soccerResolved ? soccerResolved.tag : toLeagueTag(sport, leagueSlug, leagueAbbr)

  const home: TeamSide = {
    id: homeId,
    abbr: normalizeAbbr(sport, homeId, rawHome?.team?.abbreviation, rawHome?.team?.shortDisplayName || rawHome?.team?.displayName),
    name: String(rawHome?.team?.shortDisplayName ?? rawHome?.team?.displayName ?? homeId),
    score: readScore(rawHome?.score),
    homeAway: 'home',
    winner: Boolean(rawHome?.winner),
    linescores: extractLinescores(rawHome),
    record: rawHome?.records?.[0]?.summary ? String(rawHome.records[0].summary) : undefined,
  }
  const away: TeamSide = {
    id: awayId,
    abbr: normalizeAbbr(sport, awayId, rawAway?.team?.abbreviation, rawAway?.team?.shortDisplayName || rawAway?.team?.displayName),
    name: String(rawAway?.team?.shortDisplayName ?? rawAway?.team?.displayName ?? awayId),
    score: readScore(rawAway?.score),
    homeAway: 'away',
    winner: Boolean(rawAway?.winner),
    linescores: extractLinescores(rawAway),
    record: rawAway?.records?.[0]?.summary ? String(rawAway.records[0].summary) : undefined,
  }

  const fallbackTime = formatShortTime(startTime, tzOffsetMinutes, nowMs)
  const statusShort = cleanLiveShortDetail(sport, comp?.status, fallbackTime, state)
  const statusDetail = String(comp?.status?.type?.detail ?? comp?.status?.type?.description ?? statusShort)
  const highlights = extractHighlights(sport, comp)

  const base: MatchItem = {
    id: `${sport}:${rawEvent.id}`,
    sport,
    leagueTag,
    leagueSlug,
    state,
    startTime,
    statusShort,
    statusDetail,
    isFollowed: true,
    followedCount,
    home,
    away,
    highlights,
    glassesLine1: '',
    glassesLine2: '',
    detailLines: [],
  }

  return buildMatchFormatting(base, tzOffsetMinutes, nowMs)
}

export function parseF1Scoreboard(data: any, tzOffsetMinutes: number, nowMs: number): {
  items: MatchItem[]
  nextKickoffMs?: number
} {
  const items: MatchItem[] = []
  let nextKickoffMs: number | undefined

  // Check season calendar for next upcoming GP (works even in offseason!)
  const calendar: any[] = data?.leagues?.[0]?.calendar ?? []
  let nextCalendarGp: { label: string; startDate: string; endDate?: string } | null = null
  for (const entry of calendar) {
    const startMs = Date.parse(entry?.startDate ?? '')
    const endMs = Date.parse(entry?.endDate ?? entry?.startDate ?? '')
    if (Number.isFinite(endMs) && endMs >= nowMs) {
      if (!nextCalendarGp || startMs < Date.parse(nextCalendarGp.startDate)) {
        nextCalendarGp = {
          label: String(entry?.label ?? 'F1 Grand Prix'),
          startDate: String(entry?.startDate ?? ''),
          endDate: entry?.endDate ? String(entry.endDate) : undefined,
        }
      }
    }
  }

  const events: any[] = Array.isArray(data?.events) ? data.events : []
  for (const ev of events) {
    const gpName = String(ev?.name ?? ev?.shortName ?? 'Formula 1 Grand Prix')
    const gpShort = toShortGpName(gpName)
    const comps: any[] = Array.isArray(ev?.competitions) ? ev.competitions : []
    if (!comps.length) continue

    // Track earliest upcoming session kickoff for smart scheduler
    for (const c of comps) {
      const cState = mapState(c?.status?.type?.state, c?.status?.type?.completed)
      const cMs = Date.parse(c?.date ?? ev?.date ?? '')
      if (cState === 'pre' && Number.isFinite(cMs) && cMs > nowMs) {
        if (nextKickoffMs === undefined || cMs < nextKickoffMs) {
          nextKickoffMs = cMs
        }
      }
    }

    // Pick the headline session: LIVE > next upcoming > latest completed (preferring Race/Qual/Sprint)
    const liveComp = comps.find((c) => mapState(c?.status?.type?.state, c?.status?.type?.completed) === 'in')
    const upcomingComps = comps
      .filter((c) => mapState(c?.status?.type?.state, c?.status?.type?.completed) === 'pre')
      .sort((a, b) => Date.parse(a?.date ?? '') - Date.parse(b?.date ?? ''))
    const completedComps = comps.filter(
      (c) => mapState(c?.status?.type?.state, c?.status?.type?.completed) === 'post',
    )

    const chosen =
      liveComp ??
      upcomingComps[0] ??
      completedComps[completedComps.length - 1] ??
      comps[comps.length - 1]

    const state = mapState(chosen?.status?.type?.state, chosen?.status?.type?.completed)
    const sessionCode = normalizeSessionCode(chosen?.type?.abbreviation || chosen?.type?.text)
    const startTime = String(chosen?.date ?? ev?.date ?? '')
    const laps = typeof chosen?.status?.period === 'number' && chosen.status.period > 0 ? chosen.status.period : undefined

    const rawDrivers: any[] = Array.isArray(chosen?.competitors) ? chosen.competitors : []
    const drivers: F1DriverEntry[] = [...rawDrivers]
      .sort((a, b) => (Number(a?.order) || 99) - (Number(b?.order) || 99))
      .map((d, idx) => ({
        pos: Number(d?.order) || idx + 1,
        code: toF1DriverCode(d?.athlete),
        name: String(d?.athlete?.shortName ?? d?.athlete?.displayName ?? `Driver ${idx + 1}`),
        status: d?.status?.displayValue ? String(d.status.displayValue) : undefined,
      }))

    const statusShort =
      state === 'in'
        ? `${sessionCode}${laps ? ` L${laps}` : ' LIVE'}`
        : state === 'post'
          ? `${sessionCode} FT`
          : formatShortTime(startTime, tzOffsetMinutes, nowMs)

    const base: MatchItem = {
      id: `f1:${ev.id}:${sessionCode}`,
      sport: 'f1',
      leagueTag: 'F1',
      leagueSlug: 'f1',
      state,
      startTime,
      statusShort,
      statusDetail: String(chosen?.status?.type?.detail ?? statusShort),
      isFollowed: true,
      followedCount: 1,
      highlights: drivers.slice(0, 5).map((d) => `${d.pos}.${d.code}`),
      f1: {
        gpName,
        gpShort,
        sessionCode,
        laps,
        drivers,
      },
      glassesLine1: '',
      glassesLine2: '',
      detailLines: [],
    }
    items.push(buildMatchFormatting(base, tzOffsetMinutes, nowMs))
  }

  // If no live/upcoming event in `events` but calendar has a next GP, surface a crisp upcoming GP card
  const hasUpcoming = items.some((i) => i.state === 'in' || i.state === 'pre')
  if (!hasUpcoming && nextCalendarGp) {
    const startMs = Date.parse(nextCalendarGp.startDate)
    if (Number.isFinite(startMs) && (nextKickoffMs === undefined || startMs < nextKickoffMs)) {
      nextKickoffMs = startMs
    }
    const gpShort = toShortGpName(nextCalendarGp.label)
    const base: MatchItem = {
      id: `f1:next:${nextCalendarGp.startDate}`,
      sport: 'f1',
      leagueTag: 'F1',
      leagueSlug: 'f1',
      state: 'pre',
      startTime: nextCalendarGp.startDate,
      statusShort: formatShortTime(nextCalendarGp.startDate, tzOffsetMinutes, nowMs),
      statusDetail: `Next Grand Prix · ${nextCalendarGp.label}`,
      isFollowed: true,
      followedCount: 1,
      highlights: [`Next GP: ${gpShort}`],
      f1: {
        gpName: nextCalendarGp.label,
        gpShort,
        sessionCode: 'GP',
        drivers: [],
      },
      glassesLine1: '',
      glassesLine2: '',
      detailLines: [],
    }
    items.push(buildMatchFormatting(base, tzOffsetMinutes, nowMs))
  }

  return { items, nextKickoffMs }
}

async function fetchJson(url: string, timeoutMs = 9000): Promise<any> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'EvenG2LiveScores/1.0',
      },
      signal: controller.signal,
    })
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`)
    }
    return await resp.json()
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchSportScoreboard(
  sport: SportKey,
  teams: FollowedTeam[],
  tzOffsetMinutes: number,
  nowMs: number,
): Promise<{ items: MatchItem[]; upstreamCalls: number; nextKickoffMs?: number }> {
  if (sport === 'f1') {
    const data = await fetchJson(getScoreboardUrl('f1'))
    const parsed = parseF1Scoreboard(data, tzOffsetMinutes, nowMs)
    return { items: parsed.items, upstreamCalls: 1, nextKickoffMs: parsed.nextKickoffMs }
  }

  const followedIds = new Set(teams.filter((t) => t.sport === sport && t.enabled).map((t) => t.id))
  if (!followedIds.size) {
    return { items: [], upstreamCalls: 0 }
  }

  const data = await fetchJson(getScoreboardUrl(sport))
  const events: any[] = Array.isArray(data?.events) ? data.events : []
  const items: MatchItem[] = []
  let nextKickoffMs: number | undefined

  for (const ev of events) {
    const parsed = parseBallEvent(ev, sport, followedIds, tzOffsetMinutes, nowMs)
    if (!parsed) continue
    items.push(parsed)
    if (parsed.state === 'pre') {
      const ms = Date.parse(parsed.startTime)
      if (Number.isFinite(ms) && (nextKickoffMs === undefined || ms < nextKickoffMs)) {
        nextKickoffMs = ms
      }
    }
  }
  return { items, upstreamCalls: 1, nextKickoffMs }
}

export async function fetchSportSchedule(
  sport: SportKey,
  teams: FollowedTeam[],
  tzOffsetMinutes: number,
  nowMs: number,
): Promise<{ items: MatchItem[]; upstreamCalls: number; nextKickoffMs?: number }> {
  if (sport === 'f1') {
    return fetchSportScoreboard('f1', teams, tzOffsetMinutes, nowMs)
  }

  const activeTeams = teams.filter((t) => t.sport === sport && t.enabled)
  if (!activeTeams.length) {
    return { items: [], upstreamCalls: 0 }
  }
  const followedIds = new Set(activeTeams.map((t) => t.id))

  const byId = new Map<string, MatchItem>()
  let upstreamCalls = 0
  let nextKickoffMs: number | undefined

  // 1. Fetch today's scoreboard (live scores, today's finals, linescores & leaders in 1 compact call)
  // 2. In parallel, fetch ultra-lightweight (~20KB) /teams/{id} for each followed team's nextEvent
  //    (avoids 1.5MB full-season /schedule payloads and stays comfortably inside Worker 10ms CPU limit)
  const [sbResult, teamResults] = await Promise.all([
    fetchSportScoreboard(sport, activeTeams, tzOffsetMinutes, nowMs).catch(() => ({
      items: [] as MatchItem[],
      upstreamCalls: 1,
      nextKickoffMs: undefined,
    })),
    Promise.allSettled(
      activeTeams.map(async (team) => {
        upstreamCalls++
        const data = await fetchJson(getTeamInfoUrl(sport, team.id))
        return { team, data }
      }),
    ),
  ])

  upstreamCalls += sbResult.upstreamCalls
  for (const item of sbResult.items) {
    byId.set(item.id, item)
    if (item.state === 'pre') {
      const ms = Date.parse(item.startTime)
      if (Number.isFinite(ms) && ms > nowMs && (nextKickoffMs === undefined || ms < nextKickoffMs)) {
        nextKickoffMs = ms
      }
    }
  }

  for (const res of teamResults) {
    if (res.status !== 'fulfilled') continue
    const { team, data } = res.value
    const nextEvents: any[] = Array.isArray(data?.team?.nextEvent) ? data.team.nextEvent : []
    for (const ev of nextEvents) {
      const parsed = parseBallEvent(ev, sport, followedIds, tzOffsetMinutes, nowMs, team.leagueSlug)
      if (!parsed) continue
      const ms = Date.parse(parsed.startTime)
      if (parsed.state === 'pre' && Number.isFinite(ms) && ms > nowMs) {
        if (nextKickoffMs === undefined || ms < nextKickoffMs) {
          nextKickoffMs = ms
        }
      }
      // Keep scoreboard version if already present (scoreboard carries richer linescores/highlights)
      if (!byId.has(parsed.id)) {
        byId.set(parsed.id, parsed)
      }
    }
  }

  return {
    items: Array.from(byId.values()),
    upstreamCalls,
    nextKickoffMs,
  }
}

export async function fetchMatchDetail(
  sport: SportKey,
  leagueSlug: string,
  eventId: string,
  tzOffsetMinutes: number,
): Promise<{ lines: string[]; highlights: string[] }> {
  const cleanId = eventId.includes(':') ? eventId.split(':')[1] : eventId
  const data = await fetchJson(getSummaryUrl(sport, leagueSlug, cleanId))
  const lines: string[] = []
  const highlights: string[] = []

  const headerComp = data?.header?.competitions?.[0]
  if (headerComp) {
    const comps = headerComp.competitors ?? []
    const statusDetail = headerComp?.status?.type?.shortDetail || headerComp?.status?.type?.detail || ''
    if (comps.length >= 2) {
      const h = comps.find((c: any) => c.homeAway === 'home') ?? comps[0]
      const a = comps.find((c: any) => c.homeAway === 'away') ?? comps[1]
      const left = sport === 'soccer' ? h : a
      const right = sport === 'soccer' ? a : h
      const lAbbr = normalizeAbbr(sport, String(left?.id ?? ''), left?.team?.abbreviation)
      const rAbbr = normalizeAbbr(sport, String(right?.id ?? ''), right?.team?.abbreviation)
      lines.push(`${toLeagueTag(sport, leagueSlug)} · ${lAbbr} ${readScore(left?.score)}-${readScore(right?.score)} ${rAbbr}`)
      if (statusDetail) lines.push(`Status: ${statusDetail}`)
    }
  }

  // Soccer key events (goals / cards)
  if (sport === 'soccer' && Array.isArray(data?.keyEvents)) {
    const keyEvents = data.keyEvents.filter(
      (k: any) => k?.scoringPlay || /goal|red card/i.test(String(k?.type?.text ?? '')),
    )
    if (keyEvents.length) {
      lines.push('--- Key Events ---')
      for (const ke of keyEvents.slice(0, 8)) {
        const clk = ke?.clock?.displayValue ?? ''
        const txt = String(ke?.shortText ?? ke?.text ?? '').replace(/\s+/g, ' ').trim()
        const row = `${clk ? `${clk} ` : ''}${txt}`.slice(0, 56)
        if (row) {
          lines.push(row)
          highlights.push(row)
        }
      }
    }
  }

  // Ball sports team stats or leaders
  if (Array.isArray(data?.leaders) && data.leaders.length) {
    lines.push('--- Top Performers ---')
    for (const teamBlock of data.leaders.slice(0, 2)) {
      const abbr = teamBlock?.team?.abbreviation ?? ''
      const cats = Array.isArray(teamBlock?.leaders) ? teamBlock.leaders.slice(0, 2) : []
      for (const cat of cats) {
        const top = cat?.leaders?.[0]
        if (!top) continue
        const name = top?.athlete?.shortName ?? top?.athlete?.displayName ?? ''
        const val = top?.displayValue ?? ''
        const label = cat?.shortDisplayName ?? cat?.displayName ?? ''
        if (name && val) {
          const row = `${abbr} ${name}: ${val} ${label}`.trim()
          lines.push(row)
          highlights.push(row)
        }
      }
    }
  }

  // Venue / kickoff info
  const venue = data?.gameInfo?.venue?.fullName
  if (venue) lines.push(`Venue: ${venue}`)
  const startIso = headerComp?.date
  if (startIso) lines.push(`Time: ${formatShortTime(startIso, tzOffsetMinutes, Date.now())}`)

  return { lines, highlights }
}
