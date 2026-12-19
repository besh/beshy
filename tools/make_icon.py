"""Draws Beshy's icon (an orange isometric cube) without any image library."""
import math, struct, zlib, os, sys
N, SS = 256, 4
def inside_hex(x, y, r):
    # pointy-top hexagon
    ax, ay = abs(x), abs(y)
    return ax <= r * 0.866 and ay <= r - ax * 0.5774
def pixel(px, py):
    acc = [0, 0, 0, 0]
    for sy in range(SS):
        for sx in range(SS):
            x = (px + (sx + .5) / SS) - N / 2
            y = (py + (sy + .5) / SS) - N / 2
            r = N * 0.46
            if not inside_hex(x, y, r):
                continue
            # faces of the cube: top rhombus, left, right
            if y < -abs(x) * 0.5774 + 0:
                c = (255, 190, 92)
            elif x < 0:
                c = (245, 150, 34)
            else:
                c = (214, 112, 20)
            # thin dark seams between faces
            d = min(abs(y + abs(x) * 0.5774), abs(x) if y > 0 else 99)
            if d < 3.2:
                c = (150, 74, 10)
            acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; acc[3] += 255
    n = SS * SS
    a = acc[3] / n
    if a == 0:
        return (0, 0, 0, 0)
    k = acc[3] / 255
    return (int(acc[0] / k), int(acc[1] / k), int(acc[2] / k), int(a))
rows = b''
for y in range(N):
    rows += b'\x00' + b''.join(bytes(pixel(x, y)) for x in range(N))
def chunk(t, d):
    return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b'')
out = sys.argv[1]
open(os.path.join(out, 'icon.png'), 'wb').write(png)
ico = struct.pack('<HHH', 0, 1, 1) + struct.pack('<BBBBHHII', 0, 0, 0, 0, 1, 32, len(png), 22) + png
open(os.path.join(out, 'icon.ico'), 'wb').write(ico)
