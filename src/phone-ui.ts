import type {
  FilterKey,
  FollowedTeam,
  LaneTelemetry,
  MatchItem,
  SportKey,
  SportsFeedPayload,
  WatchlistConfig,
} from '../shared/types'
import { cloneDefaultWatchlist } from '../shared/watchlist'
import { CHANNELS, DEFAULT_WORKER_URL, type FetchMode } from './config'

export interface PhoneUIHandlers {
  onRefresh: (force: boolean) => Promise<void>
  onSelectFilter: (filter: FilterKey) => void
  onSaveSettings: (workerUrl: string, fetchMode: FetchMode) => Promise<void>
  onSaveWatchlist: (watchlist: WatchlistConfig) => Promise<void>
  onLoadDetail: (item: MatchItem) => Promise<string[] | null>
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatTtlCompact(lane: LaneTelemetry): string {
  if (lane.mode === 'LIVE') return `${lane.ttlSeconds}s`
  if (lane.mode === 'PRE') return `${Math.round(lane.ttlSeconds / 60)}m`
  if (lane.mode === 'SLEEP') return '0 live'
  return 'OFF'
}

export class PhoneUI {
  private readonly root: HTMLElement
  private readonly handlers: PhoneUIHandlers

  private payload: SportsFeedPayload | null = null
  private filter: FilterKey = 'all'
  private workerUrl = ''
  private fetchMode: FetchMode = 'auto'
  private watchlist: WatchlistConfig = cloneDefaultWatchlist()
  private glassesConnected = false
  private widgetPreviewMode: 'card' | 'expanded' = 'card'
  private loading = false
  private statusMsg = 'SYNCING'
  private noticeMsg = ''
  private saveStatusMsg = ''
  private settingsOpen = false
  private expandedMatchIds = new Set<string>()
  private detailCache = new Map<string, string[]>()

  constructor(root: HTMLElement, handlers: PhoneUIHandlers) {
    this.root = root
    this.handlers = handlers
  }

  setState(partial: {
    payload?: SportsFeedPayload | null
    filter?: FilterKey
    workerUrl?: string
    fetchMode?: FetchMode
    watchlist?: WatchlistConfig
    glassesConnected?: boolean
    loading?: boolean
    statusMsg?: string
    noticeMsg?: string
    saveStatusMsg?: string
  }): void {
    if (partial.payload !== undefined) this.payload = partial.payload
    if (partial.filter !== undefined) this.filter = partial.filter
    if (partial.workerUrl !== undefined) this.workerUrl = partial.workerUrl
    if (partial.fetchMode !== undefined) this.fetchMode = partial.fetchMode
    if (partial.watchlist !== undefined) this.watchlist = partial.watchlist
    if (partial.glassesConnected !== undefined) this.glassesConnected = partial.glassesConnected
    if (partial.loading !== undefined) this.loading = partial.loading
    if (partial.statusMsg !== undefined) this.statusMsg = partial.statusMsg
    if (partial.noticeMsg !== undefined) this.noticeMsg = partial.noticeMsg
    if (partial.saveStatusMsg !== undefined) this.saveStatusMsg = partial.saveStatusMsg
    this.render()
  }

  private renderLensPreview(): string {
    const w = this.payload?.widget
    if (!w) {
      return '<div class="lens lens-card"><div class="lens-empty">SYNCING LIVE FEED...</div></div>'
    }
    if (this.widgetPreviewMode === 'card') {
      return `
        <div class="lens lens-card">
          <div class="lens-item">${escapeHtml(w.card1).replace(/\n/g, '<br/>')}</div>
          <div class="lens-item">${escapeHtml(w.card2).replace(/\n/g, '<br/>')}</div>
          <div class="lens-item">${escapeHtml(w.card3).replace(/\n/g, '<br/>')}</div>
          <div class="lens-item">${escapeHtml(w.card4).replace(/\n/g, '<br/>')}</div>
        </div>
      `
    }
    return `
      <div class="lens lens-expanded">
        <div class="lens-exp-item">${escapeHtml(w.exp1).replace(/\n/g, '<br/>')}</div>
        <div class="lens-exp-item">${escapeHtml(w.exp2).replace(/\n/g, '<br/>')}</div>
        <div class="lens-exp-item">${escapeHtml(w.exp3).replace(/\n/g, '<br/>')}</div>
        <div class="lens-exp-item">${escapeHtml(w.exp4).replace(/\n/g, '<br/>')}</div>
      </div>
    `
  }

