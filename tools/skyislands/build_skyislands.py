#!/usr/bin/env python3
"""
Phase 2A floating sky-island generator for Blender 5.3.
Sculpts 7 organic, natural Chinese Xianxia floating islands (no vertical tin-can walls, no sawtooth bottom spikes):
  - 2 broad tray-style immortal mountains (青云仙山, 飞霞仙山) with leveled reserved palace
    terraces, large carved sky lakes, spillway notches, massive waterfalls feeding the exact
    ground plunge pools, viewing pavilions, trees, grass & hanging vines.
  - 5 Avatar-style hanging karst spires (问剑孤峰, 蓬莱浮峰, 望海灵峰, 青云伴峰·东/西)
    with lush tops, hanging vines, pavilions and slender sky streams.
  - 1 hexagonal Chinese viewing pavilion (pavilion.glb) with upturned flying eaves.

Exports .glb meshes + manifest.json directly into assets/skyislands/.
"""
import json
import math
import os
import random

import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
OUT = os.path.join(ROOT, "assets", "skyislands")
os.makedirs(OUT, exist_ok=True)


def _hash2(ix, iz, seed):
    h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967296.0


def vnoise(x, z, seed=0):
    ix = math.floor(x)
    iz = math.floor(z)
    fx = x - ix
    fz = z - iz
    u = fx * fx * (3.0 - 2.0 * fx)
    v = fz * fz * (3.0 - 2.0 * fz)
    a = _hash2(ix, iz, seed)
    b = _hash2(ix + 1, iz, seed)
    c = _hash2(ix, iz + 1, seed)
    d = _hash2(ix + 1, iz + 1, seed)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


def fbm(x, z, octaves=4, seed=0):
    s = 0.0
    a = 0.5
    f = 1.0
    norm = 0.0
    for o in range(octaves):
        s += a * vnoise(x * f, z * f, seed + o * 31)
        norm += a
        a *= 0.5
        f *= 2.03
    return s / norm


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0) if abs(e1 - e0) > 1e-6 else 0.0))
    return t * t * (3.0 - 2.0 * t)


def clamp(v, a, b):
    return a if v < a else (b if v > b else v)


# Author in Three.js Y-up (lx, ly, lz) -> Blender Z-up (lx, -lz, ly).
# export_yup=True maps it straight back to Three.js (lx, ly, lz).
def to_bl(lx, ly, lz):
    return (lx, -lz, ly)


