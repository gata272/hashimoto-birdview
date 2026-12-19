#!/usr/bin/env python3
"""PLATEAU geometry JSON -> compact binary for the web scene.

Subset: radius 2400 m around Hashimoto Station (the whole extracted
3x3-mesh area, 15,779 buildings). Far footprints are simplified harder. Buildings: footprint (largest horizontal polygon of the
LOD1 solid) + base/top elevation. Roads: flat polygons.
Quantization: decimeters in int16. Format (little-endian):
  magic 'HBV1', u32 nBuildings, u32 nRoads
  building: u8 npts, i16 baseDm, i16 topDm, u8 seed, npts * (i16 xDm, i16 yDm)
  road:     u8 npts, npts * (i16 xDm, i16 yDm)
Coordinates: x=east, y=north, meters from station origin; z normalized -138.5.
"""
import json, math, struct, os, hashlib

SRC = os.path.expanduser(
    "~/workspace/repos/hashimoto-plateau-spike/data/hashimoto_geometry.json")
DST = os.path.join(os.path.dirname(__file__), "..", "web", "public", "city.bin")
CX, CY, R = 0.0, 0.0, 2400.0
Z0 = 138.5


def area(poly):
    a = 0.0
    for i in range(len(poly)):
        x1, y1 = poly[i][0], poly[i][1]
        x2, y2 = poly[(i + 1) % len(poly)][0], poly[(i + 1) % len(poly)][1]
        a += x1 * y2 - x2 * y1
    return a / 2.0


def simplify(pts, tol=0.35, collinear=0.25):
    """Drop near-collinear / duplicate points."""
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > tol:
            out.append(p)
    if len(out) > 1 and math.hypot(out[0][0] - out[-1][0],
                                   out[0][1] - out[-1][1]) <= tol:
        out.pop()
    changed = True
    while changed and len(out) > 3:
        changed = False
        keep = []
        for i, p in enumerate(out):
            a, b = out[i - 1], out[(i + 1) % len(out)]
            # distance from p to segment a-b
            dx, dy = b[0] - a[0], b[1] - a[1]
            L = math.hypot(dx, dy) or 1e-9
            dist = abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L
            if dist < collinear:
                changed = True
            else:
                keep.append(p)
        out = keep
    return out


d = json.load(open(SRC))
buildings = []
for b in d["buildings"]:
    if math.hypot(b["c"][0] - CX, b["c"][1] - CY) > R:
        continue
    horiz = [p for p in b["polys"]
             if max(q[2] for q in p) - min(q[2] for q in p) < 0.6 and len(p) >= 3]
    if not horiz:
        continue
    foot = max(horiz, key=lambda p: abs(area(p)))
    if abs(area(foot)) < 4.0:
        continue
    dist = math.hypot(b["c"][0] - CX, b["c"][1] - CY)
    tol, col = (0.35, 0.25) if dist < 1200 else (0.9, 0.6)
    pts = simplify([(p[0], p[1]) for p in foot], tol=tol, collinear=col)
    if len(pts) < 3 or len(pts) > 250:
        continue
    zs = [p[2] for poly in b["polys"] for p in poly]
    base, top = min(zs) - Z0, max(zs) - Z0
    if top - base < 1.5:
        top = base + max(b["h"], 2.5)
    seed = int(hashlib.md5(struct.pack("<2i", b["c"][0], b["c"][1]))
               .hexdigest()[:2], 16)
    buildings.append((pts, base, top, seed))

roads = []
for poly in d["roads"]:
    cx = sum(p[0] for p in poly) / len(poly)
    cy = sum(p[1] for p in poly) / len(poly)
    if math.hypot(cx - CX, cy - CY) > R:
        continue
    pts = simplify([(p[0], p[1]) for p in poly], tol=0.5, collinear=0.35)
    if 3 <= len(pts) <= 250 and abs(area(pts)) > 6.0:
        roads.append(pts)

with open(DST, "wb") as f:
    f.write(b"HBV1")
    f.write(struct.pack("<II", len(buildings), len(roads)))
    for pts, base, top, seed in buildings:
        f.write(struct.pack("<BhhB", len(pts), round(base * 10),
                            round(top * 10), seed))
        for x, y in pts:
            f.write(struct.pack("<hh", round(x * 10), round(y * 10)))
    for pts in roads:
        f.write(struct.pack("<B", len(pts)))
        for x, y in pts:
            f.write(struct.pack("<hh", round(x * 10), round(y * 10)))

size = os.path.getsize(DST)
import gzip
gz = len(gzip.compress(open(DST, "rb").read(), 9))
print(f"buildings {len(buildings)} roads {len(roads)} "
      f"bin {size/1024:.0f}KB gzip {gz/1024:.0f}KB")
