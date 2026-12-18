#!/usr/bin/env python3
"""Writes a plain ISO 9660 image the PS2 can boot from.

Usage: make-iso.py <source folder> <output.iso> [volume name]

Standard library only, so it runs offline. Used by build-iso.sh.

Why not hdiutil: it stores file names without the ";1" version suffix. The PS2
BIOS looks up the boot file by its exact name ("SPKY_000.01;1"), does not find
it and crashes into a black screen.

What this writes: names in upper case, files with ";1", no Joliet and no Rock
Ridge. Names can be up to 31 characters (ISO 9660 level 2).
"""

import os
import re
import struct
import sys
import time

SECTOR = 2048
MAX_NAME = 31
MAX_DEPTH = 8
VALID_NAME = re.compile(r"^[A-Z0-9_.\-]+$")
SKIP = re.compile(r"^(\.DS_Store|\._.*)$")


def both16(n):
    return struct.pack("<H", n) + struct.pack(">H", n)


def both32(n):
    return struct.pack("<I", n) + struct.pack(">I", n)


def sectors(size):
    return (size + SECTOR - 1) // SECTOR


def pad_sector(data):
    return data + b"\0" * (-len(data) % SECTOR)


class Node:
    def __init__(self, name, source, is_dir, parent=None):
        self.name = name  # name on disc, upper case, without ";1"
        self.source = source
        self.is_dir = is_dir
        self.parent = parent or self
        self.children = []
        self.extent = 0
        self.size = 0 if is_dir else os.path.getsize(source)
        self.number = 0  # directory number in the path table

    def ident(self):
        return (self.name if self.is_dir else self.name + ";1").encode("ascii")


def scan(folder, node, depth, problems):
    seen = {}
    for entry in sorted(os.listdir(folder)):
        if SKIP.match(entry):
            continue
        source = os.path.join(folder, entry)
        name = entry.upper()
        if not VALID_NAME.match(name):
            problems.append(f"{source}: only A-Z, 0-9, _ . - work on a PS2 disc")
        if len(name) > MAX_NAME:
            problems.append(f"{source}: name is longer than {MAX_NAME} characters")
        if name in seen:
            problems.append(f"{source}: same disc name as {seen[name]}")
        seen[name] = source
        is_dir = os.path.isdir(source)
        child = Node(name, source, is_dir, node)
        node.children.append(child)
        if is_dir:
            if depth + 1 > MAX_DEPTH:
                problems.append(f"{source}: more than {MAX_DEPTH} folders deep")
            scan(source, child, depth + 1, problems)
    node.children.sort(key=lambda c: c.ident())


def record(ident, extent, size, is_dir, date):
    length = 33 + len(ident)
    padding = length % 2
    return (
        bytes([length + padding, 0])
        + both32(extent)
        + both32(size)
        + date
        + bytes([2 if is_dir else 0, 0, 0])
        + both16(1)
        + bytes([len(ident)])
        + ident
        + b"\0" * padding
    )


def directory_data(node, date):
    records = [
        record(b"\x00", node.extent, node.size, True, date),
        record(b"\x01", node.parent.extent, node.parent.size, True, date),
    ]
    for child in node.children:
        records.append(record(child.ident(), child.extent, child.size, child.is_dir, date))
    data = b""
    for rec in records:
        # A record may not cross a sector boundary.
        if len(data) % SECTOR + len(rec) > SECTOR:
            data = pad_sector(data)
        data += rec
    return pad_sector(data)


def path_table(dirs, endian):
    table = b""
    for d in dirs:
        ident = b"\x00" if d.parent is d else d.ident()
        table += bytes([len(ident), 0])
        table += struct.pack(endian + "I", d.extent)
        table += struct.pack(endian + "H", d.parent.number)
        table += ident + b"\0" * (len(ident) % 2)
    return table


def text(value, length):
    return value.encode("ascii").ljust(length, b" ")


def main():
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    source, output = sys.argv[1], sys.argv[2]
    volume = (sys.argv[3] if len(sys.argv) == 4 else "PS2GAME").upper()

    root = Node("", source, True)
    problems = []
    scan(source, root, 1, problems)
    if problems:
        sys.exit("Cannot build the ISO:\n  " + "\n  ".join(problems))

    # Path table order: level by level, each level in parent then name order.
    dirs = [root]
    for d in dirs:
        dirs.extend(c for c in d.children if c.is_dir)
    for number, d in enumerate(dirs, start=1):
        d.number = number
    files = []

    def collect(node):
        for child in node.children:
            if child.is_dir:
                collect(child)
            else:
                files.append(child)

    collect(root)

    now = time.gmtime()
    date7 = bytes([now.tm_year - 1900, now.tm_mon, now.tm_mday, now.tm_hour, now.tm_min, now.tm_sec, 0])
    date17 = time.strftime("%Y%m%d%H%M%S00", now).encode("ascii") + b"\0"
    no_date = b"0" * 16 + b"\0"

    # Directory sizes do not depend on extents, so measure them first.
    for d in dirs:
        d.size = len(directory_data(d, date7))

    table_size = len(path_table(dirs, "<"))
    table_sectors = sectors(table_size)
    l_table = 18
    m_table = l_table + table_sectors
    position = m_table + table_sectors
    for d in dirs:
        d.extent = position
        position += sectors(d.size)
    for f in files:
        f.extent = position
        position += sectors(f.size)
    # Trailing padding, so the last file is not at the very edge of the disc.
    total = position + 150

    root_record = record(b"\x00", root.extent, root.size, True, date7)
    pvd = (
        b"\x01CD001\x01\x00"
        + text("PLAYSTATION", 32)
        + text(volume, 32)
        + b"\0" * 8
        + both32(total)
        + b"\0" * 32
        + both16(1)
        + both16(1)
        + both16(SECTOR)
        + both32(table_size)
        + struct.pack("<II", l_table, 0)
        + struct.pack(">II", m_table, 0)
        + root_record
        + text("", 128)  # volume set
        + text("", 128)  # publisher
        + text("", 128)  # data preparer
        + text("PLAYSTATION", 128)  # application
        + text("", 37) * 3  # copyright, abstract, bibliographic files
        + date17  # created
        + date17  # modified
        + no_date  # expires
        + no_date  # effective
        + b"\x01\x00"
    )

    with open(output, "wb") as iso:
        iso.write(b"\0" * (16 * SECTOR))
        iso.write(pad_sector(pvd))
        iso.write(pad_sector(b"\xffCD001\x01"))
        iso.write(pad_sector(path_table(dirs, "<")))
        iso.write(pad_sector(path_table(dirs, ">")))
        for d in dirs:
            assert iso.tell() == d.extent * SECTOR
            iso.write(directory_data(d, date7))
        for f in files:
            assert iso.tell() == f.extent * SECTOR
            with open(f.source, "rb") as src:
                data = src.read()
            if len(data) != f.size:
                sys.exit(f"{f.source} changed while building")
            iso.write(pad_sector(data))
        iso.write(b"\0" * (150 * SECTOR))
        assert iso.tell() == total * SECTOR

    print(f"{len(files)} files, {len(dirs)} folders, {total * SECTOR // 1024} KB")


if __name__ == "__main__":
    main()