  private renderSchedulerStrip(): string {
    const sched = this.payload?.scheduler
    if (!sched) return ''
    const order: SportKey[] = ['nba', 'soccer', 'nfl', 'mlb', 'f1']
    const labels: Record<SportKey, string> = {
      nba: 'NBA',
      soccer: 'SOC',
      nfl: 'NFL',
      mlb: 'MLB',
      f1: 'F1',
    }
    const totalCalls = order.reduce((acc, k) => acc + (sched[k]?.upstreamCallsToday ?? 0), 0)

    const cells = order
      .map((sport) => {
        const lane = sched[sport]
        if (!lane) return ''
        const modeCls = lane.mode.toLowerCase()
        return `
          <div class="sched-chip mode-${modeCls}">
            <div class="sched-top">
              <span class="sched-sport">${labels[sport]}</span>
              <span class="sched-badge">${lane.mode === 'OFFSEASON' ? 'OFF' : lane.mode}</span>
            </div>
            <div class="sched-meta">${escapeHtml(formatTtlCompact(lane))} · ${lane.upstreamCallsToday}c</div>
          </div>
        `
      })
      .join('')

    return `
      <section class="sched-panel">
        <div class="sched-head">
          <span class="mono-tag">SMART SCHEDULER</span>
          <span class="sched-summary">POLL ${this.payload?.nextPollSec ?? 60}S · ${totalCalls} CALLS TODAY</span>
        </div>
        <div class="sched-grid">${cells}</div>
      </section>
    `
  }

  private renderMatchCard(item: MatchItem): string {
    const isOpen = this.expandedMatchIds.has(item.id)
    const stateCls = item.state === 'in' ? 'state-live' : item.state === 'post' ? 'state-post' : 'state-pre'
    const cachedDetail = this.detailCache.get(item.id)
    const detailLines = cachedDetail ?? item.detailLines

    let scorelineHtml = ''
    let subHtml = ''

    if (item.sport === 'f1' && item.f1) {
      const top5 = item.f1.drivers
        .slice(0, 5)
        .map((d) => `<span class="f1-pill"><strong>P${d.pos}</strong> ${escapeHtml(d.code)}</span>`)
        .join('')
      scorelineHtml = `
        <div class="f1-title">${escapeHtml(item.f1.gpShort)} <span class="f1-sess">${escapeHtml(item.f1.sessionCode)}</span></div>
        <div class="f1-row">${top5 || `<span class="muted">${escapeHtml(item.f1.gpName)}</span>`}</div>
      `
      subHtml = item.f1.gpName
    } else if (item.home && item.away) {
      const left = item.sport === 'soccer' ? item.home : item.away
      const right = item.sport === 'soccer' ? item.away : item.home
      const scoreMid =
        item.state === 'pre'
          ? `<span class="score-vs">${item.sport === 'soccer' ? 'VS' : '@'}</span>`
          : `<span class="score-num ${left.winner ? 'win' : ''}">${escapeHtml(left.score || '0')}</span><span class="score-dash">-</span><span class="score-num ${right.winner ? 'win' : ''}">${escapeHtml(right.score || '0')}</span>`

      scorelineHtml = `
        <div class="score-row">
          <div class="team-col">
            <span class="team-abbr">${escapeHtml(left.abbr)}</span>
            <span class="team-name">${escapeHtml(left.name)}</span>
          </div>
          <div class="score-box">${scoreMid}</div>
          <div class="team-col team-right">
            <span class="team-abbr">${escapeHtml(right.abbr)}</span>
            <span class="team-name">${escapeHtml(right.name)}</span>
          </div>
        </div>
      `
      subHtml = item.highlights.slice(0, 3).join(' · ')
    }

    const detailHtml = isOpen
      ? `
        <div class="match-detail">
          ${detailLines.map((l) => `<div class="detail-line">${escapeHtml(l)}</div>`).join('')}
        </div>
      `
      : ''

    return `
      <article class="match-card ${stateCls} ${isOpen ? 'open' : ''}" data-match-id="${escapeHtml(item.id)}">
        <div class="match-head">
          <div class="match-tags">
            <span class="league-tag">${escapeHtml(item.leagueTag)}</span>
            ${item.state === 'in' ? '<span class="live-badge"><span class="mini-dot"></span>LIVE</span>' : ''}
            ${item.followedCount >= 2 ? '<span class="derby-badge">H2H</span>' : ''}
          </div>
          <span class="match-clock">${escapeHtml(item.statusShort)}</span>
        </div>
        ${scorelineHtml}
        ${subHtml ? `<div class="match-sub">${escapeHtml(subHtml)}</div>` : ''}
        ${detailHtml}
      </article>
    `
  }

