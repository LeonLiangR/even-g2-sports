#!/usr/bin/env python3
"""
Static validator for Even Hub app.json, widget/manifest.json, widget/layout.json,
widget/fixture.json, 24x24 icon PNG rules, and bundled sports.json payload.
"""

from __future__ import annotations

import json
import re
import struct
import sys
import zlib
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
ERRORS: list[str] = []


def err(msg: str) -> None:
    ERRORS.append(msg)


def resolve_jsonpath(data: Any, path: str) -> Any:
    if not path.startswith("$"):
        return None
    cur = data
    rest = path[1:].lstrip(".")
    if not rest:
        return cur
    for part in rest.split("."):
        m = re.match(r"^([^\[\]]+)(?:\[(\d+)\])?$", part)
        if not m:
            return None
        key, idx = m.group(1), m.group(2)
        if isinstance(cur, dict) and key in cur:
            cur = cur[key]
        else:
            return None
        if idx is not None:
            if isinstance(cur, list) and int(idx) < len(cur):
                cur = cur[int(idx)]
            else:
                return None
    return cur


def validate_app_json() -> None:
    p = ROOT / "app.json"
    if not p.exists():
        err("Missing app.json")
        return
    d = json.loads(p.read_text(encoding="utf-8"))
    pkg = d.get("package_id", "")
    if not re.match(r"^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$", pkg):
        err(f"app.json invalid package_id: {pkg}")
    if d.get("edition") != "202601":
        err(f"app.json edition must be '202601', got {d.get('edition')}")
    if not (1 <= len(d.get("name", "")) <= 20):
        err("app.json name must be 1..20 chars")
    if not re.match(r"^\d+\.\d+\.\d+$", d.get("version", "")):
        err(f"app.json version must be x.y.z, got {d.get('version')}")
    if d.get("min_sdk_version") != "0.0.16":
        err(f"app.json min_sdk_version should be '0.0.16', got {d.get('min_sdk_version')}")
    perms = d.get("permissions")
    if not isinstance(perms, list):
        err("app.json permissions must be an array")
    else:
        for perm in perms:
            if not isinstance(perm, dict) or "name" not in perm or "desc" not in perm:
                err(f"app.json invalid permission entry: {perm}")
            if perm.get("name") == "network" and not isinstance(perm.get("whitelist"), list):
                err("app.json network permission requires whitelist array")


def validate_layout() -> dict[str, set[str]]:
    p = ROOT / "public" / "widget" / "layout.json"
    if not p.exists():
        err("Missing public/widget/layout.json")
        return {}
    d = json.loads(p.read_text(encoding="utf-8"))
    view_names: dict[str, set[str]] = {}
    for view_key, (max_w, max_h) in {"card": (352, 288), "expanded": (576, 288)}.items():
        view = d.get(view_key)
        if not isinstance(view, dict):
            err(f"layout.json missing view: {view_key}")
            continue
        texts = view.get("textObject", [])
        imgs = view.get("imageObject", [])
        total = view.get("containerTotalNum")
        if total != len(texts) + len(imgs) or total < 1:
            err(f"layout.json {view_key}: containerTotalNum mismatch")
        if len(texts) > 8:
            err(f"layout.json {view_key}: max 8 text containers")
        ids, names = set(), set()
        for t in texts:
            cid, cname = t.get("containerID"), t.get("containerName", "")
            if cid in ids:
                err(f"layout.json {view_key}: duplicate containerID {cid}")
            ids.add(cid)
            if cname in names or not cname or len(cname) > 16:
                err(f"layout.json {view_key}: invalid containerName '{cname}'")
            names.add(cname)
            x, y, w, h = t["xPosition"], t["yPosition"], t["width"], t["height"]
            if x < 0 or y < 0 or x + w > max_w or y + h > max_h:
                err(f"layout.json {view_key}.{cname}: out of bounds")
            if h % 28 != 0:
                err(f"layout.json {view_key}.{cname}: height {h} not multiple of 28")
            if len(str(t.get("content", "")).encode("utf-8")) > 32:
                err(f"layout.json {view_key}.{cname}: initial content > 32B")
        view_names[view_key] = names
    return view_names


