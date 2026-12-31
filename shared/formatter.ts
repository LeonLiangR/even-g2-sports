import { buildMatchFormatting, formatShortDate, formatShortTime, formatUpdatedDisplay } from './espn'
import type {
  LaneTelemetry,
  MatchItem,
  SportKey,
  SportsFeedPayload,
  WatchlistConfig,
  WidgetSlots,
} from './types'
import { CARD_INNER_PX, EXPANDED_INNER_PX, truncatePx } from './zh-names'

function matchPriorityScore(item: MatchItem, nowMs: number): number {
  const startMs = Date.parse(item.startTime)
  const validMs = Number.isFinite(startMs) ? startMs : nowMs
  const deltaHours = (validMs - nowMs) / 3_600_000
  const derbyBonus = item.followedCount >= 2 ? -5 : 0

  if (item.state === 'in') {
    return 0 + derbyBonus + Math.max(-2, Math.min(2, deltaHours))
  }
  if (item.state === 'pre' && deltaHours >= -0.5 && deltaHours <= 24) {
    return 100 + derbyBonus + Math.max(0, deltaHours)
  }
  if (item.state === 'post' && deltaHours >= -36) {
    return 200 + derbyBonus + Math.abs(deltaHours)
  }
  if (item.state === 'pre' && deltaHours > 24 && deltaHours <= 336) {
    return 300 + derbyBonus + deltaHours
  }
  return 1000 + Math.abs(deltaHours)
}

export function sortMatchesByPriority(items: MatchItem[], nowMs: number): MatchItem[] {
  return [...items].sort((a, b) => matchPriorityScore(a, nowMs) - matchPriorityScore(b, nowMs))
}

function formatCardSlot(item: MatchItem, tzOffsetMinutes: number, nowMs: number): string {
  if (item.sport === 'f1' && item.f1) {
    const { gpShort, sessionCode, laps, drivers } = item.f1
    const top3 = drivers
      .slice(0, 3)
      .map((d) => `${d.pos}.${d.code}`)
      .join(' ')
    const status =
      item.state === 'in'
        ? `进行中 ${sessionCode}${laps ? ` 第${laps}圈` : ''}`
        : item.state === 'post'
          ? `${sessionCode} 完赛`
          : formatShortTime(item.startTime, tzOffsetMinutes, nowMs)
    const l1 = truncatePx(`F1 ${gpShort} · ${status}`, CARD_INNER_PX)
    const l2 = truncatePx(top3 || item.statusDetail || gpShort, CARD_INNER_PX)
    return `${l1}\n${l2}`
  }

  const home = item.home!
  const away = item.away!
  const left = item.sport === 'soccer' ? home : away
  const right = item.sport === 'soccer' ? away : home
  const vsSep = item.sport === 'soccer' ? 'vs' : '@'

  const l1Raw =
    item.state === 'pre'
      ? `${left.abbr} ${vsSep} ${right.abbr}`
      : `${left.abbr} ${left.score || '0'}-${right.score || '0'} ${right.abbr}`

  const status =
    item.state === 'in'
      ? `进行中 ${item.statusShort}`
      : item.state === 'post'
        ? `${item.statusShort} ${formatShortDate(item.startTime, tzOffsetMinutes)}`.trim()
        : formatShortTime(item.startTime, tzOffsetMinutes, nowMs)

  const l1 = truncatePx(l1Raw, CARD_INNER_PX)
  const l2 = truncatePx(`${item.leagueTag} · ${status}`, CARD_INNER_PX)
  return `${l1}\n${l2}`
}

