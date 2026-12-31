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

function translateNflLeaderSummary(rawVal: string, rawCat: string): string {
  const clean = rawVal.replace(/,/g, '').trim()
  const yds = clean.match(/(\d+)\s*YDS/i)?.[1]
  const td = clean.match(/(\d+)\s*TD/i)?.[1]
  const ints = clean.match(/(\d+)\s*INT/i)?.[1]
  const rec = clean.match(/(\d+)\s*REC/i)?.[1]
  const car = clean.match(/(\d+)\s*CAR/i)?.[1]

  const isPass = /pass/i.test(rawCat) || /\d+\/\d+/.test(clean)
  const isRush = /rush/i.test(rawCat) || Boolean(car)
  const isRec = /rec/i.test(rawCat) || Boolean(rec)

  const parts: string[] = []
  if (isPass) parts.push('传球')
  else if (isRush) parts.push('冲球')
  else if (isRec) parts.push('接球')

  if (yds) parts.push(`${yds}码`)
  if (td) parts.push(`${td}达阵`)
  if (ints && isPass) parts.push(`${ints}抄截`)
  if (parts.length >= 2) return parts.join(' ')
  return clean.slice(0, 28)
}

function translateSoccerEventNote(rawType: string, rawText: string): { kind: string; note: string } {
  const t = `${rawType} ${rawText}`.toLowerCase()
  if (/red card/i.test(t)) return { kind: '红牌', note: '红牌' }
  if (/own goal/i.test(t)) return { kind: '进球', note: '乌龙' }
  if (/penalty/i.test(t)) return { kind: '进球', note: '点球' }
  if (/header/i.test(t)) return { kind: '进球', note: '头球' }
  if (/free[- ]?kick/i.test(t)) return { kind: '进球', note: '任意球' }
  return { kind: '进球', note: '' }
}

