import {
  CreateStartUpPageContainer,
  MenuContainerProperty,
  MenuItemProperty,
  OsEventTypeList,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'
import { measureTextWrap, pxTruncate } from '@evenrealities/pretext'
import type { FilterKey, MatchItem, SportsFeedPayload } from '../shared/types'
import { CHANNELS, MENU_REFRESH_ID } from './config'

type ReaderScreen = 'list' | 'detail'

const BODY_WIDTH = 556 // 576 - 2*10 margins
const BODY_MAX_LINES = 9 // 9 * 27px = 243px inside 250px container (zero overflow)
const BLE_CALL_TIMEOUT_MS = 5000

const SAME_DIR_SCROLL_DEBOUNCE_MS = 240
const CHANGE_DIR_SCROLL_DEBOUNCE_MS = 50
const SCROLL_SUPPRESS_AFTER_TEXT_MS = 80
const TAP_COOLDOWN_MS = 220

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`BLE timeout: ${label}`)), BLE_CALL_TIMEOUT_MS)
    }),
  ])
}

function wrapLines(text: string, maxWidth: number): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []
  const paragraphs = normalized.split('\n')
  const out: string[] = []

  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    let rest = para
    while (rest.length > 0) {
      if (measureTextWrap(rest, maxWidth).lineCount <= 1) {
        out.push(rest)
        break
      }
      let lo = 1
      let hi = rest.length
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (measureTextWrap(rest.slice(0, mid), maxWidth).lineCount <= 1) {
          lo = mid
        } else {
          hi = mid - 1
        }
      }
      out.push(rest.slice(0, lo))
      rest = rest.slice(lo).trimStart()
    }
  }
  return out
}

let cachedDivider: string | null = null
function getDividerRule(): string {
  if (cachedDivider) return cachedDivider
  let lo = 8
  let hi = 80
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measureTextWrap('─'.repeat(mid), BODY_WIDTH - 4).lineCount <= 1) {
      lo = mid
    } else {
      hi = mid - 1
    }
  }
  cachedDivider = '─'.repeat(Math.max(8, lo))
  return cachedDivider
}

function formatScoreRowLines(item: MatchItem, selected: boolean): string[] {
  const firstPrefix = selected ? '> ' : '  '
  const contPrefix = '  '
  const prefixW = measureTextWrap('> ', BODY_WIDTH).lineWidths[0] ?? 20
  const innerW = BODY_WIDTH - prefixW - 4

  const l1 = pxTruncate(item.glassesLine1, innerW)
  const l2 = pxTruncate(item.glassesLine2, innerW)
  return [`${firstPrefix}${l1}`, `${contPrefix}${l2}`]
}

function buildContextMenu(): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: [
      ...CHANNELS.map((c) => new MenuItemProperty({ itemID: c.menuId, itemName: c.label })),
      new MenuItemProperty({ itemID: MENU_REFRESH_ID, itemName: '刷新比分' }),
    ],
  })
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * Flicker-free 3-container Even G2 Live Scoreboard Reader (`ev` + `hdr` + `body`).
 * - List view: 2-line match blocks separated by hairline dividers (3 matches per screen).
 * - Detail view: paginated box score / scoring events / F1 full grid; fetches live detail on tap.
 * - Context menu: ALL / NBA / SOCCER / NFL / MLB / F1 / REFRESH.
 */
export class G2SportsReader {
  private readonly bridge: EvenAppBridge
  private readonly onRequestRefresh: (force: boolean) => Promise<void>
  private readonly onFilterChanged: (filter: FilterKey) => void
  private readonly onFetchDetail: (item: MatchItem) => Promise<string[] | null>

  private payload: SportsFeedPayload | null = null
  private filter: FilterKey = 'all'
  private screen: ReaderScreen = 'list'
  private selectedIndex = 0
  private viewportStart = 0
  private detailPages: string[] = []
  private detailPageIndex = 0
  private detailMatchId: string | null = null
  private detailLoading = false
  private enrichedDetailCache = new Map<string, string[]>()

  private started = false
  private lastRefreshAt = 0
  private lastTextUpdateAt = 0
  private lastScrollAt = 0
  private lastScrollDir: 'up' | 'down' | null = null
  private lastTapAt = 0

  private renderQueue: Promise<void> = Promise.resolve()
  private unsubscribe: (() => void) | null = null

  constructor(opts: {
    bridge: EvenAppBridge
    initialFilter: FilterKey
    initialPayload?: SportsFeedPayload | null
    onRequestRefresh: (force: boolean) => Promise<void>
    onFilterChanged: (filter: FilterKey) => void
    onFetchDetail: (item: MatchItem) => Promise<string[] | null>
  }) {
    this.bridge = opts.bridge
    this.filter = opts.initialFilter
    this.payload = opts.initialPayload ?? null
    this.onRequestRefresh = opts.onRequestRefresh
    this.onFilterChanged = opts.onFilterChanged
    this.onFetchDetail = opts.onFetchDetail
  }

