import { normalizeSessionCode, toF1DriverCode, toShortGpName } from './f1-codes'
import type { F1DriverEntry, FollowedTeam, MatchItem, MatchState, SportKey, TeamSide } from './types'
import { resolveTeamZhName, SOCCER_LEAGUE_ZH } from './zh-names'

export const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports'

const SOCCER_SLUG_PATTERNS: Array<[RegExp, string, string]> = [
  [/premier-league|eng\.1/i, '英超', 'eng.1'],
  [/championship|eng\.2/i, '英冠', 'eng.2'],
  [/fa-cup|eng\.fa/i, '足总杯', 'eng.fa'],
  [/carabao|league-cup|efl-cup|eng\.league_cup/i, '联赛杯', 'eng.league_cup'],
  [/community-shield|eng\.charity/i, '社区盾', 'eng.charity'],
  [/2-bundesliga|ger\.2/i, '德乙', 'ger.2'],
  [/bundesliga|ger\.1/i, '德甲', 'ger.1'],
  [/dfb-pokal|ger\.dfb_pokal/i, '德国杯', 'ger.dfb_pokal'],
  [/laliga|la-liga|primera-division|esp\.1/i, '西甲', 'esp.1'],
  [/copa-del-rey|esp\.copa_del_rey/i, '国王杯', 'esp.copa_del_rey'],
  [/supercopa|esp\.super_cup/i, '西超杯', 'esp.super_cup'],
  [/serie-a|ita\.1/i, '意甲', 'ita.1'],
  [/ligue-1|fra\.1/i, '法甲', 'fra.1'],
  [/champions-league|uefa\.champions/i, '欧冠', 'uefa.champions'],
  [/conference-league|uefa\.europa\.conf/i, '欧协联', 'uefa.europa.conf'],
  [/europa-league|uefa\.europa/i, '欧联', 'uefa.europa'],
  [/uefa-super-cup|uefa\.super_cup/i, '欧超杯', 'uefa.super_cup'],
  [/club-world-cup|fifa\.cwc/i, '世俱杯', 'fifa.cwc'],
  [/world-cup|fifa\.world/i, '世界杯', 'fifa.world'],
  [/friendly|club\.friendly/i, '友谊赛', 'club.friendly'],
]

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

export function resolveSoccerLeague(rawSlug?: string, fallbackSlug?: string): { tag: string; slug: string } {
  const candidates = [rawSlug, fallbackSlug].filter((s): s is string => Boolean(s && s.trim()))
  for (const c of candidates) {
    const low = c.toLowerCase()
    if (SOCCER_LEAGUE_ZH[low]) {
      return { tag: SOCCER_LEAGUE_ZH[low], slug: low }
    }
    for (const [pattern, tag, canonicalSlug] of SOCCER_SLUG_PATTERNS) {
      if (pattern.test(c)) {
        return { tag, slug: canonicalSlug }
      }
    }
  }
  return { tag: '足球', slug: fallbackSlug || 'eng.1' }
}