function formatExpandedSlot(item: MatchItem, tzOffsetMinutes: number, nowMs: number): string {
  if (item.sport === 'f1' && item.f1) {
    const { gpShort, gpName, sessionCode, laps, drivers } = item.f1
    const status =
      item.state === 'in'
        ? `进行中 ${sessionCode}${laps ? ` 第${laps}圈` : ''}`
        : item.state === 'post'
          ? `${sessionCode} 完赛${laps ? ` (${laps}圈)` : ''}`
          : `${sessionCode} · ${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`
    const l1 = truncatePx(`[F1] ${gpShort} · ${status}`, EXPANDED_INNER_PX)
    const top5 = drivers
      .slice(0, 5)
      .map((d) => `${d.pos}.${d.code}`)
      .join('  ')
    const l2 = truncatePx(top5 || gpName, EXPANDED_INNER_PX)
    return `${l1}\n${l2}`
  }

  const home = item.home!
  const away = item.away!
  const left = item.sport === 'soccer' ? home : away
  const right = item.sport === 'soccer' ? away : home
  const vsSep = item.sport === 'soccer' ? 'vs' : '@'

  const matchup =
    item.state === 'pre'
      ? `${left.abbr} ${vsSep} ${right.abbr}`
      : `${left.abbr} ${left.score || '0'}-${right.score || '0'} ${right.abbr}`

  const status =
    item.state === 'in'
      ? `进行中 ${item.statusShort}`
      : item.state === 'post'
        ? `${item.statusShort} ${formatShortDate(item.startTime, tzOffsetMinutes)}`.trim()
        : formatShortTime(item.startTime, tzOffsetMinutes, nowMs)

  const l1 = truncatePx(`[${item.leagueTag}] ${matchup} · ${status}`, EXPANDED_INNER_PX)

  const parts: string[] = []
  if ((item.sport === 'nba' || item.sport === 'nfl') && left.linescores?.length && right.linescores?.length) {
    const n = Math.min(left.linescores.length, right.linescores.length, 4)
    const qs: string[] = []
    for (let i = 0; i < n; i++) {
      qs.push(`${left.linescores[i]}-${right.linescores[i]}`)
    }
    parts.push(`各节 ${qs.join('/')}`)
  }
  if (item.highlights.length) {
    parts.push(item.highlights.slice(0, 2).join('，'))
  }
  const fallbackLine2 =
    item.state === 'pre'
      ? `开赛时间：${formatShortTime(item.startTime, tzOffsetMinutes, nowMs)}`
      : `${item.leagueTag} · ${left.abbr} ${vsSep} ${right.abbr}`
  const l2 = truncatePx(parts.length ? parts.join(' | ') : fallbackLine2, EXPANDED_INNER_PX)

  return `${l1}\n${l2}`
}

export function buildWidgetSlots(sortedItems: MatchItem[], tzOffsetMinutes: number, nowMs: number): WidgetSlots {
  const top4 = sortedItems.slice(0, 4)
  const fallbackCard = (idx: number) =>
    idx === 0 ? '实时比分\n近期暂无关注赛事' : '—\n待机中'
  const fallbackExp = (idx: number) =>
    idx === 0 ? '[实时比分] 当前窗口暂无关注赛事\n智能调度休眠中 · 0 上游请求' : '—\n持续监控关注赛程'

  const cards = [0, 1, 2, 3].map((i) =>
    top4[i] ? formatCardSlot(top4[i], tzOffsetMinutes, nowMs) : fallbackCard(i),
  )
  const exps = [0, 1, 2, 3].map((i) =>
    top4[i] ? formatExpandedSlot(top4[i], tzOffsetMinutes, nowMs) : fallbackExp(i),
  )

  return {
    card1: cards[0],
    card2: cards[1],
    card3: cards[2],
    card4: cards[3],
    exp1: exps[0],
    exp2: exps[1],
    exp3: exps[2],
    exp4: exps[3],
  }
}

export function computeNextPollSec(scheduler: Record<SportKey, LaneTelemetry>, nowMs: number): number {
  const lanes = Object.values(scheduler)
  if (lanes.some((l) => l.mode === 'LIVE')) return 25
  if (lanes.some((l) => l.mode === 'PRE')) return 120

  let soonestSec = 600
  for (const lane of lanes) {
    if (!lane.nextKickoff) continue
    const ms = Date.parse(lane.nextKickoff)
    if (!Number.isFinite(ms)) continue
    const secUntilWake = Math.floor((ms - 5 * 60_000 - nowMs) / 1000)
    if (secUntilWake > 30 && secUntilWake < soonestSec) {
      soonestSec = secUntilWake
    }
  }
  return Math.max(30, Math.min(600, soonestSec))
}

export function assembleFeedPayload(opts: {
  items: MatchItem[]
  scheduler: Record<SportKey, LaneTelemetry>
  watchlist: WatchlistConfig
  source: SportsFeedPayload['source']
  nowMs?: number
}): SportsFeedPayload {
  const nowMs = opts.nowMs ?? Date.now()
  const tz = opts.watchlist.tzOffsetMinutes
  const formatted = opts.items.map((m) => buildMatchFormatting(m, tz, nowMs))
  const sorted = sortMatchesByPriority(formatted, nowMs)
  const liveCount = sorted.filter((m) => m.state === 'in').length

  return {
    schemaVersion: 2,
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtDisplay: formatUpdatedDisplay(nowMs, tz),
    source: opts.source,
    nextPollSec: computeNextPollSec(opts.scheduler, nowMs),
    liveCount,
    widget: buildWidgetSlots(sorted, tz, nowMs),
    items: sorted.slice(0, 32),
    scheduler: opts.scheduler,
    watchlist: opts.watchlist,
  }
}
