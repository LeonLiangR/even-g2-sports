#!/usr/bin/env python3
"""
Generate an Even Hub compliant 24x24 PNG icon (transparent + opaque #F4F4F4,
strictly aligned on a 2x2 pixel block grid as required by evenhub CLI / portal).
Outputs both root `icon.png` (for evenhub create) and `public/widget/icon.png`.
"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

# 12x12 coarse grid -> scaled 2x2 to 24x24 so every lit pixel forms valid 2x2 blocks.
# Minimalist Trophy / Live Scoreboard glyph:
GRID_12 = [
    "............",
    "..########..",
    ".##......##.",
    ".#.#....#.#.",
    ".##.#..#.##.",
    "..#......#..",
    "...#....#...",
    "....####....",
    ".....##.....",
    "....####....",
    "..########..",
    "............",
]


def make_png_rgba(width: int, height: int, pixels: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(pixels[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def build_icon_bytes() -> bytes:
    buf = bytearray()
    for y in range(24):
        gy = y // 2
        for x in range(24):
            gx = x // 2
            if GRID_12[gy][gx] == "#":
                buf.extend((0xF4, 0xF4, 0xF4, 0xFF))
            else:
                buf.extend((0x00, 0x00, 0x00, 0x00))
    return make_png_rgba(24, 24, bytes(buf))


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    png = build_icon_bytes()
    for path in (root / "icon.png", root / "public" / "widget" / "icon.png"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(png)
        print(f"Wrote {path} ({len(png)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