  private renderWatchlistDrawer(): string {
    if (!this.settingsOpen) return ''

    const grouped: Record<Exclude<SportKey, 'f1'>, FollowedTeam[]> = {
      nba: [],
      soccer: [],
      nfl: [],
      mlb: [],
    }
    for (const t of this.watchlist.teams) {
      grouped[t.sport].push(t)
    }

    const renderGroup = (sport: Exclude<SportKey, 'f1'>, label: string) => {
      const chips = grouped[sport]
        .map(
          (t) => `
          <button type="button" class="team-toggle ${t.enabled ? 'on' : ''}" data-toggle-team="${escapeHtml(t.sport)}:${escapeHtml(t.id)}">
            <span class="tt-abbr">${escapeHtml(t.abbr)}</span>
            <span class="tt-name">${escapeHtml(t.name)}</span>
          </button>
        `,
        )
        .join('')
      return `
        <div class="wl-group">
          <div class="wl-group-title">${label}</div>
          <div class="wl-chips">${chips}</div>
        </div>
      `
    }

    return `
      <section class="settings-card">
        <div class="settings-block">
          <div class="settings-title">WATCHLIST (SYNCED TO WORKER KV)</div>
          ${renderGroup('nba', 'NBA')}
          ${renderGroup('soccer', 'SOCCER (ALL COMPS)')}
          ${renderGroup('nfl', 'NFL')}
          ${renderGroup('mlb', 'MLB')}
          <div class="wl-group">
            <div class="wl-group-title">MOTORSPORT</div>
            <div class="wl-chips">
              <button type="button" class="team-toggle ${this.watchlist.f1Enabled ? 'on' : ''}" id="toggle-f1-btn">
                <span class="tt-abbr">F1</span>
                <span class="tt-name">All Formula 1 Sessions</span>
              </button>
            </div>
          </div>

          <div class="add-team-row">
            <select id="add-sport" class="field-input compact">
              <option value="nba">NBA</option>
              <option value="soccer">SOC</option>
              <option value="nfl">NFL</option>
              <option value="mlb">MLB</option>
            </select>
            <input id="add-id" class="field-input compact" placeholder="ESPN ID" />
            <input id="add-abbr" class="field-input compact" placeholder="ABBR" maxlength="4" />
            <input id="add-name" class="field-input" placeholder="Team Name" />
            <button type="button" class="btn-secondary" id="add-team-btn">Add</button>
          </div>

          <div class="wl-actions">
            <button type="button" class="btn-primary" id="save-watchlist-btn">Save & Sync Watchlist</button>
            <button type="button" class="btn-ghost" id="reset-watchlist-btn">Reset Defaults</button>
          </div>
          ${this.saveStatusMsg ? `<div class="save-msg">${escapeHtml(this.saveStatusMsg)}</div>` : ''}
        </div>

        <div class="settings-divider"></div>

        <div class="settings-block">
          <div class="settings-title">ENDPOINT & FETCH MODE</div>
          <div class="mode-row">
            <button type="button" class="mode-btn ${this.fetchMode === 'auto' ? 'active' : ''}" data-mode="auto">
              AUTO (Worker → ESPN)
            </button>
            <button type="button" class="mode-btn ${this.fetchMode === 'direct' ? 'active' : ''}" data-mode="direct">
              ESPN DIRECT
            </button>
          </div>
          <div class="url-row">
            <input
              id="worker-url-input"
              class="field-input"
              type="url"
              value="${escapeHtml(this.workerUrl)}"
              placeholder="${escapeHtml(DEFAULT_WORKER_URL)}"
            />
            <button type="button" class="btn-secondary" id="save-settings-btn">Save</button>
          </div>
          <div class="hint-text">
            Dashboard widget uses your deployed Worker <code>/feed</code> (60s). Plugin automatically falls back to ESPN direct if Worker is unreachable.
          </div>
        </div>
      </section>
    `
  }

