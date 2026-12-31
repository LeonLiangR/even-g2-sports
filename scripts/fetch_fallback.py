#!/usr/bin/env python3
"""
Fetch a live/recent ESPN snapshot for the default watchlist (14 teams + F1)
using the exact Simplified Chinese dictionaries in shared/zh-names.ts, and write
bundled fallback JSON to src/fallback-sports.json & public/sports.json.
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
CARD_INNER_PX = 326.0
EXPANDED_INNER_PX = 544.0

TEAMS = [
    {"id": "2", "sport": "nba", "abbr": "凯尔特人", "name": "波士顿凯尔特人", "leagueSlug": "nba", "enabled": True},
    {"id": "24", "sport": "nba", "abbr": "马刺", "name": "圣安东尼奥马刺", "leagueSlug": "nba", "enabled": True},
    {"id": "124", "sport": "soccer", "abbr": "多特蒙德", "name": "多特蒙德", "leagueSlug": "ger.1", "enabled": True},
    {"id": "359", "sport": "soccer", "abbr": "阿森纳", "name": "阿森纳", "leagueSlug": "eng.1", "enabled": True},
    {"id": "363", "sport": "soccer", "abbr": "切尔西", "name": "切尔西", "leagueSlug": "eng.1", "enabled": True},
    {"id": "349", "sport": "soccer", "abbr": "伯恩茅斯", "name": "伯恩茅斯", "leagueSlug": "eng.1", "enabled": True},
    {"id": "366", "sport": "soccer", "abbr": "桑德兰", "name": "桑德兰", "leagueSlug": "eng.1", "enabled": True},
    {"id": "83", "sport": "soccer", "abbr": "巴塞罗那", "name": "巴塞罗那", "leagueSlug": "esp.1", "enabled": True},
    {"id": "33", "sport": "nfl", "abbr": "乌鸦", "name": "巴尔的摩乌鸦", "leagueSlug": "nfl", "enabled": True},
    {"id": "26", "sport": "nfl", "abbr": "海鹰", "name": "西雅图海鹰", "leagueSlug": "nfl", "enabled": True},
    {"id": "25", "sport": "nfl", "abbr": "49人", "name": "旧金山49人", "leagueSlug": "nfl", "enabled": True},
    {"id": "28", "sport": "nfl", "abbr": "指挥官", "name": "华盛顿指挥官", "leagueSlug": "nfl", "enabled": True},
    {"id": "2", "sport": "mlb", "abbr": "红袜", "name": "波士顿红袜", "leagueSlug": "mlb", "enabled": True},
    {"id": "19", "sport": "mlb", "abbr": "道奇", "name": "洛杉矶道奇", "leagueSlug": "mlb", "enabled": True},
]


def load_ts_dict(var_name: str) -> dict[str, str]:
    src = (ROOT / "shared" / "zh-names.ts").read_text(encoding="utf-8")
    m = re.search(rf"{var_name}[^=]*=\s*\{{(.*?)\n\}}", src, re.S)
    if not m:
        return {}
    return dict(re.findall(r"'([^']+)'\s*:\s*'([^']+)'", m.group(1)))


NBA_ZH = load_ts_dict("NBA_ZH_BY_ID")
NFL_ZH = load_ts_dict("NFL_ZH_BY_ID")
MLB_ZH = load_ts_dict("MLB_ZH_BY_ID")
SOCCER_ZH = load_ts_dict("SOCCER_ZH_BY_ID")
SOCCER_LEAGUE_ZH = load_ts_dict("SOCCER_LEAGUE_ZH")

SOCCER_PATTERNS = [
    (r"premier-league|eng\.1", "英超", "eng.1"),
    (r"championship|eng\.2", "英冠", "eng.2"),
    (r"fa-cup|eng\.fa", "足总杯", "eng.fa"),
    (r"carabao|league-cup|efl-cup|eng\.league_cup", "联赛杯", "eng.league_cup"),
    (r"2-bundesliga|ger\.2", "德乙", "ger.2"),
    (r"bundesliga|ger\.1", "德甲", "ger.1"),
    (r"dfb-pokal|ger\.dfb_pokal", "德国杯", "ger.dfb_pokal"),
    (r"laliga|la-liga|esp\.1", "西甲", "esp.1"),
    (r"copa-del-rey|esp\.copa_del_rey", "国王杯", "esp.copa_del_rey"),
    (r"champions-league|uefa\.champions", "欧冠", "uefa.champions"),
    (r"conference-league|uefa\.europa\.conf", "欧协联", "uefa.europa.conf"),
    (r"europa-league|uefa\.europa", "欧联", "uefa.europa"),
    (r"friendly|club\.friendly", "友谊赛", "club.friendly"),
]

F1_FIA = {
    "verstappen": "VER", "norris": "NOR", "piastri": "PIA", "leclerc": "LEC",
    "hamilton": "HAM", "russell": "RUS", "antonelli": "ANT", "alonso": "ALO",
    "stroll": "STR", "sainz": "SAI", "albon": "ALB", "gasly": "GAS",
    "colapinto": "COL", "doohan": "DOO", "ocon": "OCO", "bearman": "BEA",
    "lawson": "LAW", "tsunoda": "TSU", "hadjar": "HAD", "lindblad": "LIN",
    "hulkenberg": "HUL", "bortoleto": "BOR", "bottas": "BOT", "perez": "PER",
}

GP_ZH = [
    (r"australian", "澳大利亚站"), (r"chinese", "中国站"), (r"japanese", "日本站"),
    (r"bahrain", "巴林站"), (r"saudi", "沙特站"), (r"miami", "迈阿密站"),
    (r"emilia|imola", "伊莫拉站"), (r"monaco", "摩纳哥站"), (r"spanish|spain|madrid|barcelona", "西班牙站"),
    (r"canadian|canada", "加拿大站"), (r"austrian|austria", "奥地利站"), (r"british|silverstone", "英国站"),
    (r"belgian|belgium", "比利时站"), (r"hungarian|hungary", "匈牙利站"), (r"dutch|netherlands", "荷兰站"),
    (r"italian|italy|monza", "意大利站"), (r"azerbaijan|baku", "阿塞拜疆站"), (r"singapore", "新加坡站"),
    (r"united states|austin", "美国站"), (r"mexico|mexican", "墨西哥站"), (r"sao paulo|brazil", "巴西站"),
    (r"las vegas", "拉斯维加斯站"), (r"qatar", "卡塔尔站"), (r"abu dhabi", "阿布扎比站"),
]

SESS_ZH = {
    "FP1": "一练", "FP2": "二练", "FP3": "三练",
    "SQ": "冲刺排位", "SPRINT": "冲刺赛", "QUAL": "排位赛", "RACE": "正赛",
}


def char_px(ch: str) -> float:
    code = ord(ch)
    if ch == " ":
        return 6.0
    if ch in "•·":
        return 12.0
    if code < 128:
        if ch in "ilI1.,:;'|![]()":
            return 7.5
        if ch in "MW@#%&":
            return 15.0
        return 11.0
    if 0x4E00 <= code <= 0x9FFF or 0x3000 <= code <= 0x303F or 0xFF00 <= code <= 0xFFEF:
        return 20.5
    return 18.0


def truncate_px(s: str, max_px: float) -> str:
    s = re.sub(r"\s+", " ", s).strip()
    if sum(char_px(c) for c in s) <= max_px:
        return s
    budget = max_px - char_px("…")
    acc = 0.0
    out: list[str] = []
    for ch in s:
        w = char_px(ch)
        if acc + w > budget:
            break
        out.append(ch)
        acc += w
    return "".join(out).rstrip(" ，、；：,.·|") + "…"


def team_zh(sport: str, tid: str, name: str | None, abbr: str | None) -> str:
    if sport == "nba" and tid in NBA_ZH:
        return NBA_ZH[tid]
    if sport == "nfl" and tid in NFL_ZH:
        return NFL_ZH[tid]
    if sport == "mlb" and tid in MLB_ZH:
        return MLB_ZH[tid]
    if sport == "soccer" and tid in SOCCER_ZH:
        return SOCCER_ZH[tid]
    return (name or abbr or tid or "待定").strip()[:14]


def resolve_soccer_league(raw_slug: str, fallback_slug: str) -> tuple[str, str]:
    for cand in (raw_slug, fallback_slug):
        if not cand:
            continue
        low = cand.lower()
        if low in SOCCER_LEAGUE_ZH:
            return SOCCER_LEAGUE_ZH[low], low
        for pat, tag, canon in SOCCER_PATTERNS:
            if re.search(pat, cand, re.I):
                return tag, canon
    return "足球", fallback_slug or "eng.1"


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
        return "待定"
    tz = timezone(timedelta(minutes=TZ_OFFSET_MIN))
    l = dt.astimezone(tz)
    n = now.astimezone(tz)
    hm = l.strftime("%H:%M")
    if l.date() == n.date():
        return f"今天 {hm}"
    if l.date() == (n + timedelta(days=1)).date():
        return f"明天 {hm}"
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


def f1_code(athlete: dict[str, Any]) -> str:
    name = (athlete.get("displayName") or athlete.get("shortName") or "").strip()
    last = re.sub(r"[^A-Za-z]", "", name.split()[-1]).lower() if name else ""
    return F1_FIA.get(last, (last[:3] or "DRV").upper())


def gp_zh_name(full: str) -> str:
    for pat, zh in GP_ZH:
        if re.search(pat, full, re.I):
            return zh
    return "F1大奖赛"


def main() -> int:
    now = datetime.now(timezone.utc)
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    calls_by_sport = {k: 0 for k in ("nba", "soccer", "nfl", "mlb", "f1")}

    sport_groups: dict[str, list[dict[str, Any]]] = {"nba": [], "soccer": [], "nfl": [], "mlb": []}
    for t in TEAMS:
        sport_groups[t["sport"]].append(t)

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
            st_obj = comp.get("status") or {}
            st_type = st_obj.get("type") or {}
            raw_state = st_type.get("state", "pre")
            completed = bool(st_type.get("completed"))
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

            h_zh = team_zh(sport, hid, (h.get("team") or {}).get("shortDisplayName"), (h.get("team") or {}).get("abbreviation"))
            a_zh = team_zh(sport, aid, (a.get("team") or {}).get("shortDisplayName"), (a.get("team") or {}).get("abbreviation"))
            home = {
                "id": hid, "abbr": h_zh, "name": h_zh,
                "score": read_score(h.get("score")), "homeAway": "home",
                "winner": bool(h.get("winner")), "linescores": [],
            }
            away = {
                "id": aid, "abbr": a_zh, "name": a_zh,
                "score": read_score(a.get("score")), "homeAway": "away",
                "winner": bool(a.get("winner")), "linescores": [],
            }
            left, right, sep = (home, away, "vs") if sport == "soccer" else (away, home, "@")
            matchup = f"{left['abbr']} {sep} {right['abbr']}" if state == "pre" else f"{left['abbr']} {left['score'] or '0'}-{right['score'] or '0'} {right['abbr']}"

            if state == "pre":
                st_short = fmt_time(dt, now)
                status_tag = st_short
            elif state == "post":
                st_short = "完赛" if sport == "soccer" else "终场"
                status_tag = f"{st_short} {fmt_date(dt)}"
            else:
                clk = str(st_obj.get("displayClock") or "").strip()
                period = st_obj.get("period") or 0
                if sport == "soccer":
                    st_short = f"{clk}'" if clk and not clk.endswith("'") else (clk or "进行中")
                elif sport in ("nba", "nfl") and period:
                    st_short = f"第{period}节 {clk}".strip() if period <= 4 else f"加时 {clk}".strip()
                else:
                    st_short = clk or "进行中"
                status_tag = f"进行中 {st_short}"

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
                    f"状态：{status_tag}",
                    f"{'主队' if sport == 'soccer' else '客队'}：{left['abbr']}",
                    f"{'客队' if sport == 'soccer' else '主队'}：{right['abbr']}",
                ],
            }
            if item["id"] not in seen:
                seen.add(item["id"])
                items.append(item)

    # F1
    try:
        f1 = fetch_json("https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard")
        calls_by_sport["f1"] += 1
        for ev in f1.get("events", []):
            comps = ev.get("competitions", [])
            if not comps:
                continue
            chosen = comps[-1]
            gp_raw = str(ev.get("name") or "F1大奖赛")
            gp_short = gp_zh_name(gp_raw)
            sess_raw = str((chosen.get("type") or {}).get("abbreviation") or "RACE").upper()
            sess = SESS_ZH.get(sess_raw, "正赛")
            st_raw = (chosen.get("status", {}).get("type", {}) or {}).get("state", "post")
            state = "in" if st_raw == "in" else ("post" if st_raw == "post" else "pre")
            laps = chosen.get("status", {}).get("period") or None
            drivers = []
            for idx, d in enumerate(sorted(chosen.get("competitors", []), key=lambda x: x.get("order") or 99)):
                ath = d.get("athlete") or {}
                drivers.append({
                    "pos": d.get("order") or idx + 1,
                    "code": f1_code(ath),
                    "name": str(ath.get("shortName") or ath.get("displayName") or f"车手{idx+1}"),
                })
            top5 = "  ".join(f"{d['pos']}.{d['code']}" for d in drivers[:5])
            dt = parse_iso(chosen.get("date") or ev.get("date") or "") or now
            items.append({
                "id": f"f1:{ev['id']}:{sess}",
                "sport": "f1",
                "leagueTag": "F1",
                "leagueSlug": "f1",
                "state": state,
                "startTime": dt.isoformat().replace("+00:00", "Z"),
                "statusShort": f"{sess} 完赛" if state == "post" else sess,
                "statusDetail": f"{sess} 完赛" if state == "post" else sess,
                "isFollowed": True,
                "followedCount": 1,
                "highlights": [f"{d['pos']}.{d['code']}" for d in drivers[:5]],
                "f1": {"gpName": f"F1 {gp_short}", "gpShort": gp_short, "sessionCode": sess, "laps": laps, "drivers": drivers},
                "glassesLine1": f"F1 {gp_short} · {sess} 完赛",
                "glassesLine2": top5 or gp_short,
                "detailLines": [f"F1 · {gp_short}", f"阶段：{sess}" + (f" ({laps}圈)" if laps else ""), "--- 车手排名 ---"]
                + [f"P{d['pos']:>2} {d['code']} {d['name']}" for d in drivers[:12]],
            })
            break
    except Exception as exc:
        print(f"WARN F1 failed: {exc}")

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
            return f"{truncate_px('F1 ' + f1d['gpShort'] + ' · ' + m['statusShort'], CARD_INNER_PX)}\n{truncate_px(top3 or f1d['gpName'], CARD_INNER_PX)}"
        l, r, sep = (m["home"], m["away"], "vs") if m["sport"] == "soccer" else (m["away"], m["home"], "@")
        l1 = f"{l['abbr']} {sep} {r['abbr']}" if m["state"] == "pre" else f"{l['abbr']} {l['score'] or '0'}-{r['score'] or '0'} {r['abbr']}"
        l2 = f"{m['leagueTag']} · {m['statusDetail']}"
        return f"{truncate_px(l1, CARD_INNER_PX)}\n{truncate_px(l2, CARD_INNER_PX)}"

    def exp_txt(m: dict[str, Any]) -> str:
        if m["sport"] == "f1":
            f1d = m["f1"]
            top5 = "  ".join(f"{d['pos']}.{d['code']}" for d in f1d["drivers"][:5])
            return f"{truncate_px('[F1] ' + f1d['gpShort'] + ' · ' + m['statusShort'], EXPANDED_INNER_PX)}\n{truncate_px(top5 or f1d['gpName'], EXPANDED_INNER_PX)}"
        l, r, sep = (m["home"], m["away"], "vs") if m["sport"] == "soccer" else (m["away"], m["home"], "@")
        matchup = f"{l['abbr']} {sep} {r['abbr']}" if m["state"] == "pre" else f"{l['abbr']} {l['score'] or '0'}-{r['score'] or '0'} {r['abbr']}"
        return f"{truncate_px('[' + m['leagueTag'] + '] ' + matchup + ' · ' + m['statusDetail'], EXPANDED_INNER_PX)}\n{truncate_px(m['leagueTag'] + ' · ' + l['abbr'] + ' ' + sep + ' ' + r['abbr'], EXPANDED_INNER_PX)}"

    widget = {f"card{i+1}": card_txt(top4[i]) if i < len(top4) else "—\n待机中" for i in range(4)}
    for i in range(4):
        widget[f"exp{i+1}"] = exp_txt(top4[i]) if i < len(top4) else "—\n持续监控关注赛程"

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
            "sport": sp, "mode": mode,
            "ttlSeconds": 30 if mode == "LIVE" else (300 if mode == "PRE" else (21600 if mode == "SLEEP" else 43200)),
            "liveCount": live_c, "nextKickoff": pre_times[0] if pre_times else None,
            "lastScheduleSyncAt": now.isoformat().replace("+00:00", "Z"),
            "upstreamCallsToday": calls_by_sport[sp],
        }

    tz = timezone(timedelta(minutes=TZ_OFFSET_MIN))
    payload = {
        "schemaVersion": 2,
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