function cleanSoccerPlayerName(rawText: string, participantName?: string): string {
  if (participantName && participantName.trim()) return participantName.trim()
  return rawText
    .replace(/\b(Goal|Own Goal|Penalty|Scored|Header|Free[- ]?kick|Red Card|Yellow Card|Second Yellow)\b/gi, '')
    .replace(/[-–—·:,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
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
      const cat = String(primary?.shortDisplayName ?? primary?.name ?? '').trim()
      if (last && val) {
        if (sport === 'nba') {
          out.push(`${last} ${val}分`)
        } else if (sport === 'nfl') {
          out.push(`${last} ${translateNflLeaderSummary(val, cat)}`)
        } else {
          out.push(`${last} ${val}`.trim())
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
      `F1 · ${gpShort} · ${sessionCode}${laps ? ` (${laps}圈)` : ''}`,
      `状态：${item.statusShort}  开赛：${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`,
    ]
    if (drivers.length) {
      detailLines.push('--- 车手排名 (P1-P12) ---')
      const page1Drivers = drivers.slice(0, 12)
      for (let i = 0; i < page1Drivers.length; i += 2) {
        const left = page1Drivers[i]
        const right = page1Drivers[i + 1]
        const lStr = `P${String(left.pos).padStart(2, '0')} ${left.code} ${left.name.split(' ').slice(-1)[0].slice(0, 9).padEnd(9, ' ')}`
        const rStr = right
          ? `  P${String(right.pos).padStart(2, '0')} ${right.code} ${right.name.split(' ').slice(-1)[0].slice(0, 9)}`
          : ''
        detailLines.push((lStr + rStr).trimEnd())
      }
      const page2Drivers = drivers.slice(12)
      if (page2Drivers.length) {
        detailLines.push('===PAGE===')
        detailLines.push(`F1 · ${gpShort} · 车手排名 (P13-P${drivers.length})`)
        detailLines.push('---')
        for (let i = 0; i < page2Drivers.length; i += 2) {
          const left = page2Drivers[i]
          const right = page2Drivers[i + 1]
          const lStr = `P${String(left.pos).padStart(2, '0')} ${left.code} ${left.name.split(' ').slice(-1)[0].slice(0, 9).padEnd(9, ' ')}`
          const rStr = right
            ? `  P${String(right.pos).padStart(2, '0')} ${right.code} ${right.name.split(' ').slice(-1)[0].slice(0, 9)}`
            : ''
          detailLines.push((lStr + rStr).trimEnd())
        }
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

function getStatMap(teamBlock: any): Map<string, string> {
  const map = new Map<string, string>()
  const stats = Array.isArray(teamBlock?.statistics) ? teamBlock.statistics : []
  for (const s of stats) {
    if (s?.name && s?.displayValue !== undefined) {
      map.set(String(s.name), String(s.displayValue))
    }
  }
  return map
}

function getTeamBoxStats(data: any, leftId: string, rightId: string): { left: Map<string, string>; right: Map<string, string> } {
  const teams: any[] = Array.isArray(data?.boxscore?.teams) ? data.boxscore.teams : []
  const lTeam = teams.find((t) => String(t?.team?.id ?? '') === leftId)
  const rTeam = teams.find((t) => String(t?.team?.id ?? '') === rightId)
  return { left: getStatMap(lTeam), right: getStatMap(rTeam) }
}

function formatPct(raw?: string): string {
  if (!raw) return '-'
  const n = Number(raw)
  if (!Number.isFinite(n)) return raw.includes('%') ? raw : `${raw}%`
  if (n > 0 && n <= 1) return `${Math.round(n * 100)}%`
  return `${Math.round(n)}%`
}

function formatRecordZh(sport: SportKey, rawRec?: string): string {
  if (!rawRec) return ''
  if (sport === 'soccer') {
    const m = rawRec.match(/^(\d+)-(\d+)-(\d+)$/)
    if (m) return `${m[1]}胜${m[2]}平${m[3]}负`
  }
  return rawRec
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
  if (!headerComp || sport === 'f1') {
    return { lines, highlights }
  }

  const comps: any[] = Array.isArray(headerComp.competitors) ? headerComp.competitors : []
  if (comps.length < 2) return { lines, highlights }

  const st = mapState(headerComp?.status?.type?.state, headerComp?.status?.type?.completed)
  const startIso = String(headerComp?.date ?? '')
  const fallbackT = formatShortTime(startIso, tzOffsetMinutes, Date.now())
  const statusShort = cleanLiveShortDetail(sport, headerComp?.status, fallbackT, st)
  const statusDisplay =
    st === 'in'
      ? `进行中 ${statusShort}`
      : st === 'post'
        ? `${statusShort} ${formatShortDate(startIso, tzOffsetMinutes)}`.trim()
        : statusShort

  const rawHome = comps.find((c) => c.homeAway === 'home') ?? comps[0]
  const rawAway = comps.find((c) => c.homeAway === 'away') ?? comps[1]
  const left = sport === 'soccer' ? rawHome : rawAway
  const right = sport === 'soccer' ? rawAway : rawHome
  const sep = sport === 'soccer' ? 'vs' : '@'

  const leftId = String(left?.id ?? left?.team?.id ?? '')
  const rightId = String(right?.id ?? right?.team?.id ?? '')
  const lZh = resolveTeamZhName(sport, leftId, left?.team?.shortDisplayName || left?.team?.displayName, left?.team?.abbreviation)
  const rZh = resolveTeamZhName(sport, rightId, right?.team?.shortDisplayName || right?.team?.displayName, right?.team?.abbreviation)
  const lScore = readScore(left?.score)
  const rScore = readScore(right?.score)

  const matchup = st === 'pre' ? `${lZh} ${sep} ${rZh}` : `${lZh} ${lScore || '0'}-${rScore || '0'} ${rZh}`
  const lRec = formatRecordZh(sport, left?.record?.[0]?.summary)
  const rRec = formatRecordZh(sport, right?.record?.[0]?.summary)

  // Header overview (always top of Page 1)
  lines.push(`${matchup}   ${statusDisplay}`)
  if (lRec || rRec) {
    const lTag = sport === 'soccer' ? '主' : '客'
    const rTag = sport === 'soccer' ? '客' : '主'
    lines.push(`${lTag} ${lZh}${lRec ? `(${lRec})` : ''}  ${rTag} ${rZh}${rRec ? `(${rRec})` : ''}`)
  }

  // Linescores (NBA / NFL / MLB)
  const lLs = extractLinescores(left)
  const rLs = extractLinescores(right)
  if ((sport === 'nba' || sport === 'nfl') && lLs.length && rLs.length) {
    const n = Math.min(lLs.length, rLs.length, 5)
    const qs: string[] = []
    for (let i = 0; i < n; i++) {
      const qLabel = i < 4 ? `Q${i + 1}` : `OT${i - 3}`
      qs.push(`${qLabel} ${lLs[i]}-${rLs[i]}`)
    }
    lines.push(`各节  ${qs.join('  ')}`)
  } else if (sport === 'mlb' && lLs.length && rLs.length) {
    lines.push(`${lZh}：${lLs.join(' ')}`)
    lines.push(`${rZh}：${rLs.join(' ')}`)
  }

  const { left: lStat, right: rStat } = getTeamBoxStats(data, leftId, rightId)

  // ── 1. NBA Rich Detail (Page 1: Team Stats | Page 2: Top Players Box Score) ──
  if (sport === 'nba' && st !== 'pre') {
    if (lStat.size && rStat.size) {
      lines.push(`--- 球队统计（${lZh} / ${rZh}）---`)
      const fgL = lStat.get('fieldGoalPct')
      const fgR = rStat.get('fieldGoalPct')
      const tpL = lStat.get('threePointFieldGoalPct')
      const tpR = rStat.get('threePointFieldGoalPct')
      if (fgL && fgR) {
        lines.push(`命中 ${formatPct(fgL)}-${formatPct(fgR)}   三分 ${formatPct(tpL)}-${formatPct(tpR)}`)
      }
      const ftL = lStat.get('freeThrowPct')
      const ftR = rStat.get('freeThrowPct')
      const rebL = lStat.get('totalRebounds')
      const rebR = rStat.get('totalRebounds')
      if (rebL && rebR) {
        lines.push(`罚球 ${formatPct(ftL)}-${formatPct(ftR)}   篮板 ${rebL}-${rebR}`)
      }
      const astL = lStat.get('assists')
      const astR = rStat.get('assists')
      const toL = lStat.get('turnovers')
      const toR = rStat.get('turnovers')
      if (astL && astR) {
        lines.push(`助攻 ${astL}-${astR}   失误 ${toL ?? '-'}-${toR ?? '-'}`)
      }
      const stlL = lStat.get('steals')
      const stlR = rStat.get('steals')
      const blkL = lStat.get('blocks')
      const blkR = rStat.get('blocks')
      const paintL = lStat.get('pointsInPaint')
      const paintR = rStat.get('pointsInPaint')
      if (stlL && blkL) {
        const extra = paintL && paintR ? `   内线 ${paintL}-${paintR}` : ''
        lines.push(`抢断 ${stlL}-${stlR}   盖帽 ${blkL}-${blkR}${extra}`)
      }
    }

    // Page 2: Top 3 players from each team (PTS / REB / AST / FG)
    const playerBlocks: any[] = Array.isArray(data?.boxscore?.players) ? data.boxscore.players : []
    if (playerBlocks.length) {
      const orderedIds = [leftId, rightId]
      const page2: string[] = []
      for (const tid of orderedIds) {
        const block = playerBlocks.find((b) => String(b?.team?.id ?? '') === tid)
        const statGroup = block?.statistics?.[0]
        if (!statGroup || !Array.isArray(statGroup.athletes)) continue
        const labels: string[] = Array.isArray(statGroup.labels) ? statGroup.labels : []
        const iPts = labels.indexOf('PTS')
        const iReb = labels.indexOf('REB')
        const iAst = labels.indexOf('AST')
        const iFg = labels.indexOf('FG')
        if (iPts < 0) continue

        const ranked = statGroup.athletes
          .filter((a: any) => Array.isArray(a?.stats) && a.stats.length > iPts && a.stats[iPts] !== '--')
          .map((a: any) => ({
            name: String(a?.athlete?.shortName ?? a?.athlete?.displayName ?? '').trim(),
            pts: Number(a.stats[iPts]) || 0,
            reb: iReb >= 0 ? a.stats[iReb] : '0',
            ast: iAst >= 0 ? a.stats[iAst] : '0',
            fg: iFg >= 0 ? a.stats[iFg] : '',
          }))
          .sort((a: any, b: any) => b.pts - a.pts)
          .slice(0, 3)

        if (ranked.length) {
          if (page2.length) page2.push('---')
          const teamLabel = tid === leftId ? lZh : rZh
          page2.push(`${teamLabel} 主要球员`)
          for (const p of ranked) {
            const row = `${p.name}  ${p.pts}分 ${p.reb}板 ${p.ast}助${p.fg ? `  ${p.fg}` : ''}`
            page2.push(row)
            highlights.push(`${teamLabel} ${p.name} ${p.pts}分`)
          }
        }
      }
      if (page2.length) {
        lines.push('===PAGE===')
        lines.push(...page2)
      }
    }
  }

  // ── 2. Soccer Rich Detail (Page 1: Match Stats + Top Goals | Page 2: Remaining Goals + Formations) ──
  if (sport === 'soccer' && st !== 'pre') {
    if (lStat.size && rStat.size) {
      lines.push(`--- 比赛数据（${lZh} / ${rZh}）---`)
      const posL = lStat.get('possessionPct')
      const posR = rStat.get('possessionPct')
      const shL = lStat.get('totalShots')
      const shR = rStat.get('totalShots')
      const sotL = lStat.get('shotsOnTarget')
      const sotR = rStat.get('shotsOnTarget')
      if (posL && posR) {
        const shotsPart = shL && shR ? `  射门 ${shL}-${shR}` : ''
        const sotPart = sotL && sotR ? `(射正${sotL}-${sotR})` : ''
        lines.push(`控球 ${Math.round(Number(posL))}%-${Math.round(Number(posR))}%${shotsPart}${sotPart}`)
      }
      const corL = lStat.get('wonCorners')
      const corR = rStat.get('wonCorners')
      const savL = lStat.get('saves')
      const savR = rStat.get('saves')
      const ycL = lStat.get('yellowCards')
      const ycR = rStat.get('yellowCards')
      const rcL = lStat.get('redCards')
      const rcR = rStat.get('redCards')
      const stats2: string[] = []
      if (corL && corR) stats2.push(`角球 ${corL}-${corR}`)
      if (savL && savR) stats2.push(`扑救 ${savL}-${savR}`)
      if (ycL && ycR) stats2.push(`黄牌 ${ycL}-${ycR}`)
      if ((rcL && rcL !== '0') || (rcR && rcR !== '0')) stats2.push(`红牌 ${rcL ?? 0}-${rcR ?? 0}`)
      if (stats2.length) lines.push(stats2.join('  '))

      const passL = lStat.get('passPct')
      const passR = rStat.get('passPct')
      const foulL = lStat.get('foulsCommitted')
      const foulR = rStat.get('foulsCommitted')
      const offL = lStat.get('offsides')
      const offR = rStat.get('offsides')
      const stats3: string[] = []
      if (passL && passR) stats3.push(`传球 ${formatPct(passL)}-${formatPct(passR)}`)
      if (foulL && foulR) stats3.push(`犯规 ${foulL}-${foulR}`)
      if (offL && offR) stats3.push(`越位 ${offL}-${offR}`)
      if (stats3.length) lines.push(stats3.join('  '))
    }

    // Goals & Red Cards with exact team attribution
    const keyEvents: any[] = Array.isArray(data?.keyEvents)
      ? data.keyEvents.filter((k: any) => k?.scoringPlay || /red card/i.test(String(k?.type?.text ?? '')))
      : []
    if (keyEvents.length) {
      lines.push('--- 进球与红牌 ---')
      for (const ke of keyEvents.slice(0, 10)) {
        const clk = String(ke?.clock?.displayValue ?? '').trim()
        const evTeamId = String(ke?.team?.id ?? '')
        const evTeamZh = evTeamId === leftId ? lZh : evTeamId === rightId ? rZh : ''
        const { kind, note } = translateSoccerEventNote(String(ke?.type?.text ?? ''), String(ke?.shortText ?? ''))
        const who = cleanSoccerPlayerName(
          String(ke?.shortText ?? ke?.text ?? ''),
          ke?.participants?.[0]?.athlete?.shortName,
        )
        const suffix = kind === '红牌' ? ' [红牌]' : note ? ` (${note})` : ''
        const row = `${clk ? `${clk} ` : ''}${evTeamZh ? `${evTeamZh} · ` : ''}${who}${suffix}`.trim()
        if (row) {
          lines.push(row)
          highlights.push(row)
        }
      }
    }

    // Formations if available
    const rosters: any[] = Array.isArray(data?.rosters) ? data.rosters : []
    const hForm = rosters.find((r) => r?.homeAway === 'home')?.formation
    const aForm = rosters.find((r) => r?.homeAway === 'away')?.formation
    if (hForm || aForm) {
      lines.push(`阵型：${lZh} ${hForm || '-'}  /  ${rZh} ${aForm || '-'}`)
    }
  }

  // ── 3. NFL Rich Detail (Team Yards/Turnovers + Scoring Plays or Pre-game Leaders) ──
  if (sport === 'nfl' && st !== 'pre') {
    if (lStat.size && rStat.size) {
      lines.push(`--- 球队统计（${lZh} / ${rZh}）---`)
      const totL = lStat.get('totalYards')
      const totR = rStat.get('totalYards')
      const passL = lStat.get('netPassingYards')
      const passR = rStat.get('netPassingYards')
      const rushL = lStat.get('rushingYards')
      const rushR = rStat.get('rushingYards')
      if (totL && totR) lines.push(`总码数 ${totL}-${totR}  传球 ${passL ?? '-'}-${passR ?? '-'}`)
      const fdL = lStat.get('firstDowns')
      const fdR = rStat.get('firstDowns')
      const toL = lStat.get('turnovers')
      const toR = rStat.get('turnovers')
      if (rushL && rushR) lines.push(`冲球 ${rushL}-${rushR}  首攻 ${fdL ?? '-'}-${fdR ?? '-'}  失误 ${toL ?? 0}-${toR ?? 0}`)
    }

    const scoringPlays: any[] = Array.isArray(data?.scoringPlays) ? data.scoringPlays : []
    if (scoringPlays.length) {
      lines.push('--- 得分回合 ---')
      for (const sp of scoringPlays.slice(-6)) {
        const q = sp?.period?.number ? `Q${sp.period.number}` : ''
        const clk = sp?.clock?.displayValue ?? ''
        const tid = String(sp?.team?.id ?? '')
        const tZh = tid === leftId ? lZh : tid === rightId ? rZh : ''
        const typeAbbr = String(sp?.type?.abbreviation ?? '')
        const typeZh = typeAbbr === 'TD' ? '达阵' : typeAbbr === 'FG' ? '射门' : typeAbbr === 'SF' ? '安全分' : typeAbbr
        const sc = `${sp?.awayScore ?? ''}-${sp?.homeScore ?? ''}`
        lines.push(`${q} ${clk} ${tZh} ${typeZh} (${sc})`.replace(/\s+/g, ' ').trim())
      }
    }
  }

  // ── 4. Pre-game or fallback Season Leaders (cleanly translated to Chinese) ──
  if (st === 'pre' && Array.isArray(data?.leaders) && data.leaders.length) {
    lines.push('--- 赛季核心数据 ---')
    for (const teamBlock of data.leaders.slice(0, 2)) {
      const tid = String(teamBlock?.team?.id ?? '')
      const tZh = resolveTeamZhName(
        sport,
        tid,
        teamBlock?.team?.shortDisplayName || teamBlock?.team?.displayName,
        teamBlock?.team?.abbreviation,
      )
      const cats = Array.isArray(teamBlock?.leaders) ? teamBlock.leaders.slice(0, 2) : []
      for (const cat of cats) {
        const top = cat?.leaders?.[0]
        if (!top) continue
        const name = String(top?.athlete?.shortName ?? top?.athlete?.displayName ?? '').trim()
        const rawVal = String(top?.displayValue ?? '').trim()
        const rawCat = String(cat?.displayName ?? cat?.shortDisplayName ?? '').trim()
        if (!name || !rawVal) continue

        let valZh = rawVal
        if (sport === 'nfl') {
          valZh = translateNflLeaderSummary(rawVal, rawCat)
        } else if (sport === 'nba') {
          const catZh = /point/i.test(rawCat) ? '分' : /rebound/i.test(rawCat) ? '板' : /assist/i.test(rawCat) ? '助' : ''
          valZh = `${rawVal}${catZh}`
        } else if (sport === 'soccer') {
          const catZh = /goal/i.test(rawCat) ? '球' : /assist/i.test(rawCat) ? '助' : /shot/i.test(rawCat) ? '射门' : /pass/i.test(rawCat) ? '传球' : ''
          valZh = `${rawVal}${catZh}`
        }
        const row = `${tZh} ${name}：${valZh}`
        lines.push(row)
        highlights.push(row)
      }
    }
  }

  if (startIso) {
    lines.push(`开赛时间：${formatShortTime(startIso, tzOffsetMinutes, Date.now())}`)
  }

  return { lines, highlights }
}
