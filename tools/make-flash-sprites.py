#!/usr/bin/env python3
"""
Makes white silhouette copies of sprite sheets, used to flash a character
when it is hit. The PS2 tints images by multiplying their colors, so a tint
can't turn dark pixels white; a pre-made white sheet can.

Each input is written to a `flash/` folder next to it, with the same name.
Only 8-bit RGBA, non-interlaced PNGs are supported (what the sprite packs use).

Usage: tools/make-flash-sprites.py <sheet.png> [<sheet.png> ...]
"""
import struct
import sys
import zlib
from pathlib import Path

SIGNATURE = b"\x89PNG\r\n\x1a\n"


def read_chunks(data):
    pos = len(SIGNATURE)
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos : pos + 4])
        kind = data[pos + 4 : pos + 8]
        yield kind, data[pos + 8 : pos + 8 + length]
        pos += 12 + length


def paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def decode_rgba(path):
    data = path.read_bytes()
    if not data.startswith(SIGNATURE):
        raise ValueError(f"{path}: not a PNG")
    idat = b""
    for kind, body in read_chunks(data):
        if kind == b"IHDR":
            width, height, depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if (depth, color_type, interlace) != (8, 6, 0):
                raise ValueError(f"{path}: only 8-bit RGBA non-interlaced PNGs are supported")
        elif kind == b"IDAT":
            idat += body
    raw = zlib.decompress(idat)
    stride = width * 4
    rows = []
    previous = bytearray(stride)
    pos = 0
    for _ in range(height):
        kind = raw[pos]
        line = bytearray(raw[pos + 1 : pos + 1 + stride])
        pos += 1 + stride
        for i in range(stride):
            left = line[i - 4] if i >= 4 else 0
            up = previous[i]
            up_left = previous[i - 4] if i >= 4 else 0
            if kind == 1:
                line[i] = (line[i] + left) & 0xFF
            elif kind == 2:
                line[i] = (line[i] + up) & 0xFF
            elif kind == 3:
                line[i] = (line[i] + (left + up) // 2) & 0xFF
            elif kind == 4:
                line[i] = (line[i] + paeth(left, up, up_left)) & 0xFF
        rows.append(line)
        previous = line
    return width, height, rows


def encode_rgba(path, width, height, rows):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    pixels = b"".join(b"\x00" + bytes(row) for row in rows)
    path.write_bytes(
        SIGNATURE + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(pixels, 9)) + chunk(b"IEND", b"")
    )


def whiten(rows):
    for row in rows:
        for i in range(0, len(row), 4):
            if row[i + 3] > 0:
                row[i : i + 3] = b"\xff\xff\xff"


def main(paths):
    if not paths:
        sys.exit(__doc__)
    for name in paths:
        source = Path(name)
        width, height, rows = decode_rgba(source)
        whiten(rows)
        target = source.parent / "flash" / source.name
        target.parent.mkdir(exist_ok=True)
        encode_rgba(target, width, height, rows)
        print(f"{source} -> {target}")


if __name__ == "__main__":
    main(sys.argv[1:])