  render(): void {
    const allItems = this.payload?.items ?? []
    const items = allItems.filter((m) => this.filter === 'all' || m.sport === this.filter)
    const liveCount = this.payload?.liveCount ?? 0
    const dotClass = this.loading ? 'pulsing' : liveCount > 0 ? 'live' : ''

    const pillsHtml = CHANNELS.map((c) => {
      const count =
        c.key === 'all' ? allItems.length : allItems.filter((m) => m.sport === c.key).length
      const hasLive =
        c.key === 'all'
          ? liveCount > 0
          : allItems.some((m) => m.sport === c.key && m.state === 'in')
      return `
        <button class="pill ${c.key === this.filter ? 'active' : ''}" data-filter="${c.key}">
          ${hasLive ? '<span class="pill-live-dot"></span>' : ''}
          <span>${escapeHtml(c.short)}</span>
          <span class="pill-count">${pad2(count)}</span>
        </button>
      `
    }).join('')

    const listHtml = items.length
      ? items.map((item) => this.renderMatchCard(item)).join('')
      : '<div class="empty-state">No matches in current window for this channel.</div>'

    this.root.innerHTML = `
      <div class="shell">
        <header class="masthead">
          <div>
            <div class="eyebrow">
              <span class="status-dot ${dotClass}"></span>
              <span>${escapeHtml(this.statusMsg)}</span>
              ${liveCount > 0 ? `<span>· ${liveCount} LIVE</span>` : ''}
              <span>· ${this.glassesConnected ? 'G2 LINKED' : 'PREVIEW'}</span>
            </div>
            <h1 class="brand">LIVE SCORES</h1>
          </div>
          <div class="mast-actions">
            <button class="icon-pill" id="toggle-settings-btn" type="button">
              <span>${this.settingsOpen ? 'Close' : 'Watchlist'}</span>
            </button>
            <button class="icon-pill" id="refresh-btn" type="button" ${this.loading ? 'disabled' : ''}>
              <span class="refresh-glyph ${this.loading ? 'spin' : ''}">↻</span>
              <span>Sync</span>
            </button>
          </div>
        </header>

        ${this.noticeMsg ? `<div class="notice-banner">${escapeHtml(this.noticeMsg)}</div>` : ''}

        ${this.renderWatchlistDrawer()}

        <section class="hardware-card">
          <div class="hardware-head">
            <div class="hardware-label">
              <span class="mono-tag">G2 WIDGET</span>
              <span class="hardware-sub">${this.payload?.updatedAtDisplay ?? '--/-- --:--'}</span>
            </div>
            <div class="segment">
              <button class="seg-btn ${this.widgetPreviewMode === 'card' ? 'active' : ''}" data-lens="card" type="button">Card</button>
              <button class="seg-btn ${this.widgetPreviewMode === 'expanded' ? 'active' : ''}" data-lens="expanded" type="button">Expanded</button>
            </div>
          </div>
          <div class="lens-stage">${this.renderLensPreview()}</div>
        </section>

        ${this.renderSchedulerStrip()}

        <nav class="pills" aria-label="Sport Filter">${pillsHtml}</nav>

        <main class="feed-list">${listHtml}</main>
      </div>
    `

    this.bindEvents(items)
  }

