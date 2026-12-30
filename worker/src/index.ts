import { fetchMatchDetail } from '../../shared/espn'
import type { SportKey, WatchlistConfig } from '../../shared/types'
import { cloneDefaultWatchlist, sanitizeWatchlist } from '../../shared/watchlist'
import { buildSmartFeed, clearMemoryLanes, type WorkerEnv } from './scheduler'

const CONFIG_KV_KEY = 'watchlist:v1'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...(extraHeaders ?? {}),
    },
  })
}

async function loadWatchlist(env: WorkerEnv): Promise<WatchlistConfig> {
  const defaultTz = Number(env.DEFAULT_TZ_OFFSET ?? '480')
  const base = cloneDefaultWatchlist()
  if (Number.isFinite(defaultTz)) base.tzOffsetMinutes = defaultTz

  if (!env.SPORTS_KV) return base
  try {
    const raw = await env.SPORTS_KV.get(CONFIG_KV_KEY)
    if (!raw) return base
    return sanitizeWatchlist(JSON.parse(raw))
  } catch {
    return base
  }
}

function isAuthorized(req: Request, env: WorkerEnv): boolean {
  const expected = (env.ADMIN_TOKEN ?? '').trim()
  if (!expected) return true
  const headerToken =
    req.headers.get('X-Admin-Token') ||
    (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  return headerToken.trim() === expected
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS })
    }

    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'

    // 1. Health check
    if (path === '/' || path === '/health') {
      return jsonResponse({
        ok: true,
        service: 'even-g2-sports-worker',
        kvBound: Boolean(env.SPORTS_KV),
        endpoints: ['/feed', '/config', '/event?sport=nba&league=nba&id=...'],
      })
    }

    // 2. Get or Update Watchlist Config (stored in KV so phone UI updates widget with zero repack!)
    if (path === '/config') {
      if (request.method === 'GET') {
        const watchlist = await loadWatchlist(env)
        return jsonResponse({
          ok: true,
          kvBound: Boolean(env.SPORTS_KV),
          watchlist,
        })
      }

      if (request.method === 'PUT' || request.method === 'POST') {
        if (!isAuthorized(request, env)) {
          return jsonResponse({ ok: false, error: 'Unauthorized' }, 401)
        }
        try {
          const raw = await request.json()
          const sanitized = sanitizeWatchlist(raw)
          if (env.SPORTS_KV) {
            await env.SPORTS_KV.put(CONFIG_KV_KEY, JSON.stringify(sanitized))
          }
          clearMemoryLanes()
          return jsonResponse({
            ok: true,
            persistedToKv: Boolean(env.SPORTS_KV),
            watchlist: sanitized,
          })
        } catch (err) {
          return jsonResponse(
            { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' },
            400,
          )
        }
      }
      return jsonResponse({ ok: false, error: 'Method not allowed' }, 405)
    }

    // 3. On-demand Match Detail (box score / scoring events when user taps a match on G2 or phone)
    if (path === '/event') {
      const sport = (url.searchParams.get('sport') ?? '') as SportKey
      const league = url.searchParams.get('league') ?? sport
      const id = url.searchParams.get('id') ?? ''
      const tz = Number(url.searchParams.get('tz') ?? env.DEFAULT_TZ_OFFSET ?? '480')
      if (!sport || !id) {
        return jsonResponse({ ok: false, error: 'Missing sport or id' }, 400)
      }
      try {
        const detail = await fetchMatchDetail(sport, league, id, Number.isFinite(tz) ? tz : 480)
        return jsonResponse(
          { ok: true, id, sport, ...detail },
          200,
          { 'Cache-Control': 'public, max-age=20' },
        )
      } catch (err) {
        return jsonResponse(
          { ok: false, error: err instanceof Error ? err.message : 'Detail fetch failed' },
          502,
        )
      }
    }

    // 4. Primary Feed Endpoint (used by Even G2 Widget manifest.json every 60s AND Plugin)
    if (path === '/feed' || path === '/sports.json') {
      const force = url.searchParams.get('force') === '1'
      const tzParam = url.searchParams.get('tz')
      const watchlist = await loadWatchlist(env)
      if (tzParam !== null && tzParam.trim() !== '') {
        const parsedTz = Number(tzParam)
        if (Number.isFinite(parsedTz) && parsedTz >= -720 && parsedTz <= 840) {
          watchlist.tzOffsetMinutes = Math.round(parsedTz)
        }
      }

      const payload = await buildSmartFeed(env, watchlist, force)
      const cacheMaxAge = payload.liveCount > 0 ? 20 : 45
      return jsonResponse(payload, 200, {
        'Cache-Control': `public, max-age=${cacheMaxAge}`,
      })
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404)
  },
}
