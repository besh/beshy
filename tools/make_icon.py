"""Packs tools/icon/<size>.png into web/icon.ico without any image library.
Sizes under 256 are stored as 32-bit bitmaps (what every Windows API reads); 256 stays PNG.
The artwork master is web/logo.svg; the PNGs are exports of it.
Usage: python tools/make_icon.py"""
import os, struct, zlib
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tools", "icon")

def rgba(png):
    """Decodes an 8-bit RGB/RGBA, non-interlaced PNG to (w, h, rows of RGBA bytes)."""
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    p, idat = 8, b""
    while p < len(png):
        n, t = struct.unpack(">I4s", png[p:p + 8])
        d = png[p + 8:p + 8 + n]; p += 12 + n
        if t == b"IHDR":
            w, h, depth, ctype, _, _, lace = struct.unpack(">IIBBBBB", d)
            assert depth == 8 and ctype in (2, 6) and lace == 0, (depth, ctype, lace)
        elif t == b"IDAT":
            idat += d
    bpp = 4 if ctype == 6 else 3
    raw, stride, rows, prev = zlib.decompress(idat), w * bpp, [], bytearray(w * bpp)
    for y in range(h):
        f = raw[y * (stride + 1)]
        cur = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = cur[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if f == 1: cur[i] = (cur[i] + a) & 255
            elif f == 2: cur[i] = (cur[i] + b) & 255
            elif f == 3: cur[i] = (cur[i] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                cur[i] = (cur[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        prev = cur
        if bpp == 3:
            cur = bytearray(b"".join(bytes(cur[i:i + 3]) + b"\xff" for i in range(0, stride, 3)))
        rows.append(cur)
    return w, h, rows

def dib(png):
    w, h, rows = rgba(png)
    out = struct.pack("<IiiHHIIiiII", 40, w, h * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    for r in reversed(rows):
        out += b"".join(bytes((r[i + 2], r[i + 1], r[i], r[i + 3])) for i in range(0, w * 4, 4))
    mask_row = b"\x00" * (((w + 31) // 32) * 4)
    return out + mask_row * h

sizes = sorted(int(f[:-4]) for f in os.listdir(SRC) if f.endswith(".png"))
blobs = []
for s in sizes:
    png = open(os.path.join(SRC, "%d.png" % s), "rb").read()
    blobs.append(png if s >= 256 else dib(png))
off = 6 + 16 * len(sizes)
entries = b""
for s, b in zip(sizes, blobs):
    entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(b), off)
    off += len(b)
open(os.path.join(ROOT, "web", "icon.ico"), "wb").write(struct.pack("<HHH", 0, 1, len(sizes)) + entries + b"".join(blobs))
print("icon.ico:", sizes)