export function toLeagueTag(sport: SportKey, leagueSlug?: string): string {
  if (sport === 'nba') return 'NBA'
  if (sport === 'nfl') return 'NFL'
  if (sport === 'mlb') return 'MLB'
  if (sport === 'f1') return 'F1'
  return resolveSoccerLeague(leagueSlug).tag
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
  if (!Number.isFinite(ms)) return '待定'
  const t = toZonedParts(ms, tzOffsetMinutes)
  const n = toZonedParts(nowMs, tzOffsetMinutes)
  const hm = `${pad2(t.hour)}:${pad2(t.minute)}`
  if (t.year === n.year && t.month === n.month && t.day === n.day) {
    return `今天 ${hm}`
  }
  const tmr = toZonedParts(nowMs + 86_400_000, tzOffsetMinutes)
  if (t.year === tmr.year && t.month === tmr.month && t.day === tmr.day) {
    return `明天 ${hm}`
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

function translateMlbInning(raw: string, period: number): string {
  const m = raw.match(/(Top|Bot|Mid|End)\s*(\d+)/i)
  if (m) {
    const phaseMap: Record<string, string> = { top: '上', bot: '下', mid: '中', end: '末' }
    const phase = phaseMap[m[1].toLowerCase()] ?? ''
    return `第${m[2]}局${phase}`
  }
  if (period > 0) return `第${period}局`
  return '进行中'
}

function cleanLiveShortDetail(sport: SportKey, statusObj: any, fallbackTime: string, state: MatchState): string {
  const st = statusObj?.type ?? {}
  const rawShort = String(st.shortDetail ?? st.description ?? '').trim()
  const displayClock = String(statusObj?.displayClock ?? '').trim()
  const period = typeof statusObj?.period === 'number' ? statusObj.period : 0

  if (state === 'pre') {
    if (/postponed|ppd/i.test(rawShort)) return '延期'
    if (/delayed/i.test(rawShort)) return '推迟'
    if (/cancel/i.test(rawShort)) return '取消'
    return fallbackTime
  }

  if (state === 'post') {
    if (/pen/i.test(rawShort)) return '点球完赛'
    if (/aet/i.test(rawShort)) return '加时完赛'
    if (/ot/i.test(rawShort)) return '加时终场'
    return sport === 'soccer' ? '完赛' : '终场'
  }

  // LIVE
  if (sport === 'soccer') {
    if (/halftime|ht/i.test(rawShort)) return '中场'
    if (displayClock) return displayClock.endsWith("'") ? displayClock : `${displayClock}'`
    return '进行中'
  }
  if (sport === 'nba' || sport === 'nfl') {
    if (/halftime/i.test(rawShort)) return '中场'
    if (/end of/i.test(rawShort)) {
      return period > 0 ? `第${period}节完` : '节间休息'
    }
    if (period > 4) {
      const ot = period - 4
      return `加时${ot > 1 ? ot : ''} ${displayClock}`.trim()
    }
    if (period >= 1 && period <= 4) {
      return `第${period}节 ${displayClock}`.trim()
    }
    return displayClock || '进行中'
  }
  if (sport === 'mlb') {
    return translateMlbInning(rawShort, period)
  }
  return '进行中'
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
      const tag = isRed ? '红牌' : d?.penaltyKick ? '(点)' : d?.ownGoal ? '(乌龙)' : ''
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
      if (typeof sit.outs === 'number') bits.push(`${sit.outs}出局`)
      if (typeof sit.balls === 'number' && typeof sit.strikes === 'number') {
        bits.push(`${sit.balls}坏${sit.strikes}好`)
      }
      const runners = [sit.onFirst ? '一垒' : '', sit.onSecond ? '二垒' : '', sit.onThird ? '三垒' : '']
        .filter(Boolean)
        .join('/')
      if (runners) bits.push(`${runners}有人`)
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
        if (sport === 'nba') {
          out.push(`${last} ${val}分`)
        } else {
          const catZh = cat === 'YDS' ? '码' : cat === 'TD' ? '达阵' : cat
          out.push(`${last} ${val}${catZh}`.trim())
        }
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
      pairs.push(`${a[i]}-${b[i]}`)
    }
    return `各节 ${pairs.join('/')}`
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
      .join('  ')

    const stateLabel =
      item.state === 'in'
        ? `进行中 ${sessionCode}${laps ? ` 第${laps}圈` : ''}`
        : item.state === 'post'
          ? `${sessionCode} 完赛`
          : `${sessionCode} ${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`

    const line1 = `F1 ${gpShort} · ${stateLabel}`
    const line2 = top3 || item.statusDetail || gpName

    const detailLines: string[] = [
      `F1 · ${gpShort}`,
      `阶段：${sessionCode} · ${item.statusShort}${laps ? ` (${laps}圈)` : ''}`,
      `时间：${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`,
    ]
    if (drivers.length) {
      detailLines.push('--- 车手排名 ---')
      for (let i = 0; i < drivers.length; i += 2) {
        const left = drivers[i]
        const right = drivers[i + 1]
        const lStr = `P${String(left.pos).padStart(2, ' ')} ${left.code} ${left.name.split(' ').slice(-1)[0].slice(0, 9).padEnd(9, ' ')}`
        const rStr = right
          ? `  P${String(right.pos).padStart(2, ' ')} ${right.code} ${right.name.split(' ').slice(-1)[0].slice(0, 9)}`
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
  // 足球：主队 vs 客队；北美体育：客队 @ 主队
  const left = item.sport === 'soccer' ? home : away
  const right = item.sport === 'soccer' ? away : home
  const vsSep = item.sport === 'soccer' ? 'vs' : '@'

  const matchup =
    item.state === 'pre'
      ? `${left.abbr} ${vsSep} ${right.abbr}`
      : `${left.abbr} ${left.score || '0'}-${right.score || '0'} ${right.abbr}`

  const statusTag =
    item.state === 'in'
      ? `进行中 ${item.statusShort}`
      : item.state === 'post'
        ? `${item.statusShort} ${formatShortDate(item.startTime, tzOffsetMinutes)}`.trim()
        : formatShortTime(item.startTime, tzOffsetMinutes, nowMs)

  const lsSummary = formatLinescoreSummary(item.sport, left, right)
  const hlSummary = item.highlights.slice(0, 3).join('，')

  const detailLines: string[] = [
    `${item.leagueTag} · ${matchup}`,
    `状态：${statusTag}`,
    `${item.sport === 'soccer' ? '主队' : '客队'}：${left.abbr}${left.record ? ` (${left.record})` : ''}`,
    `${item.sport === 'soccer' ? '客队' : '主队'}：${right.abbr}${right.record ? ` (${right.record})` : ''}`,
  ]
  if (lsSummary) detailLines.push(lsSummary)
  if (item.highlights.length) {
    detailLines.push('--- 关键动态 ---')
    detailLines.push(...item.highlights)
  } else if (item.state === 'pre') {
    detailLines.push(`开赛时间：${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`)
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
  const soccerResolved =
    sport === 'soccer' ? resolveSoccerLeague(rawLeagueSlug, fallbackLeagueSlug) : null
  const leagueSlug = soccerResolved ? soccerResolved.slug : rawLeagueSlug
  const leagueTag = soccerResolved ? soccerResolved.tag : toLeagueTag(sport, leagueSlug)

  const homeZh = resolveTeamZhName(
    sport,
    homeId,
    rawHome?.team?.shortDisplayName || rawHome?.team?.displayName,
    rawHome?.team?.abbreviation,
  )
  const awayZh = resolveTeamZhName(
    sport,
    awayId,
    rawAway?.team?.shortDisplayName || rawAway?.team?.displayName,
    rawAway?.team?.abbreviation,
  )

  const home: TeamSide = {
    id: homeId,
    abbr: homeZh,
    name: homeZh,
    score: readScore(rawHome?.score),
    homeAway: 'home',
    winner: Boolean(rawHome?.winner),
    linescores: extractLinescores(rawHome),
    record: rawHome?.records?.[0]?.summary ? String(rawHome.records[0].summary) : undefined,
  }
  const away: TeamSide = {
    id: awayId,
    abbr: awayZh,
    name: awayZh,
    score: readScore(rawAway?.score),
    homeAway: 'away',
    winner: Boolean(rawAway?.winner),
    linescores: extractLinescores(rawAway),
    record: rawAway?.records?.[0]?.summary ? String(rawAway.records[0].summary) : undefined,
  }

  const fallbackTime = formatShortTime(startTime, tzOffsetMinutes, nowMs)
  const statusShort = cleanLiveShortDetail(sport, comp?.status, fallbackTime, state)
  const statusDetail =
    state === 'in'
      ? `进行中 ${statusShort}`
      : state === 'post'
        ? `${statusShort} ${formatShortDate(startTime, tzOffsetMinutes)}`.trim()
        : statusShort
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

  const calendar: any[] = data?.leagues?.[0]?.calendar ?? []
  let nextCalendarGp: { label: string; startDate: string; endDate?: string } | null = null
  for (const entry of calendar) {
    const startMs = Date.parse(entry?.startDate ?? '')
    const endMs = Date.parse(entry?.endDate ?? entry?.startDate ?? '')
    if (Number.isFinite(endMs) && endMs >= nowMs) {
      if (!nextCalendarGp || startMs < Date.parse(nextCalendarGp.startDate)) {
        nextCalendarGp = {
          label: String(entry?.label ?? 'F1大奖赛'),
          startDate: String(entry?.startDate ?? ''),
          endDate: entry?.endDate ? String(entry.endDate) : undefined,
        }
      }
    }
  }

  const events: any[] = Array.isArray(data?.events) ? data.events : []
  for (const ev of events) {
    const rawGpName = String(ev?.name ?? ev?.shortName ?? 'F1大奖赛')
    const gpShort = toShortGpName(rawGpName)
    const comps: any[] = Array.isArray(ev?.competitions) ? ev.competitions : []
    if (!comps.length) continue

    for (const c of comps) {
      const cState = mapState(c?.status?.type?.state, c?.status?.type?.completed)
      const cMs = Date.parse(c?.date ?? ev?.date ?? '')
      if (cState === 'pre' && Number.isFinite(cMs) && cMs > nowMs) {
        if (nextKickoffMs === undefined || cMs < nextKickoffMs) {
          nextKickoffMs = cMs
        }
      }
    }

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
        name: String(d?.athlete?.shortName ?? d?.athlete?.displayName ?? `车手${idx + 1}`),
        status: d?.status?.displayValue ? String(d.status.displayValue) : undefined,
      }))

    const statusShort =
      state === 'in'
        ? `${sessionCode}${laps ? ` 第${laps}圈` : ' 进行中'}`
        : state === 'post'
          ? `${sessionCode} 完赛`
          : formatShortTime(startTime, tzOffsetMinutes, nowMs)

    const base: MatchItem = {
      id: `f1:${ev.id}:${sessionCode}`,
      sport: 'f1',
      leagueTag: 'F1',
      leagueSlug: 'f1',
      state,
      startTime,
      statusShort,
      statusDetail: statusShort,
      isFollowed: true,
      followedCount: 1,
      highlights: drivers.slice(0, 5).map((d) => `${d.pos}.${d.code}`),
      f1: {
        gpName: `F1 ${gpShort}`,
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
      statusDetail: `下站预告 · ${gpShort}`,
      isFollowed: true,
      followedCount: 1,
      highlights: [`下站：${gpShort}`],
      f1: {
        gpName: `F1 ${gpShort}`,
        gpShort,
        sessionCode: '大奖赛',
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
  if (headerComp && sport !== 'f1') {
    const comps = headerComp.competitors ?? []
    const st = mapState(headerComp?.status?.type?.state, headerComp?.status?.type?.completed)
    const fallbackT = formatShortTime(String(headerComp?.date ?? ''), tzOffsetMinutes, Date.now())
    const statusZh = cleanLiveShortDetail(sport, headerComp?.status, fallbackT, st)
    if (comps.length >= 2) {
      const h = comps.find((c: any) => c.homeAway === 'home') ?? comps[0]
      const a = comps.find((c: any) => c.homeAway === 'away') ?? comps[1]
      const left = sport === 'soccer' ? h : a
      const right = sport === 'soccer' ? a : h
      const lZh = resolveTeamZhName(
        sport,
        String(left?.id ?? left?.team?.id ?? ''),
        left?.team?.shortDisplayName || left?.team?.displayName,
        left?.team?.abbreviation,
      )
      const rZh = resolveTeamZhName(
        sport,
        String(right?.id ?? right?.team?.id ?? ''),
        right?.team?.shortDisplayName || right?.team?.displayName,
        right?.team?.abbreviation,
      )
      const sep = sport === 'soccer' ? 'vs' : '@'
      const matchup = st === 'pre' ? `${lZh} ${sep} ${rZh}` : `${lZh} ${readScore(left?.score)}-${readScore(right?.score)} ${rZh}`
      lines.push(`${toLeagueTag(sport, leagueSlug)} · ${matchup}`)
      lines.push(`状态：${st === 'in' ? `进行中 ${statusZh}` : statusZh}`)
    }
  }

  // Soccer key events
  if (sport === 'soccer' && Array.isArray(data?.keyEvents)) {
    const keyEvents = data.keyEvents.filter(
      (k: any) => k?.scoringPlay || /goal|red card/i.test(String(k?.type?.text ?? '')),
    )
    if (keyEvents.length) {
      lines.push('--- 关键事件 ---')
      for (const ke of keyEvents.slice(0, 8)) {
        const clk = ke?.clock?.displayValue ?? ''
        const isRed = /red card/i.test(String(ke?.type?.text ?? ''))
        const who = ke?.participants?.[0]?.athlete?.shortName || ke?.shortText || ke?.text || ''
        const tag = isRed ? '红牌' : ke?.scoringPlay ? '进球' : ''
        const row = `${clk ? `${clk} ` : ''}${tag ? `[${tag}] ` : ''}${String(who).replace(/\s+/g, ' ').trim()}`.slice(0, 44)
        if (row) {
          lines.push(row)
          highlights.push(row)
        }
      }
    }
  }

  // Ball sports top performers
  if (sport !== 'f1' && Array.isArray(data?.leaders) && data.leaders.length) {
    lines.push('--- 数据领先 ---')
    for (const teamBlock of data.leaders.slice(0, 2)) {
      const tZh = resolveTeamZhName(
        sport,
        String(teamBlock?.team?.id ?? ''),
        teamBlock?.team?.shortDisplayName || teamBlock?.team?.displayName,
        teamBlock?.team?.abbreviation,
      )
      const cats = Array.isArray(teamBlock?.leaders) ? teamBlock.leaders.slice(0, 2) : []
      for (const cat of cats) {
        const top = cat?.leaders?.[0]
        if (!top) continue
        const name = top?.athlete?.shortName ?? top?.athlete?.displayName ?? ''
        const val = top?.displayValue ?? ''
        const rawCat = String(cat?.shortDisplayName ?? cat?.displayName ?? '')
        const catZh =
          rawCat === 'PTS' || rawCat === 'Pts'
            ? '得分'
            : rawCat === 'REB' || rawCat === 'Reb'
              ? '篮板'
              : rawCat === 'AST' || rawCat === 'Ast'
                ? '助攻'
                : rawCat === 'YDS'
                  ? '码'
                  : rawCat
        if (name && val) {
          const row = `${tZh} ${name}：${val} ${catZh}`.trim()
          lines.push(row)
          highlights.push(row)
        }
      }
    }
  }

  const startIso = headerComp?.date
  if (startIso) lines.push(`时间：${formatShortTime(startIso, tzOffsetMinutes, Date.now())}`)

  return { lines, highlights }
}
