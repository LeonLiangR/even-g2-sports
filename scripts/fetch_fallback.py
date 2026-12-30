#!/usr/bin/env python3
"""
Fetch a live/recent ESPN snapshot for the default watchlist (14 teams + F1)
and write bundled fallback JSON to src/fallback-sports.json & public/sports.json.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
TZ_OFFSET_MIN = 480  # UTC+8

TEAMS = [
    {"id": "2", "sport": "nba", "abbr": "BOS", "name": "Boston Celtics", "leagueSlug": "nba", "enabled": True},
    {"id": "24", "sport": "nba", "abbr": "SAS", "name": "San Antonio Spurs", "leagueSlug": "nba", "enabled": True},
    {"id": "124", "sport": "soccer", "abbr": "BVB", "name": "Borussia Dortmund", "leagueSlug": "ger.1", "enabled": True},
    {"id": "359", "sport": "soccer", "abbr": "ARS", "name": "Arsenal", "leagueSlug": "eng.1", "enabled": True},
    {"id": "363", "sport": "soccer", "abbr": "CHE", "name": "Chelsea", "leagueSlug": "eng.1", "enabled": True},
    {"id": "349", "sport": "soccer", "abbr": "BOU", "name": "AFC Bournemouth", "leagueSlug": "eng.1", "enabled": True},
    {"id": "366", "sport": "soccer", "abbr": "SUN", "name": "Sunderland", "leagueSlug": "eng.1", "enabled": True},
    {"id": "83", "sport": "soccer", "abbr": "BAR", "name": "Barcelona", "leagueSlug": "esp.1", "enabled": True},
    {"id": "33", "sport": "nfl", "abbr": "BAL", "name": "Baltimore Ravens", "leagueSlug": "nfl", "enabled": True},
    {"id": "26", "sport": "nfl", "abbr": "SEA", "name": "Seattle Seahawks", "leagueSlug": "nfl", "enabled": True},
    {"id": "25", "sport": "nfl", "abbr": "SF", "name": "San Francisco 49ers", "leagueSlug": "nfl", "enabled": True},
    {"id": "28", "sport": "nfl", "abbr": "WAS", "name": "Washington Commanders", "leagueSlug": "nfl", "enabled": True},
    {"id": "2", "sport": "mlb", "abbr": "BOS", "name": "Boston Red Sox", "leagueSlug": "mlb", "enabled": True},
    {"id": "19", "sport": "mlb", "abbr": "LAD", "name": "Los Angeles Dodgers", "leagueSlug": "mlb", "enabled": True},
]

ABBR_OVERRIDES = {"nba:24": "SAS", "soccer:124": "BVB", "nfl:28": "WAS"}
SOCCER_TAGS = {
    "eng.1": "EPL", "eng.2": "CHA", "eng.fa": "FAC", "eng.league_cup": "EFL",
    "ger.1": "BUN", "ger.dfb_pokal": "DFB", "esp.1": "LAL", "esp.copa_del_rey": "CDR",
    "uefa.champions": "UCL", "uefa.europa": "UEL", "uefa.europa.conf": "UECL",
    "club.friendly": "FRD",
}
SOCCER_PATTERNS = [
    (r"premier-league|eng\.1", "EPL", "eng.1"),
    (r"championship|eng\.2", "CHA", "eng.2"),
    (r"fa-cup|eng\.fa", "FAC", "eng.fa"),
    (r"carabao|league-cup|efl-cup|eng\.league_cup", "EFL", "eng.league_cup"),
    (r"2-bundesliga|ger\.2", "BL2", "ger.2"),
    (r"bundesliga|ger\.1", "BUN", "ger.1"),
    (r"dfb-pokal|ger\.dfb_pokal", "DFB", "ger.dfb_pokal"),
    (r"laliga|la-liga|esp\.1", "LAL", "esp.1"),
    (r"copa-del-rey|esp\.copa_del_rey", "CDR", "esp.copa_del_rey"),
    (r"champions-league|uefa\.champions", "UCL", "uefa.champions"),
    (r"conference-league|uefa\.europa\.conf", "UECL", "uefa.europa.conf"),
    (r"europa-league|uefa\.europa", "UEL", "uefa.europa"),
    (r"friendly|club\.friendly", "FRD", "club.friendly"),
]


def resolve_soccer_league(raw_slug: str, fallback_slug: str) -> tuple[str, str]:
    for cand in (raw_slug, fallback_slug):
        if not cand:
            continue
        low = cand.lower()
        if low in SOCCER_TAGS:
            return SOCCER_TAGS[low], low
        for pat, tag, canon in SOCCER_PATTERNS:
            if re.search(pat, cand, re.I):
                return tag, canon
    return "SOC", fallback_slug or "eng.1"


F1_FIA = {
    "verstappen": "VER", "norris": "NOR", "piastri": "PIA", "leclerc": "LEC",
    "hamilton": "HAM", "russell": "RUS", "antonelli": "ANT", "alonso": "ALO",
    "stroll": "STR", "sainz": "SAI", "albon": "ALB", "gasly": "GAS",
    "colapinto": "COL", "doohan": "DOO", "ocon": "OCO", "bearman": "BEA",
    "lawson": "LAW", "tsunoda": "TSU", "hadjar": "HAD", "lindblad": "LIN",
    "hulkenberg": "HUL", "bortoleto": "BOR", "bottas": "BOT", "perez": "PER",
}


def fetch_json(url: str) -> dict[str, Any]:
    curl_bin = shutil.which("curl")
    if curl_bin:
        proc = subprocess.run(
            [curl_bin, "-fsSL", "--compressed", "--max-time", "12", "-A", "EvenG2LiveScores/1.0", url],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return json.loads(proc.stdout)
        raise RuntimeError(f"curl failed ({proc.returncode}): {proc.stderr.strip()[:120]}")
    req = urllib.request.Request(url, headers={"User-Agent": "EvenG2LiveScores/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        return json.loads(resp.read().decode("utf-8"))


def parse_iso(s: str) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def fmt_time(dt: datetime | None, now: datetime) -> str:
    if not dt:
        return "TBD"
    tz = timezone(timedelta(minutes=TZ_OFFSET_MIN))
    l = dt.astimezone(tz)
    n = now.astimezone(tz)
    hm = l.strftime("%H:%M")
    if l.date() == n.date():
        return f"Today {hm}"
    if l.date() == (n + timedelta(days=1)).date():
        return f"Tmr {hm}"
    return l.strftime("%m/%d %H:%M")


def fmt_date(dt: datetime | None) -> str:
    if not dt:
        return ""
    tz = timezone(timedelta(minutes=TZ_OFFSET_MIN))
    return dt.astimezone(tz).strftime("%m/%d")


def read_score(raw: Any) -> str:
    if raw is None:
        return ""
    if isinstance(raw, str):
        return raw.strip()
    if isinstance(raw, (int, float)):
        return str(int(round(raw)))
    if isinstance(raw, dict):
        if raw.get("displayValue"):
            return str(raw["displayValue"]).strip()
        if isinstance(raw.get("value"), (int, float)):
            return str(int(round(raw["value"])))
    return ""


def norm_abbr(sport: str, tid: str, raw: str | None, name: str | None) -> str:
    ov = ABBR_OVERRIDES.get(f"{sport}:{tid}")
    if ov:
        return ov
    if raw and raw.strip():
        return raw.strip().upper()[:4]
    letters = re.sub(r"[^A-Za-z]", "", name or "TBD").upper()
    return letters[:3] or "TBD"


def f1_code(athlete: dict[str, Any]) -> str:
    name = (athlete.get("displayName") or athlete.get("shortName") or "").strip()
    last = re.sub(r"[^A-Za-z]", "", name.split()[-1]).lower() if name else ""
    if last in F1_FIA:
        return F1_FIA[last]
    return (last[:3] or "DRV").upper()


def clamp(s: str, n: int) -> str:
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def main() -> int:
    now = datetime.now(timezone.utc)
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    calls_by_sport = {k: 0 for k in ("nba", "soccer", "nfl", "mlb", "f1")}

    sport_groups: dict[str, list[dict[str, Any]]] = {"nba": [], "soccer": [], "nfl": [], "mlb": []}
    for t in TEAMS:
        sport_groups[t["sport"]].append(t)

    # Fetch lightweight (~20KB) team info (`nextEvent`) + today's scoreboard per sport
    team_url_tpl = {
        "nba": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/{}",
        "nfl": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/{}",
        "mlb": "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/teams/{}",
        "soccer": "https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/{}",
    }
    sb_urls = {
        "nba": "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
        "nfl": "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
        "mlb": "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
        "soccer": "https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard",
    }

    tasks: list[tuple[str, str, dict[str, Any] | None, str]] = []
    for sport, u in sb_urls.items():
        tasks.append(("sb", sport, None, u))
    for sport, tlist in sport_groups.items():
        for t in tlist:
            tasks.append(("team", sport, t, team_url_tpl[sport].format(t["id"])))

    def _run_fetch(task: tuple[str, str, dict[str, Any] | None, str]):
        kind, sp, team, u = task
        try:
            return kind, sp, team, fetch_json(u), ""
        except Exception as exc:
            return kind, sp, team, None, str(exc)

    with ThreadPoolExecutor(max_workers=6) as pool:
        fetched_results = list(pool.map(_run_fetch, tasks))

    for kind, sport, t, data, err_msg in fetched_results:
        followed_ids = {x["id"] for x in sport_groups[sport]}
        if data is None:
            label = t["abbr"] if t else "scoreboard"
            print(f"WARN {sport}:{label} failed: {err_msg}", flush=True)
            continue
        calls_by_sport[sport] += 1

        ev_list = data.get("events", []) if kind == "sb" else (data.get("team", {}).get("nextEvent") or [])
        for ev in ev_list:
            comp = (ev.get("competitions") or [None])[0]
            if not comp or len(comp.get("competitors", [])) < 2:
                continue
            dt = parse_iso(comp.get("date") or ev.get("date") or "")
            if not dt:
                continue
            raw_state = (comp.get("status", {}).get("type", {}) or {}).get("state", "pre")
            completed = bool((comp.get("status", {}).get("type", {}) or {}).get("completed"))
            state = "in" if raw_state == "in" else ("post" if raw_state == "post" or completed else "pre")

            comps = comp["competitors"]
            h = next((c for c in comps if c.get("homeAway") == "home"), comps[0])
            a = next((c for c in comps if c.get("homeAway") == "away"), comps[1])
            hid = str((h.get("team") or {}).get("id") or h.get("id") or "")
            aid = str((a.get("team") or {}).get("id") or a.get("id") or "")
            fc = (1 if hid in followed_ids else 0) + (1 if aid in followed_ids else 0)
            if fc == 0:
                continue

            raw_slug = str((ev.get("league") or {}).get("slug") or (ev.get("season") or {}).get("slug") or "")
            fb_slug = t["leagueSlug"] if t else sport
            if sport == "soccer":
                ltag, slug = resolve_soccer_league(raw_slug, fb_slug)
            else:
                ltag, slug = sport.upper(), fb_slug
            home = {
                "id": hid,
                "abbr": norm_abbr(sport, hid, (h.get("team") or {}).get("abbreviation"), (h.get("team") or {}).get("shortDisplayName")),
                "name": str((h.get("team") or {}).get("shortDisplayName") or (h.get("team") or {}).get("displayName") or hid),
                "score": read_score(h.get("score")),
                "homeAway": "home",
                "winner": bool(h.get("winner")),
                "linescores": [],
            }
            away = {
                "id": aid,
                "abbr": norm_abbr(sport, aid, (a.get("team") or {}).get("abbreviation"), (a.get("team") or {}).get("shortDisplayName")),
                "name": str((a.get("team") or {}).get("shortDisplayName") or (a.get("team") or {}).get("displayName") or aid),
                "score": read_score(a.get("score")),
                "homeAway": "away",
                "winner": bool(a.get("winner")),
                "linescores": [],
            }
            left, right, sep = (home, away, "vs") if sport == "soccer" else (away, home, "@")
            matchup = f"{left['abbr']} {sep} {right['abbr']}" if state == "pre" else f"{left['abbr']} {left['score'] or '0'}-{right['score'] or '0'} {right['abbr']}"
            st_short = fmt_time(dt, now) if state == "pre" else ("FT" if sport == "soccer" else "FINAL") if state == "post" else "LIVE"
            status_tag = f"LIVE {st_short}" if state == "in" else (f"{st_short} {fmt_date(dt)}" if state == "post" else st_short)

            item = {
                "id": f"{sport}:{ev['id']}",
                "sport": sport,
                "leagueTag": ltag,
                "leagueSlug": slug,
                "state": state,
                "startTime": dt.isoformat().replace("+00:00", "Z"),
                "statusShort": st_short,
                "statusDetail": status_tag,
                "isFollowed": True,
                "followedCount": fc,
                "home": home,
                "away": away,
                "highlights": [],
                "glassesLine1": f"{ltag} · {matchup}",
                "glassesLine2": status_tag,
                "detailLines": [
                    f"{ltag} · {matchup}",
                    f"Status: {status_tag}",
                    f"{left['abbr']}: {left['name']}",
                    f"{right['abbr']}: {right['name']}",
                ],
            }
            if item["id"] not in seen:
                seen.add(item["id"])
                items.append(item)

    # Fetch F1 scoreboard
    try:
        f1 = fetch_json("https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard")
        calls_by_sport["f1"] += 1
        for ev in f1.get("events", []):
            comps = ev.get("competitions", [])
            if not comps:
                continue
            chosen = comps[-1]
            gp_name = str(ev.get("name") or "Formula 1 GP")
            gp_short = "ABU GP" if "abu dhabi" in gp_name.lower() else clamp(gp_name.replace("Grand Prix", "GP"), 14)
            sess = str((chosen.get("type") or {}).get("abbreviation") or "RACE").upper()
            st_raw = (chosen.get("status", {}).get("type", {}) or {}).get("state", "post")
            state = "in" if st_raw == "in" else ("post" if st_raw == "post" else "pre")
            laps = chosen.get("status", {}).get("period") or None
            drivers = []
            for idx, d in enumerate(sorted(chosen.get("competitors", []), key=lambda x: x.get("order") or 99)):
                ath = d.get("athlete") or {}
                drivers.append({
                    "pos": d.get("order") or idx + 1,
                    "code": f1_code(ath),
                    "name": str(ath.get("shortName") or ath.get("displayName") or f"Driver {idx+1}"),
                })
            top3 = " ".join(f"{d['pos']}.{d['code']}" for d in drivers[:3])
            top5 = "  ".join(f"{d['pos']}.{d['code']}" for d in drivers[:5])
            dt = parse_iso(chosen.get("date") or ev.get("date") or "") or now
            items.append({
                "id": f"f1:{ev['id']}:{sess}",
                "sport": "f1",
                "leagueTag": "F1",
                "leagueSlug": "f1",
                "state": state,
                "startTime": dt.isoformat().replace("+00:00", "Z"),
                "statusShort": f"{sess} FT" if state == "post" else sess,
                "statusDetail": f"{sess} Final",
                "isFollowed": True,
                "followedCount": 1,
                "highlights": [f"{d['pos']}.{d['code']}" for d in drivers[:5]],
                "f1": {"gpName": gp_name, "gpShort": gp_short, "sessionCode": sess, "laps": laps, "drivers": drivers},
                "glassesLine1": f"F1 {gp_short} · {sess} FT",
                "glassesLine2": top5 or gp_name,
                "detailLines": [f"F1 · {gp_name}", f"Session: {sess} ({laps}L)", "--- Classification ---"]
                + [f"P{d['pos']:>2} {d['code']} {d['name']}" for d in drivers[:12]],
            })
            break
    except Exception as exc:
        print(f"WARN F1 failed: {exc}")

    # Sort by priority
    def prio(m: dict[str, Any]) -> float:
        dt = parse_iso(m["startTime"]) or now
        dh = (dt - now).total_seconds() / 3600.0
        bonus = -5.0 if m["followedCount"] >= 2 else 0.0
        if m["state"] == "in":
            return bonus + dh
        if m["state"] == "pre" and -0.5 <= dh <= 24:
            return 100 + bonus + max(0.0, dh)
        if m["state"] == "post" and dh >= -36:
            return 200 + bonus + abs(dh)
        if m["state"] == "pre" and 24 < dh <= 336:
            return 300 + bonus + dh
        return 1000 + abs(dh)

    items.sort(key=prio)
    top4 = items[:4]

    def card_txt(m: dict[str, Any]) -> str:
        if m["sport"] == "f1":
            f1d = m["f1"]
            top3 = " ".join(f"{d['pos']}.{d['code']}" for d in f1d["drivers"][:3])
            return f"{clamp('F1 ' + f1d['gpShort'] + ' · ' + m['statusShort'], 28)}\n{clamp(top3 or f1d['gpName'], 28)}"
        l, r, sep = (m["home"], m["away"], "vs") if m["sport"] == "soccer" else (m["away"], m["home"], "@")
        l1 = f"{l['abbr']} {sep} {r['abbr']}" if m["state"] == "pre" else f"{l['abbr']} {l['score'] or '0'}-{r['score'] or '0'} {r['abbr']}"
        l2 = f"{m['leagueTag']} · {m['statusDetail']}"
        return f"{clamp(l1, 28)}\n{clamp(l2, 28)}"

    def exp_txt(m: dict[str, Any]) -> str:
        if m["sport"] == "f1":
            f1d = m["f1"]
            top5 = "  ".join(f"{d['pos']}.{d['code']}" for d in f1d["drivers"][:5])
            return f"{clamp('[F1] ' + f1d['gpShort'] + ' · ' + m['statusShort'], 46)}\n{clamp(top5 or f1d['gpName'], 46)}"
        l, r, sep = (m["home"], m["away"], "vs") if m["sport"] == "soccer" else (m["away"], m["home"], "@")
        matchup = f"{l['abbr']} {sep} {r['abbr']}" if m["state"] == "pre" else f"{l['abbr']} {l['score'] or '0'}-{r['score'] or '0'} {r['abbr']}"
        return f"{clamp('[' + m['leagueTag'] + '] ' + matchup + ' · ' + m['statusDetail'], 46)}\n{clamp(l['name'] + ' ' + sep + ' ' + r['name'], 46)}"

    widget = {
        f"card{i+1}": card_txt(top4[i]) if i < len(top4) else "—\nStandby"
        for i in range(4)
    }
    for i in range(4):
        widget[f"exp{i+1}"] = exp_txt(top4[i]) if i < len(top4) else "—\nMonitoring watchlist"

    scheduler = {}
    for sp in ("nba", "soccer", "nfl", "mlb", "f1"):
        sp_items = [m for m in items if m["sport"] == sp]
        live_c = sum(1 for m in sp_items if m["state"] == "in")
        pre_times = sorted(m["startTime"] for m in sp_items if m["state"] == "pre" and (parse_iso(m["startTime"]) or now) > now)
        mode = "LIVE" if live_c else ("SLEEP" if sp_items else "OFFSEASON")
        if pre_times:
            dh = ((parse_iso(pre_times[0]) or now) - now).total_seconds() / 60.0
            if dh <= 5:
                mode = "LIVE"
            elif dh <= 30:
                mode = "PRE"
            elif dh > 14 * 24 * 60:
                mode = "OFFSEASON"
        scheduler[sp] = {
            "sport": sp,
            "mode": mode,
            "ttlSeconds": 30 if mode == "LIVE" else (300 if mode == "PRE" else (21600 if mode == "SLEEP" else 43200)),
            "liveCount": live_c,
            "nextKickoff": pre_times[0] if pre_times else None,
            "lastScheduleSyncAt": now.isoformat().replace("+00:00", "Z"),
            "upstreamCallsToday": calls_by_sport[sp],
        }

    tz = timezone(timedelta(minutes=TZ_OFFSET_MIN))
    payload = {
        "schemaVersion": 1,
        "updatedAt": now.isoformat().replace("+00:00", "Z"),
        "updatedAtDisplay": now.astimezone(tz).strftime("%m/%d %H:%M"),
        "source": "bundled-cache",
        "nextPollSec": 25 if any(m["state"] == "in" for m in items) else 120,
        "liveCount": sum(1 for m in items if m["state"] == "in"),
        "widget": widget,
        "items": items[:32],
        "scheduler": scheduler,
        "watchlist": {"teams": TEAMS, "f1Enabled": True, "tzOffsetMinutes": TZ_OFFSET_MIN},
    }

    encoded = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    for target in (ROOT / "src" / "fallback-sports.json", ROOT / "public" / "sports.json"):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(encoded, encoding="utf-8")
        print(f"Wrote {target} ({len(items[:32])} items, {len(encoded.encode('utf-8'))} bytes)")

    print("Widget preview:")
    for i in range(1, 5):
        print(f"  card{i}: {widget[f'card{i}'].replace(chr(10), ' / ')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
