#!/usr/bin/env python3
"""
Configure your deployed Cloudflare Worker URL across app.json,
public/widget/manifest.json, and src/config.ts in one step.

Usage:
  python3 scripts/configure_worker.py https://even-g2-sports.<your-subdomain>.workers.dev
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/configure_worker.py <https://your-worker-domain>")
        return 1

    raw = sys.argv[1].strip().rstrip("/")
    raw = re.sub(r"/(feed|sports\.json)$", "", raw, flags=re.I)
    parsed = urlparse(raw)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        print(f"Invalid URL: {raw}")
        return 1

    origin = f"{parsed.scheme}://{parsed.netloc}"
    feed_url = f"{raw}/feed"

    # 1. app.json whitelist
    app_p = ROOT / "app.json"
    app_json = json.loads(app_p.read_text(encoding="utf-8"))
    for perm in app_json.get("permissions", []):
        if perm.get("name") == "network":
            perm["whitelist"] = [origin, "https://site.api.espn.com"]
    app_p.write_text(json.dumps(app_json, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 2. public/widget/manifest.json
    man_p = ROOT / "public" / "widget" / "manifest.json"
    manifest = json.loads(man_p.read_text(encoding="utf-8"))
    manifest["data"]["endpoint"] = feed_url
    manifest["data"]["request"]["url"] = feed_url
    man_p.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 3. src/config.ts
    cfg_p = ROOT / "src" / "config.ts"
    cfg_text = cfg_p.read_text(encoding="utf-8")
    new_cfg = re.sub(
        r"export const DEFAULT_WORKER_URL = '[^']*'",
        f"export const DEFAULT_WORKER_URL = '{raw}'",
        cfg_text,
    )
    cfg_p.write_text(new_cfg, encoding="utf-8")

    print("Configured Worker URL successfully:")
    print(f"  Origin: {origin}")
    print(f"  Widget Endpoint: {feed_url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