  start(): void {
    if (this.unsubscribe) return
    this.unsubscribe = this.bridge.onEvenHubEvent((event) => {
      this.handleEvent(event)
    })
    this.enqueueRender(() => this.initStartupPage())
  }

  destroy(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  setFilter(filter: FilterKey): void {
    this.filter = filter
    this.screen = 'list'
    this.selectedIndex = 0
    this.viewportStart = 0
    this.detailMatchId = null
    this.onFilterChanged(filter)
    this.enqueueRender(() => this.upgradeCurrentView())
  }

  updateFeed(payload: SportsFeedPayload): void {
    this.payload = payload
    this.lastRefreshAt = Date.now()
    const items = this.getFilteredItems()

    if (this.screen === 'detail' && this.detailMatchId) {
      const idx = items.findIndex((i) => i.id === this.detailMatchId)
      if (idx >= 0) {
        this.selectedIndex = idx
        this.prepareDetailPages(items[idx], this.enrichedDetailCache.get(items[idx].id), false)
      } else {
        this.screen = 'list'
        this.selectedIndex = 0
        this.viewportStart = 0
      }
    } else if (this.selectedIndex >= items.length) {
      this.selectedIndex = 0
      this.viewportStart = 0
    }

    this.enqueueRender(() => this.upgradeCurrentView())
  }

  private getFilteredItems(): MatchItem[] {
    if (!this.payload) return []
    if (this.filter === 'all') return this.payload.items
    return this.payload.items.filter((m) => m.sport === this.filter)
  }

  private getChannelMeta() {
    return CHANNELS.find((c) => c.key === this.filter) ?? CHANNELS[0]
  }

  private formatSectionHeader(raw: string): string {
    const inner = raw.replace(/^-+\s*/, '').replace(/\s*-+$/, '').trim()
    if (!inner) return getDividerRule()
    return pxTruncate(`── ${inner} ──`, BODY_WIDTH)
  }

  private prepareDetailPages(item: MatchItem, extraLines?: string[], resetPage = true): void {
    const rawLines = extraLines && extraLines.length ? extraLines : item.detailLines
    const sections: string[][] = [[]]

    for (const line of rawLines) {
      if (line === '===PAGE===') {
        if (sections[sections.length - 1].length > 0) {
          sections.push([])
        }
        continue
      }
      const curSec = sections[sections.length - 1]
      if (line === '---') {
        curSec.push(getDividerRule())
      } else if (line.startsWith('---')) {
        curSec.push(this.formatSectionHeader(line))
      } else {
        curSec.push(...wrapLines(line, BODY_WIDTH))
      }
    }

    const pages: string[] = []
    for (const sec of sections) {
      if (!sec.length) continue
      for (let i = 0; i < sec.length; i += BODY_MAX_LINES) {
        pages.push(sec.slice(i, i + BODY_MAX_LINES).join('\n'))
      }
    }

    this.detailPages = pages.length ? pages : [item.glassesLine1]
    if (resetPage || this.detailPageIndex >= this.detailPages.length) {
      this.detailPageIndex = 0
    }
  }

  private openDetail(index: number): void {
    const items = this.getFilteredItems()
    if (!items.length) return
    const clamped = ((index % items.length) + items.length) % items.length
    const item = items[clamped]
    this.selectedIndex = clamped
    this.ensureSelectedVisible(items)
    this.screen = 'detail'
    this.detailMatchId = item.id
    const cached = this.enrichedDetailCache.get(item.id)
    this.detailLoading = !cached && item.sport !== 'f1'
    this.prepareDetailPages(item, cached, true)
    this.enqueueRender(() => this.upgradeCurrentView())

    // Always refresh live detail when live, or fetch once when not cached
    if (!cached || item.state === 'in') {
      void this.onFetchDetail(item)
        .then((lines) => {
          if (this.detailMatchId !== item.id) return
          this.detailLoading = false
          if (lines && lines.length) {
            this.enrichedDetailCache.set(item.id, lines)
            if (this.screen === 'detail') {
              this.prepareDetailPages(item, lines, false)
              this.enqueueRender(() => this.upgradeCurrentView())
            }
          } else if (this.screen === 'detail') {
            this.enqueueRender(() => this.upgradeCurrentView())
          }
        })
        .catch(() => {
          if (this.detailMatchId === item.id) {
            this.detailLoading = false
            if (this.screen === 'detail') {
              this.enqueueRender(() => this.upgradeCurrentView())
            }
          }
        })
    }
  }

  private computeVisibleEnd(items: MatchItem[], start: number): number {
    // Each match occupies 2 lines + 1 divider line between items -> 3 matches = 2+1+2+1+2 = 8 lines <= 9!
    let used = 0
    let idx = start
    while (idx < items.length) {
      const need = 2 + (idx > start ? 1 : 0)
      if (used + need > BODY_MAX_LINES) {
        if (idx === start) idx++
        break
      }
      used += need
      idx++
    }
    return idx
  }

  private ensureSelectedVisible(items: MatchItem[]): void {
    if (!items.length) {
      this.viewportStart = 0
      return
    }
    this.viewportStart = Math.max(0, Math.min(this.viewportStart, items.length - 1))
    if (this.selectedIndex < this.viewportStart) {
      this.viewportStart = this.selectedIndex
      return
    }
    while (this.viewportStart < this.selectedIndex) {
      const end = this.computeVisibleEnd(items, this.viewportStart)
      if (this.selectedIndex < end) return
      this.viewportStart++
    }
  }

  private shouldIgnoreScroll(dir: 'up' | 'down'): boolean {
    const now = Date.now()
    if (now - this.lastTextUpdateAt < SCROLL_SUPPRESS_AFTER_TEXT_MS) return true
    if (now - this.lastTapAt < 110) return true
    const threshold =
      dir === this.lastScrollDir ? SAME_DIR_SCROLL_DEBOUNCE_MS : CHANGE_DIR_SCROLL_DEBOUNCE_MS
    if (now - this.lastScrollAt < threshold) return true
    this.lastScrollAt = now
    this.lastScrollDir = dir
    return false
  }

  private shouldIgnoreTap(): boolean {
    const now = Date.now()
    if (now - this.lastTapAt < TAP_COOLDOWN_MS) return true
    this.lastTapAt = now
    return false
  }

  private handleEvent(event: EvenHubEvent): void {
    if (event.menuItemClickEvent) {
      const id = event.menuItemClickEvent.itemID ?? 0
      if (id === MENU_REFRESH_ID) {
        this.enrichedDetailCache.clear()
        void this.onRequestRefresh(true)
        return
      }
      const matched = CHANNELS.find((c) => c.menuId === id)
      if (matched) {
        this.setFilter(matched.key)
      }
      return
    }

    const ev = event.textEvent ?? event.sysEvent
    if (!ev) return
    const evType = ev.eventType ?? OsEventTypeList.CLICK_EVENT

    if (evType === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
      const staleMs = (this.payload?.nextPollSec ?? 60) * 1000
      if (Date.now() - this.lastRefreshAt >= staleMs) {
        void this.onRequestRefresh(false)
      }
      return
    }

    if (evType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      if (this.shouldIgnoreScroll('down')) return
      this.handleScroll(1)
      return
    }

    if (evType === OsEventTypeList.SCROLL_TOP_EVENT) {
      if (this.shouldIgnoreScroll('up')) return
      this.handleScroll(-1)
      return
    }

    if (evType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      if (this.shouldIgnoreTap()) return
      if (this.screen === 'detail') {
        this.screen = 'list'
        this.detailMatchId = null
        this.enqueueRender(() => this.upgradeCurrentView())
      } else {
        this.enqueueRender(async () => {
          await withTimeout(this.bridge.shutDownPageContainer(1), 'shutdown')
        })
      }
      return
    }

    if (evType === OsEventTypeList.CLICK_EVENT) {
      if (this.shouldIgnoreTap()) return
      this.handleSingleTap()
    }
  }

  private handleScroll(delta: 1 | -1): void {
    const items = this.getFilteredItems()
    if (!items.length) return

    if (this.screen === 'list') {
      const next = Math.max(0, Math.min(items.length - 1, this.selectedIndex + delta))
      if (next !== this.selectedIndex) {
        this.selectedIndex = next
        this.ensureSelectedVisible(items)
        this.enqueueRender(() => this.upgradeCurrentView())
      }
      return
    }

    if (this.detailPages.length > 1) {
      const nextPage = Math.max(0, Math.min(this.detailPages.length - 1, this.detailPageIndex + delta))
      if (nextPage !== this.detailPageIndex) {
        this.detailPageIndex = nextPage
        this.enqueueRender(() => this.upgradeCurrentView())
      }
    } else {
      this.openDetail(this.selectedIndex + delta)
    }
  }

  private handleSingleTap(): void {
    const items = this.getFilteredItems()
    if (!items.length) {
      void this.onRequestRefresh(true)
      return
    }
    if (this.screen === 'list') {
      this.openDetail(this.selectedIndex)
      return
    }
    // Detail View: tap advances to next match
    this.openDetail(this.selectedIndex + 1)
  }

  private buildCurrentStrings(): { header: string; body: string } {
    const items = this.getFilteredItems()
    const meta = this.getChannelMeta()

    if (!items.length) {
      return {
        header: pxTruncate(`${meta.label}   长按菜单刷新`, BODY_WIDTH),
        body: this.payload ? `当前暂无${meta.label}关注赛事` : '正在同步实时比分...',
      }
    }

    const idx = Math.max(0, Math.min(items.length - 1, this.selectedIndex))
    const cur = items[idx]

    if (this.screen === 'detail') {
      const pageHint = this.detailLoading
        ? '加载详细数据...'
        : this.detailPages.length > 1
          ? `第${this.detailPageIndex + 1}/${this.detailPages.length}页 · 滑翻页`
          : '轻点下场 · 双击返回'
      const header = pxTruncate(
        `${cur.leagueTag} · ${pad2(idx + 1)}/${pad2(items.length)}   ${pageHint}`,
        BODY_WIDTH,
      )
      const body = (this.detailPages[this.detailPageIndex] ?? cur.glassesLine1).slice(0, 1800)
      return { header, body }
    }

    this.ensureSelectedVisible(items)
    const end = this.computeVisibleEnd(items, this.viewportStart)
    const divider = getDividerRule()

    const lines: string[] = []
    for (let i = this.viewportStart; i < end; i++) {
      if (i > this.viewportStart) lines.push(divider)
      lines.push(...formatScoreRowLines(items[i], i === idx))
    }

    const liveInView = items.filter((m) => m.state === 'in').length
    const liveBadge = liveInView > 0 ? `${liveInView}场进行中` : this.payload?.updatedAtDisplay ?? ''
    const arrows = `${this.viewportStart > 0 ? '▲' : ''}${end < items.length ? '▼' : ''}`
    const header = pxTruncate(
      `${meta.short} · ${pad2(idx + 1)}/${pad2(items.length)} · ${liveBadge} ${arrows}  轻点详情`,
      BODY_WIDTH,
    )

    return { header, body: lines.join('\n') }
  }

  private enqueueRender(task: () => Promise<void>): void {
    this.renderQueue = this.renderQueue
      .then(task)
      .catch((err) => {
        console.warn('[G2SportsReader] render error:', err)
      })
  }

  private async initStartupPage(): Promise<void> {
    if (this.started) return
    const { header, body } = this.buildCurrentStrings()

    const containers: TextContainerProperty[] = [
      new TextContainerProperty({
        xPosition: 0,
        yPosition: 0,
        width: 576,
        height: 288,
        borderWidth: 0,
        borderColor: 0,
        paddingLength: 0,
        containerID: 1,
        containerName: 'ev',
        content: ' ',
        isEventCapture: 1,
        zOrderIndex: 1,
      }),
      new TextContainerProperty({
        xPosition: 10,
        yPosition: 2,
        width: BODY_WIDTH,
        height: 28,
        borderWidth: 0,
        borderColor: 0,
        paddingLength: 0,
        containerID: 2,
        containerName: 'hdr',
        content: header,
        textColor: 2,
        isEventCapture: 0,
        zOrderIndex: 2,
      }),
      new TextContainerProperty({
        xPosition: 10,
        yPosition: 36,
        width: BODY_WIDTH,
        height: 250,
        borderWidth: 0,
        borderColor: 0,
        paddingLength: 0,
        containerID: 3,
        containerName: 'body',
        content: body.slice(0, 950),
        textColor: 4,
        isEventCapture: 0,
        zOrderIndex: 3,
      }),
    ]

    const rawRes = await withTimeout(
      this.bridge.createStartUpPageContainer(
        new CreateStartUpPageContainer({
          containerTotalNum: 3,
          textObject: containers,
          menuObject: buildContextMenu(),
        }),
      ),
      'createStartUpPageContainer',
    )
    if (StartUpPageCreateResult.normalize(rawRes) === StartUpPageCreateResult.success) {
      this.started = true
      this.lastTextUpdateAt = Date.now()
    }
  }

  private async upgradeCurrentView(): Promise<void> {
    if (!this.started) {
      await this.initStartupPage()
      return
    }
    const { header, body } = this.buildCurrentStrings()
    await withTimeout(
      this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: 2,
          containerName: 'hdr',
          content: header.slice(0, 400),
          contentOffset: 0,
          contentLength: 0,
        }),
      ),
      'upgrade hdr',
    )
    await withTimeout(
      this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: 3,
          containerName: 'body',
          content: body.slice(0, 1900),
          contentOffset: 0,
          contentLength: 0,
        }),
      ),
      'upgrade body',
    )
    this.lastTextUpdateAt = Date.now()
  }
}