  private bindEvents(visibleItems: MatchItem[]): void {
    this.root.querySelector('#refresh-btn')?.addEventListener('click', () => {
      void this.handlers.onRefresh(true)
    })

    this.root.querySelector('#toggle-settings-btn')?.addEventListener('click', () => {
      this.settingsOpen = !this.settingsOpen
      this.render()
    })

    this.root.querySelectorAll<HTMLButtonElement>('[data-lens]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.lens === 'expanded' ? 'expanded' : 'card'
        this.widgetPreviewMode = mode
        this.render()
      })
    })

    this.root.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = (btn.dataset.filter ?? 'all') as FilterKey
        this.handlers.onSelectFilter(f)
      })
    })

    this.root.querySelectorAll<HTMLElement>('[data-match-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.matchId
        if (!id) return
        if (this.expandedMatchIds.has(id)) {
          this.expandedMatchIds.delete(id)
          this.render()
          return
        }
        this.expandedMatchIds.add(id)
        this.render()

        const item = visibleItems.find((m) => m.id === id)
        if (item && !this.detailCache.has(id)) {
          void this.handlers.onLoadDetail(item).then((lines) => {
            if (lines && lines.length) {
              this.detailCache.set(id, lines)
              if (this.expandedMatchIds.has(id)) this.render()
            }
          })
        }
      })
    })

    // Watchlist & settings interactions
    this.root.querySelectorAll<HTMLButtonElement>('[data-toggle-team]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggleTeam ?? ''
        const [sport, id] = key.split(':')
        this.watchlist = {
          ...this.watchlist,
          teams: this.watchlist.teams.map((t) =>
            t.sport === sport && t.id === id ? { ...t, enabled: !t.enabled } : t,
          ),
        }
        this.render()
      })
    })

    this.root.querySelector('#toggle-f1-btn')?.addEventListener('click', () => {
      this.watchlist = { ...this.watchlist, f1Enabled: !this.watchlist.f1Enabled }
      this.render()
    })

    this.root.querySelector('#add-team-btn')?.addEventListener('click', () => {
      const sportEl = this.root.querySelector<HTMLSelectElement>('#add-sport')
      const idEl = this.root.querySelector<HTMLInputElement>('#add-id')
      const abbrEl = this.root.querySelector<HTMLInputElement>('#add-abbr')
      const nameEl = this.root.querySelector<HTMLInputElement>('#add-name')
      const sport = (sportEl?.value ?? 'nba') as Exclude<SportKey, 'f1'>
      const id = (idEl?.value ?? '').trim()
      const abbr = (abbrEl?.value ?? '').trim().toUpperCase()
      const name = (nameEl?.value ?? '').trim() || abbr
      if (!id || !abbr) return
      const exists = this.watchlist.teams.some((t) => t.sport === sport && t.id === id)
      if (!exists) {
        this.watchlist = {
          ...this.watchlist,
          teams: [
            ...this.watchlist.teams,
            {
              id,
              sport,
              abbr: abbr.slice(0, 4),
              name,
              leagueSlug: sport === 'soccer' ? 'eng.1' : sport,
              enabled: true,
            },
          ],
        }
      }
      this.render()
    })

    this.root.querySelector('#save-watchlist-btn')?.addEventListener('click', () => {
      void this.handlers.onSaveWatchlist(this.watchlist)
    })

    this.root.querySelector('#reset-watchlist-btn')?.addEventListener('click', () => {
      this.watchlist = cloneDefaultWatchlist()
      this.render()
    })

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.fetchMode = btn.dataset.mode === 'direct' ? 'direct' : 'auto'
        this.render()
      })
    })

    this.root.querySelector('#save-settings-btn')?.addEventListener('click', () => {
      const input = this.root.querySelector<HTMLInputElement>('#worker-url-input')
      const nextUrl = (input?.value ?? '').trim()
      void this.handlers.onSaveSettings(nextUrl, this.fetchMode)
    })
  }
}