ISLAND_SPECS = [
    {
        "id": "qingyun",
        "name": "青云仙山",
        "kind": "tray",
        "pos": [-640.0, 370.0, 175.0],
        "rx": 172.0,
        "rz": 124.0,
        "depth": 115.0,
        "seed": 101,
        "plaza": {"lx": -34.0, "lz": -22.0, "rx": 60.0, "rz": 42.0, "y": 3.2},
        "lake": {"lx": 8.0, "lz": 36.0, "rx": 56.0, "rz": 42.0, "waterY": -1.4, "depth": 5.8},
        "spill": {"lx": 0.0, "lz": 110.0, "dir": [0.0, 1.0], "width": 22.0, "v0": 4.2, "major": True},
        "pavilions": [
            {"lx": -54.0, "lz": 50.0, "yaw": 0.55, "scale": 1.65},
            {"lx": 74.0, "lz": 12.0, "yaw": -1.2, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_qingyun_plaza", "name": "青云仙宫台基", "lx": -28.0, "lz": -14.0, "radius": 8.0, "yaw": 0.0, "approach": 0.0},
            {"id": "sky_qingyun_falls", "name": "青云观瀑台", "lx": -54.0, "lz": 64.0, "radius": 5.0, "yaw": 0.35, "approach": 0.2},
        ],
        "tree_count": 32,
        "vine_count": 28,
        "grass_count": 440,
    },
    {
        "id": "feixia",
        "name": "飞霞仙山",
        "kind": "tray",
        "pos": [2120.0, 295.0, 535.0],
        "rx": 128.0,
        "rz": 106.0,
        "depth": 92.0,
        "seed": 203,
        "plaza": {"lx": 20.0, "lz": -22.0, "rx": 44.0, "rz": 34.0, "y": 2.8},
        "lake": {"lx": -8.0, "lz": 34.0, "rx": 38.0, "rz": 30.0, "waterY": -1.2, "depth": 5.0},
        "spill": {"lx": 0.0, "lz": 96.0, "dir": [0.0, 1.0], "width": 16.0, "v0": 4.0, "major": True},
        "pavilions": [
            {"lx": -46.0, "lz": 26.0, "yaw": 0.9, "scale": 1.55},
        ],
        "pads": [
            {"id": "sky_feixia_plaza", "name": "飞霞仙宫台基", "lx": 18.0, "lz": -16.0, "radius": 7.0, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 24,
        "vine_count": 22,
        "grass_count": 320,
    },
    {
        "id": "wenjian",
        "name": "问剑孤峰",
        "kind": "spire",
        "pos": [480.0, 565.0, -920.0],
        "rx": 52.0,
        "rz": 46.0,
        "depth": 110.0,
        "seed": 307,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 19.0, "rz": 19.0, "y": 1.6},
        "lake": {"lx": 10.0, "lz": 14.0, "rx": 14.0, "rz": 11.0, "waterY": 0.2, "depth": 2.4},
        "spill": {"lx": -14.0, "lz": 36.0, "dir": [-0.35, 0.94], "width": 5.5, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -2.0, "lz": -6.0, "yaw": 0.2, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_wenjian", "name": "问剑孤亭", "lx": 0.0, "lz": 8.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 12,
        "vine_count": 18,
        "grass_count": 140,
    },
    {
        "id": "penglai",
        "name": "蓬莱浮峰",
        "kind": "spire",
        "pos": [1300.0, 245.0, 310.0],
        "rx": 62.0,
        "rz": 52.0,
        "depth": 96.0,
        "seed": 411,
        "plaza": {"lx": 0.0, "lz": -8.0, "rx": 22.0, "rz": 18.0, "y": 1.8},
        "lake": {"lx": 12.0, "lz": 16.0, "rx": 16.0, "rz": 13.0, "waterY": 0.0, "depth": 2.6},
        "spill": {"lx": 14.0, "lz": 42.0, "dir": [0.28, 0.96], "width": 6.5, "v0": 3.6, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -10.0, "yaw": -0.35, "scale": 1.5},
        ],
        "pads": [
            {"id": "sky_penglai", "name": "蓬莱云亭", "lx": 2.0, "lz": -1.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 15,
        "vine_count": 20,
        "grass_count": 160,
    },
    {
        "id": "wanghai",
        "name": "望海灵峰",
        "kind": "spire",
        "pos": [-1340.0, 225.0, 860.0],
        "rx": 54.0,
        "rz": 46.0,
        "depth": 88.0,
        "seed": 521,
        "plaza": {"lx": 0.0, "lz": -6.0, "rx": 18.0, "rz": 16.0, "y": 1.4},
        "lake": {"lx": -8.0, "lz": 14.0, "rx": 13.0, "rz": 11.0, "waterY": 0.0, "depth": 2.3},
        "spill": {"lx": -10.0, "lz": 36.0, "dir": [-0.22, 0.97], "width": 5.2, "v0": 3.3, "major": False},
        "pavilions": [
            {"lx": 4.0, "lz": -8.0, "yaw": 0.45, "scale": 1.4},
        ],
        "pads": [
            {"id": "sky_wanghai", "name": "望海亭", "lx": -4.0, "lz": 0.0, "radius": 4.5, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 12,
        "vine_count": 16,
        "grass_count": 130,
    },
    {
        "id": "cuifeng_a",
        "name": "青云伴峰·东",
        "kind": "spire",
        "pos": [-380.0, 322.0, 290.0],
        "rx": 38.0,
        "rz": 32.0,
        "depth": 78.0,
        "seed": 613,
        "plaza": None,
        "lake": None,
        "spill": {"lx": 0.0, "lz": 24.0, "dir": [0.15, 0.98], "width": 4.2, "v0": 2.8, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 8,
        "vine_count": 14,
        "grass_count": 90,
    },
    {
        "id": "cuifeng_b",
        "name": "青云伴峰·西",
        "kind": "spire",
        "pos": [-910.0, 412.0, 60.0],
        "rx": 42.0,
        "rz": 36.0,
        "depth": 88.0,
        "seed": 719,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 13.0, "rz": 13.0, "y": 1.0},
        "lake": None,
        "spill": None,
        "pavilions": [
            {"lx": 0.0, "lz": 0.0, "yaw": 0.75, "scale": 1.3},
        ],
        "pads": [],
        "tree_count": 9,
        "vine_count": 16,
        "grass_count": 100,
    },
]


def outline_r(ang, spec):
    """Organic scalloped perimeter wobble."""
    sd = spec["seed"]
    n1 = fbm(math.cos(ang) * 1.6 + 5.0, math.sin(ang) * 1.6 + 5.0, 3, sd)
    n2 = math.sin(ang * 3.0 + sd * 0.7) * 0.08 + math.cos(ang * 5.0 - sd * 0.3) * 0.05
    return 0.84 + 0.28 * n1 + n2


def eval_top(lx, lz, spec):
    sd = spec["seed"]
    rx, rz = spec["rx"], spec["rz"]
    r_ell = math.hypot(lx / rx, lz / rz)
    h = 3.2 * (fbm(lx / 46.0, lz / 46.0, 3, sd + 11) - 0.5)
    h += 1.6 * (fbm(lx / 18.0, lz / 18.0, 2, sd + 17) - 0.5)
    if spec["kind"] == "tray":
        h += 6.5 * smoothstep(0.15, 0.85, 1.0 - r_ell) * 0.42 + 2.5 * smoothstep(0.68, 0.94, r_ell) * (1.0 - smoothstep(0.94, 1.05, r_ell))
    else:
        h += 6.0 * smoothstep(0.0, 0.88, 1.0 - r_ell)

    plaza_w = 0.0
    wet_w = 0.0

    pl = spec.get("plaza")
    if pl:
        pd = math.hypot((lx - pl["lx"]) / pl["rx"], (lz - pl["lz"]) / pl["rz"])
        w = 1.0 - smoothstep(0.76, 1.08, pd)
        h = h * (1.0 - w) + pl["y"] * w
        plaza_w = 1.0 - smoothstep(0.68, 0.92, pd)

    lk = spec.get("lake")
    if lk:
        ld = math.hypot((lx - lk["lx"]) / lk["rx"], (lz - lk["lz"]) / lk["rz"])
        lw = 1.0 - smoothstep(0.62, 1.05, ld)
        bed = lk["waterY"] - lk["depth"] * (1.0 - min(ld, 1.0) ** 2)
        h = h * (1.0 - lw) + bed * lw
        wet_w = max(wet_w, 1.0 - smoothstep(0.88, 1.15, ld))
        plaza_w *= smoothstep(0.95, 1.18, ld)

    sp = spec.get("spill")
    if sp:
        sx, sz = sp["lx"], sp["lz"]
        dx, dz = sp["dir"]
        nx, nz = -dz, dx
        rel_x, rel_z = lx - sx, lz - sz
        along = rel_x * dx + rel_z * dz
        across = abs(rel_x * nx + rel_z * nz)
        notch_len = 84.0 if sp["major"] else 44.0
        half_w = sp["width"] * 0.65
        if along > -notch_len and along < 16.0:
            cw = (1.0 - smoothstep(half_w * 0.55, half_w * 1.45, across)) * smoothstep(-notch_len, -notch_len * 0.35, along)
            if cw > 0.0:
                notch_y = (lk["waterY"] - 1.1) if lk else -0.8
                h = h * (1.0 - cw) + notch_y * cw
                wet_w = max(wet_w, cw)
                plaza_w *= (1.0 - cw)

    edge_roll = smoothstep(0.86, 1.02, r_ell)
    h -= edge_roll * (3.6 if spec["kind"] == "tray" else 2.6)
    grass_w = (1.0 - plaza_w) * (1.0 - wet_w) * (1.0 - smoothstep(0.88, 1.0, r_ell))
    return h, plaza_w, wet_w, grass_w


def eval_bottom_y(u, ang, spec):
    """Sculptural inverted mountain profile: smooth rounded karst taper with strata ledges & zero sawtooth spikes.
    u = 1.0 at cliff rim, 0.0 at keel bottom.
    """
    sd = spec["seed"]
    depth = spec["depth"]
    # Smooth convex-to-concave mountain keel (broad shoulder tapering gracefully to a craggy tip)
    t = 1.0 - u  # 0 rim -> 1 tip
    if spec["kind"] == "tray":
        profile = (t ** 0.78) * 0.85 + 0.15 * smoothstep(0.0, 1.0, t)
    else:
        profile = (t ** 0.68) * 0.90 + 0.10 * smoothstep(0.0, 1.0, t)
    strata = math.sin(t * math.pi * 6.0 + sd * 0.3) * 0.032 * (1.0 - t)
    n_var = (fbm(math.cos(ang) * 2.1 + t * 1.8, math.sin(ang) * 2.1 - t * 1.3, 3, sd + 41) - 0.5) * 0.18 * (1.0 - t * 0.7)
    return -depth * clamp(profile + strata + n_var, 0.02, 1.10)


def make_vertex_color_layer(bm):
    return bm.loops.layers.color.new("Col")


def build_island_mesh(spec):
    """Build a natural sculpted floating mountain: top plateau smoothly turning into terraced karst underside."""
    bm = bmesh.new()
    col_layer = make_vertex_color_layer(bm)
    sd = spec["seed"]
    rx, rz = spec["rx"], spec["rz"]

    n_ang = 56 if spec["kind"] == "tray" else 36
    n_top_rings = 14 if spec["kind"] == "tray" else 9
    n_under_rings = 14 if spec["kind"] == "tray" else 11

    edge_radii = [outline_r((i / n_ang) * math.tau, spec) for i in range(n_ang)]

    # Top deck
    top_cy, pl_c, wt_c, gr_c = eval_top(0.0, 0.0, spec)
    v_top_c = bm.verts.new(to_bl(0.0, top_cy, 0.0))
    top_c_col = (0.98, pl_c, wt_c, gr_c)

    top_rings = []
    top_cols = []
    for ri in range(1, n_top_rings + 1):
        u = ri / n_top_rings
        ring_v, ring_c = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            rm = edge_radii[ai] * u
            lx = math.cos(ang) * rx * rm
            lz = math.sin(ang) * rz * rm
            ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
            ao = 0.96 - 0.08 * smoothstep(0.82, 1.0, u)
            ring_v.append(bm.verts.new(to_bl(lx, ly, lz)))
            ring_c.append((ao, pl_w, wt_w, gr_w))
        top_rings.append(ring_v)
        top_cols.append(ring_c)

    # Sculpted curved karst underside (continuous smooth taper from rim radius 1.0 down to keel 0.0!)
    under_rings = []
    under_cols = []
    for bi in range(1, n_under_rings):
        t = bi / n_under_rings          # 0 at rim -> 1 at bottom tip
        u = 1.0 - t
        # Smooth organic taper: bold shoulder near top, tapering gracefully into an inverted crag
        rad_scale = (1.0 - t ** 1.48) if spec["kind"] == "tray" else (1.0 - t ** 1.25)
        ring_v, ring_c = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            base_v = top_rings[-1][ai].co
            lx0, ly0, lz0 = base_v.x, base_v.z, -base_v.y
            # Rock ledge ridges & subtle karst fluting (smooth, never jagged)
            ledge = 1.0 + 0.055 * math.sin(t * math.pi * 5.0 + sd * 0.4) * (1.0 - t * 0.5)
            flute = 1.0 + 0.085 * (fbm(math.cos(ang) * 2.4 + t * 1.4, math.sin(ang) * 2.4, 3, sd + 59) - 0.5)
            # Slight off-center asymmetry so the keel feels sculpted by nature, not a lathe
            drift_x = math.sin(sd) * rx * 0.10 * t
            drift_z = math.cos(sd) * rz * 0.08 * t
            s_xz = rad_scale * ledge * flute
            lx = lx0 * s_xz + drift_x
            lz = lz0 * s_xz + drift_z
            ly = ly0 + eval_bottom_y(u, ang, spec)
            # Keep generous healthy AO so backlit cliffs show rich stratified detail instead of black
            ao = 0.88 - 0.28 * t
            wet_edge = top_cols[-1][ai][2] * max(0.0, 1.0 - t * 4.0)
            ring_v.append(bm.verts.new(to_bl(lx, ly, lz)))
            ring_c.append((ao, 0.0, wet_edge, 0.0))
        under_rings.append(ring_v)
        under_cols.append(ring_c)

    keel_x = math.sin(sd) * rx * 0.10
    keel_z = math.cos(sd) * rz * 0.08
    v_bot_c = bm.verts.new(to_bl(keel_x, -spec["depth"] * 1.04, keel_z))
    bot_c_col = (0.56, 0.0, 0.0, 0.0)

    def add_face(verts, cols):
        try:
            f = bm.faces.new(verts)
        except ValueError:
            return
        for loop, c in zip(f.loops, cols):
            loop[col_layer] = c

    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        add_face([v_top_c, top_rings[0][ni], top_rings[0][ai]], [top_c_col, top_cols[0][ni], top_cols[0][ai]])

    for ri in range(len(top_rings) - 1):
        r0, r1 = top_rings[ri], top_rings[ri + 1]
        c0, c1 = top_cols[ri], top_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            add_face([r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])

    all_rings = [top_rings[-1]] + under_rings
    all_cols = [top_cols[-1]] + under_cols
    for ri in range(len(all_rings) - 1):
        r0, r1 = all_rings[ri], all_rings[ri + 1]
        c0, c1 = all_cols[ri], all_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            add_face([r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])

    last_r, last_c = under_rings[-1], under_cols[-1]
    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        add_face([last_r[ai], last_r[ni], v_bot_c], [last_c[ai], last_c[ni], bot_c_col])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x * 0.02, co.y * 0.02)

    mesh = bpy.data.meshes.new(f"island_{spec['id']}")
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True

    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


# ----------------------------------------------------------------------------------------
# Hexagonal Chinese Viewing Pavilion (pavilion.glb)
# ----------------------------------------------------------------------------------------
def _add_cyl(bm, col_layer, p0, p1, r0, r1, segs, color):
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = v1 - v0
    if axis.length < 1e-4:
        return
    z = axis.normalized()
    up = Vector((0, 0, 1)) if abs(z.z) < 0.9 else Vector((1, 0, 0))
    x = z.cross(up).normalized()
    y = z.cross(x).normalized()
    ring0, ring1 = [], []
    for i in range(segs):
        a = (i / segs) * math.tau
        d = x * math.cos(a) + y * math.sin(a)
        ring0.append(bm.verts.new(v0 + d * r0))
        ring1.append(bm.verts.new(v1 + d * r1))
    faces = []
    for i in range(segs):
        ni = (i + 1) % segs
        faces.append(bm.faces.new([ring0[i], ring0[ni], ring1[ni], ring1[i]]))
    faces.append(bm.faces.new(list(reversed(ring0))))
    faces.append(bm.faces.new(ring1))
    for f in faces:
        for lp in f.loops:
            lp[col_layer] = color


def build_pavilion_mesh():
    bm = bmesh.new()
    col_layer = make_vertex_color_layer(bm)

    STONE_DARK = (0.42, 0.43, 0.45, 0.0)
    STONE_PALE = (0.68, 0.68, 0.64, 0.0)
    VERMILION = (0.58, 0.10, 0.07, 0.0)
    WOOD_DARK = (0.18, 0.10, 0.06, 0.0)
    TILE_JADE = (0.07, 0.18, 0.21, 0.0)
    GOLD = (0.80, 0.58, 0.20, 0.0)
    LANTERN = (1.0, 0.64, 0.22, 1.0)

    _add_cyl(bm, col_layer, (0, 0, -1.6), (0, 0, 0.50), 5.0, 4.9, 6, STONE_DARK)
    _add_cyl(bm, col_layer, (0, 0, 0.50), (0, 0, 0.90), 4.5, 4.45, 6, STONE_PALE)

    col_r = 3.55
    base_z, eave_z = 0.90, 4.45
    pts = []
    for i in range(6):
        a = (i / 6) * math.tau
        px, py = math.cos(a) * col_r, math.sin(a) * col_r
        pts.append((px, py))
        _add_cyl(bm, col_layer, (px, py, base_z), (px, py, base_z + 0.34), 0.30, 0.24, 8, STONE_PALE)
        _add_cyl(bm, col_layer, (px, py, base_z + 0.34), (px, py, eave_z), 0.20, 0.18, 10, VERMILION)

    for i in range(6):
        ni = (i + 1) % 6
        x0, y0 = pts[i]
        x1, y1 = pts[ni]
        _add_cyl(bm, col_layer, (x0, y0, eave_z - 0.15), (x1, y1, eave_z - 0.15), 0.15, 0.15, 6, WOOD_DARK)
        _add_cyl(bm, col_layer, (x0, y0, eave_z + 0.18), (x1, y1, eave_z + 0.18), 0.19, 0.19, 6, VERMILION)
        if i not in (0, 3):
            _add_cyl(bm, col_layer, (x0, y0, base_z + 0.55), (x1, y1, base_z + 0.55), 0.09, 0.09, 6, VERMILION)
            _add_cyl(bm, col_layer, (x0, y0, base_z + 1.05), (x1, y1, base_z + 1.05), 0.11, 0.11, 6, VERMILION)
            for k in (1, 2):
                t = k / 3.0
                bx, by = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
                _add_cyl(bm, col_layer, (bx, by, base_z + 0.1), (bx, by, base_z + 1.05), 0.07, 0.07, 6, WOOD_DARK)

    n_rings, roof_r, peak_z = 7, 5.75, 7.95
    rings_top, rings_bot = [], []
    for ri in range(n_rings):
        t = ri / (n_rings - 1)
        r = 0.25 + (roof_r - 0.25) * t
        z_curve = peak_z - (peak_z - (eave_z + 0.05)) * (t ** 0.72)
        rt, rb = [], []
        for i in range(6):
            a = (i / 6) * math.tau
            flare = 0.45 * (t ** 2.6)
            rc = r * (1.0 + 0.06 * (t ** 2))
            x, y = math.cos(a) * rc, math.sin(a) * rc
            rt.append(bm.verts.new((x, y, z_curve + flare)))
            rb.append(bm.verts.new((x, y, z_curve + flare - 0.18)))
        rings_top.append(rt)
        rings_bot.append(rb)

    for ri in range(n_rings - 1):
        for i in range(6):
            ni = (i + 1) % 6
            f1 = bm.faces.new([rings_top[ri][i], rings_top[ri + 1][i], rings_top[ri + 1][ni], rings_top[ri][ni]])
            for lp in f1.loops:
                lp[col_layer] = TILE_JADE
            f2 = bm.faces.new([rings_bot[ri][i], rings_bot[ri][ni], rings_bot[ri + 1][ni], rings_bot[ri + 1][i]])
            for lp in f2.loops:
                lp[col_layer] = WOOD_DARK

    for i in range(6):
        ni = (i + 1) % 6
        f = bm.faces.new([rings_top[-1][i], rings_bot[-1][i], rings_bot[-1][ni], rings_top[-1][ni]])
        for lp in f.loops:
            lp[col_layer] = GOLD if i % 2 == 0 else VERMILION

    for i in range(6):
        for ri in range(n_rings - 1):
            p0, p1 = rings_top[ri][i].co, rings_top[ri + 1][i].co
            _add_cyl(bm, col_layer, (p0.x, p0.y, p0.z + 0.08), (p1.x, p1.y, p1.z + 0.10), 0.11, 0.13, 6, GOLD)

    _add_cyl(bm, col_layer, (0, 0, peak_z - 0.1), (0, 0, peak_z + 0.55), 0.44, 0.20, 10, GOLD)
    _add_cyl(bm, col_layer, (0, 0, peak_z + 0.55), (0, 0, peak_z + 1.32), 0.25, 0.04, 10, GOLD)
    _add_cyl(bm, col_layer, (0, 0, eave_z + 0.3), (0, 0, eave_z - 0.55), 0.03, 0.03, 6, GOLD)
    _add_cyl(bm, col_layer, (0, 0, eave_z - 0.55), (0, 0, eave_z - 1.15), 0.30, 0.25, 10, LANTERN)
    _add_cyl(bm, col_layer, (0, 0, eave_z - 1.15), (0, 0, eave_z - 1.48), 0.17, 0.03, 8, GOLD)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("pavilion")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("pavilion", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def export_single_glb(obj, path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_apply=True,
    )
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"EXPORTED {os.path.basename(path)}: {tris} tris, {len(obj.data.vertices)} verts")


def sample_island_metadata(spec):
    cx, cy, cz = spec["pos"]
    rx, rz = spec["rx"], spec["rz"]
    rng = random.Random(spec["seed"] + 999)

    GN = 24
    span_x = rx * 1.14
    span_z = rz * 1.14
    top_grid, bot_grid = [], []
    for gz in range(GN):
        lz = ((gz / (GN - 1)) * 2.0 - 1.0) * span_z
        for gx in range(GN):
            lx = ((gx / (GN - 1)) * 2.0 - 1.0) * span_x
            ang = math.atan2(lz / rz, lx / rx)
            rm = outline_r(ang, spec)
            rn = math.hypot(lx / rx, lz / rz) / max(rm, 0.2)
            if rn > 1.02:
                top_grid.append(-9999.0)
                bot_grid.append(9999.0)
            else:
                ly, _, _, _ = eval_top(lx, lz, spec)
                u = clamp(1.0 - rn, 0.0, 1.0)
                by = eval_bottom_y(u, ang, spec)
                top_grid.append(round(cy + ly, 2))
                bot_grid.append(round(cy + by, 2))

    trees = []
    for _ in range(spec["tree_count"] * 25):
        if len(trees) >= spec["tree_count"]:
            break
        ang = rng.uniform(0.0, math.tau)
        u = math.sqrt(rng.uniform(0.04, 0.88))
        rm = outline_r(ang, spec) * u
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
        if pl_w > 0.15 or wt_w > 0.15 or gr_w < 0.35:
            continue
        if any(math.hypot(lx - p["lx"], lz - p["lz"]) < 11.0 for p in spec["pavilions"]):
            continue
        if any(math.hypot(lx - p["lx"], lz - p["lz"]) < p["radius"] + 6.0 for p in spec["pads"]):
            continue
        if any(math.hypot((cx + lx) - t[0], (cz + lz) - t[2]) < 7.5 for t in trees):
            continue
        trees.append([round(cx + lx, 2), round(cy + ly - 0.3, 2), round(cz + lz, 2), round(rng.uniform(0, math.tau), 3), round(rng.uniform(0.9, 1.6), 2)])

    grass_spots = []
    for _ in range(spec["grass_count"] * 8):
        if len(grass_spots) >= spec["grass_count"]:
            break
        ang = rng.uniform(0.0, math.tau)
        u = math.sqrt(rng.uniform(0.02, 0.90))
        rm = outline_r(ang, spec) * u
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
        if pl_w > 0.25 or wt_w > 0.25 or gr_w < 0.28:
            continue
        grass_spots.append([round(cx + lx, 2), round(cy + ly, 2), round(cz + lz, 2)])

    vines = []
    for i in range(spec["vine_count"]):
        ang = (i / spec["vine_count"]) * math.tau + rng.uniform(-0.08, 0.08)
        rm = outline_r(ang, spec) * rng.uniform(0.88, 0.98)
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, _, wt_w, _ = eval_top(lx, lz, spec)
        if wt_w > 0.5:
            continue
        length = rng.uniform(22.0, 58.0) if spec["kind"] == "tray" else rng.uniform(18.0, 48.0)
        rad = rng.uniform(0.9, 2.0)
        vines.append([round(cx + lx, 2), round(cy + ly - 2.0, 2), round(cz + lz, 2), round(length, 1), round(rad, 2)])

    lake_out = None
    if spec.get("lake"):
        lk = spec["lake"]
        lake_out = {"x": round(cx + lk["lx"], 2), "y": round(cy + lk["waterY"], 2), "z": round(cz + lk["lz"], 2), "rx": lk["rx"], "rz": lk["rz"]}

    fall_out = None
    if spec.get("spill"):
        sp = spec["spill"]
        sx, sz = cx + sp["lx"], cz + sp["lz"]
        lip_y = cy + ((spec["lake"]["waterY"] - 0.35) if spec.get("lake") else -0.5)
        fall_out = {"top": [round(sx, 2), round(lip_y, 2), round(sz, 2)], "dir": sp["dir"], "width": sp["width"], "v0": sp["v0"], "major": sp["major"]}

    pavs_out = []
    for p in spec["pavilions"]:
        py, _, _, _ = eval_top(p["lx"], p["lz"], spec)
        pavs_out.append({"pos": [round(cx + p["lx"], 2), round(cy + py, 2), round(cz + p["lz"], 2)], "yaw": p["yaw"], "scale": p["scale"]})

    pads_out = []
    for p in spec["pads"]:
        py, _, _, _ = eval_top(p["lx"], p["lz"], spec)
        pads_out.append({"id": p["id"], "name": p["name"], "pos": [round(cx + p["lx"], 2), round(cy + py, 2), round(cz + p["lz"], 2)], "radius": p["radius"], "yaw": p["yaw"], "approach": p["approach"]})

    return {
        "id": spec["id"],
        "name": spec["name"],
        "kind": spec["kind"],
        "file": f"island_{spec['id']}.glb",
        "pos": spec["pos"],
        "rx": rx,
        "rz": rz,
        "depth": spec["depth"],
        "deckY": cy,
        "lake": lake_out,
        "waterfall": fall_out,
        "pavilions": pavs_out,
        "pads": pads_out,
        "trees": trees,
        "grassSpots": grass_spots,
        "vines": vines,
        "grid": {"n": GN, "spanX": span_x, "spanZ": span_z, "top": top_grid, "bot": bot_grid},
    }


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pav_obj = build_pavilion_mesh()
    export_single_glb(pav_obj, os.path.join(OUT, "pavilion.glb"))
    bpy.data.objects.remove(pav_obj, do_unlink=True)

    manifest = {"pavilion": "pavilion.glb", "islands": []}
    for spec in ISLAND_SPECS:
        obj = build_island_mesh(spec)
        export_single_glb(obj, os.path.join(OUT, f"island_{spec['id']}.glb"))
        bpy.data.objects.remove(obj, do_unlink=True)
        manifest["islands"].append(sample_island_metadata(spec))

    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False)
    print(f"WROTE manifest.json with {len(manifest['islands'])} sky islands.")


if __name__ == "__main__":
    main()