def validate_manifest(view_names: dict[str, set[str]]) -> None:
    p = ROOT / "public" / "widget" / "manifest.json"
    if not p.exists():
        err("Missing public/widget/manifest.json")
        return
    m = json.loads(p.read_text(encoding="utf-8"))
    data_cfg = m.get("data", {})
    interval = data_cfg.get("interval")
    legacy_interval = m.get("interval", {}).get("seconds")
    if not isinstance(interval, int) or interval < 60:
        err(f"manifest.json data.interval must be >= 60, got {interval}")
    if interval != legacy_interval:
        err("manifest.json interval mismatch")
    if data_cfg.get("endpoint") != data_cfg.get("request", {}).get("url"):
        err("manifest.json endpoint != request.url")
    if data_cfg.get("request", {}).get("method") != "GET":
        err("manifest.json method must be GET")

    rmap = data_cfg.get("responseMap", {})
    bindings = m.get("bindings", {})
    all_containers = set().union(*view_names.values()) if view_names else set()
    for cname in all_containers:
        if cname not in bindings:
            err(f"manifest.json missing binding for '{cname}'")

    samples: list[tuple[str, Any]] = [("defaultData", m.get("defaultData", {}).get("response"))]
    fix_p = ROOT / "public" / "widget" / "fixture.json"
    if fix_p.exists():
        samples.append(("fixture.json", json.loads(fix_p.read_text(encoding="utf-8")).get("response")))
    live_p = ROOT / "public" / "sports.json"
    if live_p.exists():
        raw = live_p.read_bytes()
        if len(raw) > 256 * 1024:
            err(f"public/sports.json size {len(raw)}B > 256KB")
        samples.append(("public/sports.json", json.loads(raw.decode("utf-8"))))

    for label, obj in samples:
        if not isinstance(obj, dict):
            err(f"{label}: response invalid")
            continue
        mapped = {k: resolve_jsonpath(obj, jp) for k, jp in rmap.items()}
        for cname, bspec in bindings.items():
            frm = bspec.get("from", "")
            if frm.startswith("data."):
                val = mapped.get(frm[5:])
                if not isinstance(val, str) or not val.strip():
                    err(f"{label}: '{cname}' resolved empty")
                elif len(val.encode("utf-8")) > 512:
                    err(f"{label}: '{cname}' > 512B")


def validate_icon(icon_path: Path) -> None:
    if not icon_path.exists():
        err(f"Missing icon: {icon_path}")
        return
    data = icon_path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        err(f"{icon_path}: not a PNG")
        return
    pos, w, h, color_type = 8, 0, 0, 0
    idat = bytearray()
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        tag = data[pos + 4 : pos + 8]
        body = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if tag == b"IHDR":
            w, h, _, color_type = struct.unpack(">IIBB", body[:10])
        elif tag == b"IDAT":
            idat.extend(body)
    if (w, h) != (24, 24) or color_type != 6:
        err(f"{icon_path}: expected 24x24 RGBA PNG")
        return
    raw = zlib.decompress(bytes(idat))
    grid = [[False] * 24 for _ in range(24)]
    stride = 1 + 24 * 4
    for y in range(24):
        row = raw[y * stride + 1 : (y + 1) * stride]
        for x in range(24):
            rgba = tuple(row[x * 4 : x * 4 + 4])
            if rgba[3] == 0:
                grid[y][x] = False
            elif rgba == (0xF4, 0xF4, 0xF4, 0xFF):
                grid[y][x] = True
            else:
                err(f"{icon_path}: invalid pixel RGBA {rgba}")
                return
    consumed = [[False] * 24 for _ in range(24)]
    for y in range(24):
        for x in range(24):
            if grid[y][x] and not consumed[y][x]:
                if x + 1 >= 24 or y + 1 >= 24:
                    err(f"{icon_path}: edge pixel cannot form 2x2 block")
                    return
                for dy in (0, 1):
                    for dx in (0, 1):
                        if not grid[y + dy][x + dx] or consumed[y + dy][x + dx]:
                            err(f"{icon_path}: broken 2x2 block at ({x},{y})")
                            return
                        consumed[y + dy][x + dx] = True


def main() -> int:
    validate_app_json()
    views = validate_layout()
    validate_manifest(views)
    validate_icon(ROOT / "icon.png")
    validate_icon(ROOT / "public" / "widget" / "icon.png")
    if ERRORS:
        print("VALIDATION FAILED:")
        for e in ERRORS:
            print(f"  - {e}")
        return 1
    print("ALL EVEN HUB SPORTS WIDGET & ICON CHECKS PASSED!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
