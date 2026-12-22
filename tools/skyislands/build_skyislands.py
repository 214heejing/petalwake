#!/usr/bin/env python3
"""
Phase 2A (Zhangjiajie / Avatar Hallelujah-Mountain Edition) floating sky-island generator for Blender 5.3.

Replaces fat rounded inverted cones with dramatic elongated, vertically fluted Zhangjiajie quartz-sandstone
pillars & multi-spire peak clusters (like Avatar's Hallelujah Mountains / Qiankun Column):
  - grand_sect   : 青云主峰 — elongated irregular ridge plateau (preserved palace reserve + sky lake +
                   exact waterfall into 青云灵潭 -640,320) supported by 9 staggered tall slender vertical
                   Zhangjiajie stone columns (depths 130..240m) + 5 orbiting floating stone needle shards.
  - broad_tray   : 飞霞仙山, 听松浮屿 — elongated ridge plateaus (飞霞 exact waterfall into 2120,660)
                   with 5-6 staggered vertical stone columns underneath + 2 needle shards.
  - karst_pillar : 问剑孤峰, 东海石柱, 西海灵柱, 北海东峰, 青云侧峰 — narrow elongated stone blades
                   with sheer vertically fluted shafts, jagged lower block steps, sister needles & splinters.
  - stepped_crag : 北海岩台, 望海悬崖, 南海云门 — elongated knife-ridge walls of 3-4 stepped stone fins.
  - split_cluster: 蓬莱双峰, 雪山东屿, 南海西屿 — dramatic multi-column Zhangjiajie peak-forest clusters.

Exports 14 island_*.glb, pavilion.glb, and manifest.json into assets/skyislands/.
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


def rot2(x, z, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return x * c - z * s, x * s + z * c


# Author in Three.js Y-up (lx, ly, lz) -> Blender Z-up (lx, -lz, ly).
# export_yup=True maps it straight back to Three.js (lx, ly, lz).
def to_bl(lx, ly, lz):
    return (lx, -lz, ly)


ISLAND_SPECS = [
    # ------------------------------------------------------------------ 1. Grand Sect Peak
    {
        "id": "qingyun",
        "name": "青云主峰",
        "kind": "grand_sect",
        "pos": [-640.0, 385.0, 110.0],
        "rx": 245.0,
        "rz": 165.0,
        "depth": 64.0,
        "yaw": -0.14,
        "seed": 101,
        "plaza": {"lx": -48.0, "lz": -28.0, "rx": 92.0, "rz": 62.0, "y": 4.2},
        "lake": {"lx": 16.0, "lz": 54.0, "rx": 66.0, "rz": 46.0, "waterY": -1.4, "depth": 6.8},
        # Ground plunge pool is at (-640, 320), ground height ~24.4m -> drop ~359m, t~8.56s, v0=4.2 -> travel ~36m
        "spill": {"lx": 0.0, "lz": 174.0, "dir": [0.0, 1.0], "width": 26.0, "v0": 4.2, "major": True},
        "pavilions": [
            {"lx": -68.0, "lz": 82.0, "yaw": 0.55, "scale": 1.8},
            {"lx": 116.0, "lz": 12.0, "yaw": -1.25, "scale": 1.55},
        ],
        "pads": [
            {"id": "sky_qingyun_plaza", "name": "青云仙宫台基", "lx": -42.0, "lz": -18.0, "radius": 10.0, "yaw": 0.0, "approach": 0.0},
            {"id": "sky_qingyun_falls", "name": "青云观瀑台", "lx": -68.0, "lz": 98.0, "radius": 5.5, "yaw": 0.35, "approach": 0.2},
        ],
        "tree_count": 78,
        "vine_count": 56,
        "grass_count": 1950,
    },
    # ------------------------------------------------------------------ 2. Broad Tray Mountains
    {
        "id": "feixia",
        "name": "飞霞仙山",
        "kind": "broad_tray",
        "pos": [2120.0, 310.0, 510.0],
        "rx": 168.0,
        "rz": 112.0,
        "depth": 52.0,
        "yaw": 0.22,
        "seed": 203,
        "plaza": {"lx": 24.0, "lz": -22.0, "rx": 54.0, "rz": 38.0, "y": 3.2},
        "lake": {"lx": -10.0, "lz": 38.0, "rx": 46.0, "rz": 32.0, "waterY": -1.2, "depth": 5.4},
        # Ground plunge pool is at (2120, 660), ground ~32.3m -> drop ~276m, t~7.51s, v0=4.0 -> travel ~30m
        "spill": {"lx": 0.0, "lz": 120.0, "dir": [0.0, 1.0], "width": 18.0, "v0": 4.0, "major": True},
        "pavilions": [
            {"lx": -58.0, "lz": 32.0, "yaw": 0.9, "scale": 1.6},
        ],
        "pads": [
            {"id": "sky_feixia_plaza", "name": "飞霞仙宫台基", "lx": 22.0, "lz": -18.0, "radius": 8.0, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 46,
        "vine_count": 38,
        "grass_count": 1100,
    },
    {
        "id": "tingsong_sky",
        "name": "听松浮屿",
        "kind": "broad_tray",
        "pos": [-2420.0, 275.0, 1360.0],
        "rx": 106.0,
        "rz": 64.0,
        "depth": 48.0,
        "yaw": -0.35,
        "seed": 241,
        "plaza": {"lx": -14.0, "lz": -8.0, "rx": 28.0, "rz": 20.0, "y": 2.0},
        "lake": {"lx": 16.0, "lz": 18.0, "rx": 24.0, "rz": 16.0, "waterY": -0.6, "depth": 3.4},
        "spill": {"lx": 12.0, "lz": 56.0, "dir": [0.16, 0.98], "width": 9.0, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -18.0, "lz": -10.0, "yaw": 0.65, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_tingsong", "name": "听松云台", "lx": -10.0, "lz": -2.0, "radius": 5.5, "yaw": 0.2, "approach": 0.0},
        ],
        "tree_count": 26,
        "vine_count": 28,
        "grass_count": 640,
    },
    # ------------------------------------------------------------------ 3. Karst Pillars (Zhangjiajie Stone Blades)
    {
        "id": "wenjian",
        "name": "问剑孤峰",
        "kind": "karst_pillar",
        "pos": [620.0, 585.0, -1120.0],
        "rx": 46.0,
        "rz": 26.0,
        "depth": 225.0,
        "yaw": 0.42,
        "seed": 307,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 18.0, "rz": 13.0, "y": 1.8},
        "lake": {"lx": 8.0, "lz": 6.0, "rx": 10.0, "rz": 7.0, "waterY": 0.2, "depth": 2.2},
        "spill": {"lx": -8.0, "lz": 22.0, "dir": [-0.28, 0.96], "width": 5.2, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -2.0, "lz": -3.0, "yaw": 0.2, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_wenjian", "name": "问剑孤亭", "lx": 4.0, "lz": 2.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 11,
        "vine_count": 26,
        "grass_count": 280,
    },
    {
        "id": "donghai_spire",
        "name": "东海石柱",
        "kind": "karst_pillar",
        "pos": [3280.0, 360.0, 1180.0],
        "rx": 34.0,
        "rz": 19.0,
        "depth": 210.0,
        "yaw": -0.68,
        "seed": 331,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 13.0, "rz": 10.0, "y": 1.5},
        "lake": None,
        "spill": {"lx": 4.0, "lz": 18.0, "dir": [0.18, 0.98], "width": 4.6, "v0": 3.2, "major": False},
        "pavilions": [
            {"lx": 0.0, "lz": -1.0, "yaw": -0.7, "scale": 1.35},
        ],
        "pads": [],
        "tree_count": 9,
        "vine_count": 24,
        "grass_count": 240,
    },
    {
        "id": "xihai_spire",
        "name": "西海灵柱",
        "kind": "karst_pillar",
        "pos": [-3080.0, 310.0, 420.0],
        "rx": 38.0,
        "rz": 21.0,
        "depth": 198.0,
        "yaw": 0.88,
        "seed": 359,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 14.0, "rz": 11.0, "y": 1.5},
        "lake": None,
        "spill": {"lx": -4.0, "lz": 19.0, "dir": [-0.20, 0.98], "width": 4.8, "v0": 3.2, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 10,
        "vine_count": 24,
        "grass_count": 260,
    },
    {
        "id": "beihai_east",
        "name": "北海东峰",
        "kind": "karst_pillar",
        "pos": [1960.0, 285.0, -1720.0],
        "rx": 48.0,
        "rz": 30.0,
        "depth": 186.0,
        "yaw": -0.28,
        "seed": 389,
        "plaza": {"lx": -4.0, "lz": -2.0, "rx": 18.0, "rz": 13.0, "y": 1.6},
        "lake": {"lx": 12.0, "lz": 8.0, "rx": 13.0, "rz": 9.0, "waterY": -0.2, "depth": 2.6},
        "spill": {"lx": 10.0, "lz": 26.0, "dir": [0.24, 0.97], "width": 5.8, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -4.0, "yaw": 1.1, "scale": 1.4},
        ],
        "pads": [
            {"id": "sky_beihai_east", "name": "北海观澜亭", "lx": -2.0, "lz": 2.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 15,
        "vine_count": 28,
        "grass_count": 380,
    },
    {
        "id": "qingyun_sat",
        "name": "青云侧峰",
        "kind": "karst_pillar",
        "pos": [-1120.0, 445.0, -180.0],
        "rx": 28.0,
        "rz": 18.0,
        "depth": 165.0,
        "yaw": 0.55,
        "seed": 409,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 11.0, "rz": 9.0, "y": 1.2},
        "lake": None,
        "spill": None,
        "pavilions": [
            {"lx": 0.0, "lz": 0.0, "yaw": 0.85, "scale": 1.28},
        ],
        "pads": [],
        "tree_count": 9,
        "vine_count": 20,
        "grass_count": 220,
    },
    # ------------------------------------------------------------------ 4. Stepped Crags (Elongated Knife-Ridge Walls)
    {
        "id": "beihai_crag",
        "name": "北海岩台",
        "kind": "stepped_crag",
        "pos": [-1180.0, 340.0, -1780.0],
        "rx": 112.0,
        "rz": 42.0,
        "depth": 138.0,
        "yaw": 0.30,
        "seed": 467,
        "plaza": {"lx": -14.0, "lz": -4.0, "rx": 26.0, "rz": 16.0, "y": 2.2},
        "lake": {"lx": 20.0, "lz": 6.0, "rx": 20.0, "rz": 12.0, "waterY": -0.5, "depth": 3.0},
        "spill": {"lx": 24.0, "lz": 36.0, "dir": [0.35, 0.94], "width": 7.5, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -18.0, "lz": -4.0, "yaw": 0.4, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_beihai_crag", "name": "北海云台", "lx": -10.0, "lz": 2.0, "radius": 5.5, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 22,
        "vine_count": 30,
        "grass_count": 580,
    },
    {
        "id": "wanghai",
        "name": "望海悬崖",
        "kind": "stepped_crag",
        "pos": [-1460.0, 235.0, 920.0],
        "rx": 86.0,
        "rz": 34.0,
        "depth": 145.0,
        "yaw": -0.44,
        "seed": 521,
        "plaza": {"lx": 0.0, "lz": -4.0, "rx": 20.0, "rz": 14.0, "y": 1.8},
        "lake": {"lx": -10.0, "lz": 8.0, "rx": 14.0, "rz": 9.0, "waterY": -0.1, "depth": 2.6},
        "spill": {"lx": -12.0, "lz": 30.0, "dir": [-0.22, 0.97], "width": 6.0, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": 4.0, "lz": -5.0, "yaw": 0.45, "scale": 1.42},
        ],
        "pads": [
            {"id": "sky_wanghai", "name": "望海亭", "lx": -4.0, "lz": 0.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 16,
        "vine_count": 26,
        "grass_count": 460,
    },
    {
        "id": "nanhai_gate",
        "name": "南海云门",
        "kind": "stepped_crag",
        "pos": [480.0, 195.0, 1980.0],
        "rx": 98.0,
        "rz": 36.0,
        "depth": 115.0,
        "yaw": 0.16,
        "seed": 563,
        "plaza": {"lx": -8.0, "lz": -2.0, "rx": 22.0, "rz": 14.0, "y": 1.8},
        "lake": None,
        "spill": {"lx": 6.0, "lz": 30.0, "dir": [0.12, 0.99], "width": 6.2, "v0": 3.2, "major": False},
        "pavilions": [
            {"lx": -10.0, "lz": -3.0, "yaw": -0.25, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_nanhai_gate", "name": "南海望岳台", "lx": -4.0, "lz": 2.0, "radius": 5.2, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 18,
        "vine_count": 26,
        "grass_count": 490,
    },
    # ------------------------------------------------------------------ 5. Split Clusters (Zhangjiajie Peak-Forest Groups)
    {
        "id": "penglai",
        "name": "蓬莱双峰",
        "kind": "split_cluster",
        "pos": [1320.0, 255.0, 220.0],
        "rx": 68.0,
        "rz": 36.0,
        "depth": 168.0,
        "yaw": 0.25,
        "seed": 611,
        "plaza": {"lx": -6.0, "lz": -4.0, "rx": 22.0, "rz": 14.0, "y": 1.8},
        "lake": {"lx": 14.0, "lz": 10.0, "rx": 15.0, "rz": 10.0, "waterY": 0.0, "depth": 2.8},
        "spill": {"lx": 16.0, "lz": 32.0, "dir": [0.28, 0.96], "width": 6.8, "v0": 3.6, "major": False},
        "pavilions": [
            {"lx": -8.0, "lz": -5.0, "yaw": -0.35, "scale": 1.5},
        ],
        "pads": [
            {"id": "sky_penglai", "name": "蓬莱云亭", "lx": 2.0, "lz": -1.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 20,
        "vine_count": 32,
        "grass_count": 520,
    },
    {
        "id": "xueshan_east",
        "name": "雪山东屿",
        "kind": "split_cluster",
        "pos": [1420.0, 465.0, -720.0],
        "rx": 62.0,
        "rz": 32.0,
        "depth": 170.0,
        "yaw": -0.52,
        "seed": 653,
        "plaza": {"lx": -4.0, "lz": -4.0, "rx": 19.0, "rz": 13.0, "y": 2.0},
        "lake": {"lx": 12.0, "lz": 8.0, "rx": 14.0, "rz": 9.0, "waterY": 0.0, "depth": 2.5},
        "spill": {"lx": 10.0, "lz": 28.0, "dir": [0.20, 0.98], "width": 5.8, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -4.0, "yaw": 0.55, "scale": 1.42},
        ],
        "pads": [],
        "tree_count": 18,
        "vine_count": 28,
        "grass_count": 460,
    },
    {
        "id": "nanhai_west",
        "name": "南海西屿",
        "kind": "split_cluster",
        "pos": [-820.0, 185.0, 2260.0],
        "rx": 52.0,
        "rz": 28.0,
        "depth": 136.0,
        "yaw": 0.62,
        "seed": 709,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 15.0, "rz": 11.0, "y": 1.4},
        "lake": None,
        "spill": {"lx": -4.0, "lz": 24.0, "dir": [-0.14, 0.99], "width": 4.8, "v0": 3.1, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 14,
        "vine_count": 22,
        "grass_count": 340,
    },
]


def _pillar_outline(ang, seed, angularity=1.0):
    """Elongated faceted Zhangjiajie quartzite cross-section with crisp vertical columnar ribs."""
    # Angular faceted base planes + sharp ridged vertical cleft grooves
    n_low = fbm(math.cos(ang) * 1.9 + 3.1, math.sin(ang) * 1.9 + 7.4, 3, seed)
    # Vertical fluting ribs running straight top-to-bottom (consistent along ang!)
    k1 = 3.0 + (seed % 3)
    k2 = 5.0 + ((seed >> 2) % 3)
    cleft1 = abs(math.sin(ang * k1 + seed * 0.37))
    cleft2 = abs(math.cos(ang * k2 - seed * 0.21))
    rib = (cleft1 ** 0.58) * 0.19 + (cleft2 ** 0.65) * 0.11
    facet = math.cos(ang * 2.0 + seed * 0.5) * 0.12 + math.sin(ang * 4.0 - seed * 0.7) * 0.08
    return 0.72 + (0.28 * n_low + rib + facet) * angularity


def outline_r(ang, spec):
    """Top plateau perimeter wobble: irregular elongated ridge shape, never a smooth oval."""
    sd = spec["seed"]
    kind = spec["kind"]
    n1 = fbm(math.cos(ang) * 1.85 + 5.0, math.sin(ang) * 1.85 + 5.0, 3, sd)
    if kind == "grand_sect":
        lobe = math.sin(ang * 3.0 + 0.4) * 0.16 + math.cos(ang * 2.0 - 0.6) * 0.12 + math.cos(ang * 5.0 + sd * 0.2) * 0.07
        return 0.80 + 0.32 * n1 + lobe
    elif kind == "broad_tray":
        lobe = math.sin(ang * 3.0 + sd * 0.7) * 0.12 + math.cos(ang * 2.0 - sd * 0.4) * 0.11 + math.cos(ang * 5.0) * 0.06
        return 0.80 + 0.30 * n1 + lobe
    else:
        return _pillar_outline(ang, sd, angularity=1.12)


def eval_top(lx, lz, spec):
    sd = spec["seed"]
    kind = spec["kind"]
    rx, rz = spec["rx"], spec["rz"]
    r_ell = math.hypot(lx / rx, lz / rz)
    h = (3.8 if kind == "grand_sect" else 3.0) * (fbm(lx / 46.0, lz / 46.0, 3, sd + 11) - 0.5)
    h += 1.8 * (fbm(lx / 16.0, lz / 16.0, 2, sd + 17) - 0.5)
    if kind in ("grand_sect", "broad_tray"):
        h += 7.2 * smoothstep(0.15, 0.85, 1.0 - r_ell) * 0.42 + 2.6 * smoothstep(0.68, 0.94, r_ell) * (1.0 - smoothstep(0.94, 1.05, r_ell))
    elif kind == "stepped_crag":
        raw = 9.0 * smoothstep(0.05, 0.92, 1.0 - r_ell)
        step = math.floor(raw / 3.0) * 3.0 + smoothstep(0.2, 0.8, (raw % 3.0) / 3.0) * 3.0
        h += step * 0.75
    else:
        h += 5.8 * smoothstep(0.0, 0.88, 1.0 - r_ell)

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
        notch_len = 132.0 if sp["major"] else 52.0
        half_w = sp["width"] * 0.65
        if along > -notch_len and along < 48.0:
            cw = (1.0 - smoothstep(half_w * 0.55, half_w * 1.45, across)) * smoothstep(-notch_len, -notch_len * 0.35, along)
            if cw > 0.0:
                notch_y = (lk["waterY"] - 1.1) if lk else -0.8
                h = h * (1.0 - cw) + notch_y * cw
                wet_w = max(wet_w, cw)
                plaza_w *= (1.0 - cw)

    edge_roll = smoothstep(0.86, 1.02, r_ell)
    h -= edge_roll * (3.6 if kind in ("grand_sect", "broad_tray") else 2.2)
    grass_w = (1.0 - plaza_w) * (1.0 - wet_w) * (1.0 - smoothstep(0.88, 1.0, r_ell))
    return h, plaza_w, wet_w, grass_w


def make_vertex_color_layer(bm):
    return bm.loops.layers.color.new("Col")


def _add_face(bm, col_layer, verts, cols):
    try:
        f = bm.faces.new(verts)
    except ValueError:
        return
    for loop, c in zip(f.loops, cols):
        loop[col_layer] = c


def _append_deck_slab(bm, col_layer, spec, n_ang=56, n_top_rings=14, n_under_rings=8):
    """Build the thinner, ragged elongated ridge deck slab for grand_sect / broad_tray islands."""
    sd = spec["seed"]
    rx, rz = spec["rx"], spec["rz"]
    depth = spec["depth"]
    edge_radii = [outline_r((i / n_ang) * math.tau, spec) for i in range(n_ang)]

    top_cy, pl_c, wt_c, gr_c = eval_top(0.0, 0.0, spec)
    v_top_c = bm.verts.new(to_bl(0.0, top_cy, 0.0))
    top_c_col = (0.98, pl_c, wt_c, gr_c)

    top_rings, top_cols = [], []
    for ri in range(1, n_top_rings + 1):
        u = ri / n_top_rings
        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            rm = edge_radii[ai] * u
            lx = math.cos(ang) * rx * rm
            lz = math.sin(ang) * rz * rm
            ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
            ao = 0.96 - 0.08 * smoothstep(0.82, 1.0, u)
            rv.append(bm.verts.new(to_bl(lx, ly, lz)))
            rc.append((ao, pl_w, wt_w, gr_w))
        top_rings.append(rv)
        top_cols.append(rc)

    # Sheer rocky rim dropping sharply, then ragged angular bevel underneath (thin slab so hanging pillars shine!)
    under_rings, under_cols = [], []
    for bi in range(1, n_under_rings):
        t = bi / n_under_rings
        # Sheer upper rim (t < 0.35), then crisp inward step underneath
        rad_scale = (1.0 - 0.08 * t) if t < 0.35 else max(0.18, 0.972 * (1.0 - ((t - 0.35) / 0.65) ** 1.35))
        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            base_v = top_rings[-1][ai].co
            lx0, ly0, lz0 = base_v.x, base_v.z, -base_v.y
            # Vertical columnar notch pattern right along the deck cliff rim
            cleft = 0.88 + 0.16 * (abs(math.sin(ang * 7.0 + sd * 0.4)) ** 0.6)
            crag = 1.0 + 0.10 * (fbm(math.cos(ang) * 3.0, math.sin(ang) * 3.0, 2, sd + 43) - 0.5)
            s_xz = max(0.08, rad_scale * cleft * crag)
            lx = lx0 * s_xz
            lz = lz0 * s_xz
            drop = depth * (t ** 0.82) * (0.88 + 0.24 * fbm(math.cos(ang) * 2.2, math.sin(ang) * 2.2, 2, sd + 71))
            ly = ly0 - drop
            ao = 0.86 - 0.24 * t
            wet_edge = top_cols[-1][ai][2] * max(0.0, 1.0 - t * 3.5)
            rv.append(bm.verts.new(to_bl(lx, ly, lz)))
            rc.append((ao, 0.0, wet_edge, 0.0))
        under_rings.append(rv)
        under_cols.append(rc)

    v_bot_c = bm.verts.new(to_bl(0.0, -depth * 1.05, 0.0))
    bot_c_col = (0.62, 0.0, 0.0, 0.0)

    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        _add_face(bm, col_layer, [v_top_c, top_rings[0][ni], top_rings[0][ai]], [top_c_col, top_cols[0][ni], top_cols[0][ai]])
    for ri in range(len(top_rings) - 1):
        r0, r1 = top_rings[ri], top_rings[ri + 1]
        c0, c1 = top_cols[ri], top_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            _add_face(bm, col_layer, [r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])
    all_rings = [top_rings[-1]] + under_rings
    all_cols = [top_cols[-1]] + under_cols
    for ri in range(len(all_rings) - 1):
        r0, r1 = all_rings[ri], all_rings[ri + 1]
        c0, c1 = all_cols[ri], all_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            _add_face(bm, col_layer, [r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])
    last_r, last_c = under_rings[-1], under_cols[-1]
    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        _add_face(bm, col_layer, [last_r[ai], last_r[ni], v_bot_c], [last_c[ai], last_c[ni], bot_c_col])


def _append_zhangjiajie_pillar(bm, col_layer, center, rx, rz, depth, yaw, seed,
                                 n_ang=22, n_top_rings=4, n_shaft_rings=14,
                                 is_shard=False, feature_spec=None):
    """
    Sculpt an authentic Zhangjiajie Qiankun-Column / Avatar Hallelujah floating stone blade:
      - Elongated faceted cross-section (rx != rz) rotated by `yaw`.
      - Sharp vertical columnar fluting ribs running straight from cap to keel.
      - Slightly overhanging lush flat/craggy cap, sheer near-vertical upper/mid shaft (t <= 0.52),
        then stepped fractured rock blocks tapering into an asymmetric slender needle keel.
      - Healthy vertex-color AO (0.60..0.96).
    """
    ox, oy, oz = center
    edge_radii = [
        outline_r((i / n_ang) * math.tau, feature_spec) if feature_spec else _pillar_outline((i / n_ang) * math.tau, seed, angularity=1.18)
        for i in range(n_ang)
    ]

    # Top cap
    if feature_spec:
        top_cy, pl_c, wt_c, gr_c = eval_top(0.0, 0.0, feature_spec)
    else:
        top_cy = 1.6 if is_shard else 3.2
        pl_c, wt_c, gr_c = 0.0, 0.0, (0.05 if is_shard else 0.92)
    v_top_c = bm.verts.new(to_bl(ox, oy + top_cy, oz))
    top_c_col = (0.96, pl_c, wt_c, gr_c)

    top_rings, top_cols = [], []
    for ri in range(1, n_top_rings + 1):
        u = ri / n_top_rings
        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            rm = edge_radii[ai] * u
            ux = math.cos(ang) * rx * rm
            uz = math.sin(ang) * rz * rm
            if feature_spec:
                ly, pl_w, wt_w, gr_w = eval_top(ux, uz, feature_spec)
                lx, lz = rot2(ux, uz, yaw)
            else:
                lx, lz = rot2(ux, uz, yaw)
                n_top = fbm(ux / 18.0 + 3.0, uz / 18.0 + 5.0, 2, seed + 17) - 0.5
                ly = (2.4 * (1.0 - u * u) + 2.2 * n_top) * (0.6 if is_shard else 1.0)
                if is_shard:
                    ly -= u * u * 2.5
                pl_w, wt_w = 0.0, 0.0
                gr_w = 0.0 if is_shard else (1.0 - smoothstep(0.75, 1.0, u))
            ao = 0.96 - 0.06 * smoothstep(0.78, 1.0, u)
            rv.append(bm.verts.new(to_bl(ox + lx, oy + ly, oz + lz)))
            rc.append((ao, pl_w, wt_w, gr_w))
        top_rings.append(rv)
        top_cols.append(rc)

    # Sheer fluted Zhangjiajie shaft with stepped lower block fractures
    # Choose deterministic block-step heights so each column has its own rock fractures
    rng_s = random.Random(seed + 77)
    step_t1 = rng_s.uniform(0.50, 0.62)
    step_t2 = rng_s.uniform(0.70, 0.80)
    lean_x = math.cos(yaw + rng_s.uniform(-0.8, 0.8)) * rx * rng_s.uniform(0.18, 0.36)
    lean_z = math.sin(yaw + rng_s.uniform(-0.8, 0.8)) * rz * rng_s.uniform(0.18, 0.36)

    shaft_rings, shaft_cols = [], []
    for bi in range(1, n_shaft_rings):
        t = bi / n_shaft_rings  # 0 rim -> 1 keel tip
        # Authentic Qiankun-Column silhouette: slight overhang flare near top, sheer vertical mid shaft,
        # then jagged fractured inward steps down to a slender needle keel
        if t < 0.08:
            base_s = 1.0 + 0.055 * math.sin((t / 0.08) * math.pi)
        elif t < 0.52:
            base_s = 1.0 - 0.16 * ((t - 0.08) / 0.44)
        else:
            u2 = (t - 0.52) / 0.48
            base_s = max(0.055, 0.84 * (1.0 - u2 ** 1.08))
            # Sharp fractured block setbacks in the lower half (Zhangjiajie sandstone cleavages)
            if t > step_t1:
                base_s *= 0.86
            if t > step_t2:
                base_s *= 0.82

        # Slight fractured lateral block shift (not a smooth lathe!)
        bx_shift = lean_x * (t ** 1.35) + (math.sin(t * 9.0 + seed) * 0.05 * rx if t > 0.35 else 0.0)
        bz_shift = lean_z * (t ** 1.35) + (math.cos(t * 7.5 + seed) * 0.05 * rz if t > 0.35 else 0.0)

        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            base_v = top_rings[-1][ai].co
            lx0, ly0, lz0 = base_v.x - ox, base_v.z - oy, -base_v.y - oz
            # Vertical columnar flute rib persists top-to-bottom for unmistakable Zhangjiajie ribs!
            rib = 0.89 + 0.22 * (abs(math.sin(ang * (4.0 + (seed % 3)) + seed * 0.31)) ** 0.52)
            # Subtle horizontal fracture shelf offset
            shelf = 1.0 + 0.032 * math.sin(t * math.pi * 10.0 + seed * 0.5) * (1.0 - t * 0.4)
            s_xz = max(0.04, base_s * rib * shelf)
            lx = lx0 * s_xz + bx_shift
            lz = lz0 * s_xz + bz_shift
            # Slight angular variation in bottom keel drop so tip ends in a craggy blade
            tip_var = 0.90 + 0.20 * fbm(math.cos(ang) * 2.0, math.sin(ang) * 2.0, 2, seed + 93)
            ly = ly0 - depth * (t ** 0.96) * tip_var
            # Healthy AO with subtle vertical fissure shading (never pitch-black)
            fissure_ao = 0.86 + 0.14 * (rib - 0.89) / 0.22
            ao = clamp((0.92 - 0.28 * t) * fissure_ao, 0.60, 0.96)
            wet_edge = top_cols[-1][ai][2] * max(0.0, 1.0 - t * 4.0)
            rv.append(bm.verts.new(to_bl(ox + lx, oy + ly, oz + lz)))
            rc.append((ao, 0.0, wet_edge, 0.0))
        shaft_rings.append(rv)
        shaft_cols.append(rc)

    v_bot_c = bm.verts.new(to_bl(ox + lean_x, oy - depth * 1.04, oz + lean_z))
    bot_c_col = (0.60, 0.0, 0.0, 0.0)

    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        _add_face(bm, col_layer, [v_top_c, top_rings[0][ni], top_rings[0][ai]], [top_c_col, top_cols[0][ni], top_cols[0][ai]])
    for ri in range(len(top_rings) - 1):
        r0, r1 = top_rings[ri], top_rings[ri + 1]
        c0, c1 = top_cols[ri], top_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            _add_face(bm, col_layer, [r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])
    all_rings = [top_rings[-1]] + shaft_rings
    all_cols = [top_cols[-1]] + shaft_cols
    for ri in range(len(all_rings) - 1):
        r0, r1 = all_rings[ri], all_rings[ri + 1]
        c0, c1 = all_cols[ri], all_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            _add_face(bm, col_layer, [r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])
    last_r, last_c = shaft_rings[-1], shaft_cols[-1]
    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        _add_face(bm, col_layer, [last_r[ai], last_r[ni], v_bot_c], [last_c[ai], last_c[ni], bot_c_col])


def build_island_mesh(spec):
    bm = bmesh.new()
    col_layer = make_vertex_color_layer(bm)
    kind = spec["kind"]
    sd = spec["seed"]
    yaw = spec.get("yaw", 0.0)
    rng = random.Random(sd + 555)

    if kind == "grand_sect":
        # Elongated ragged deck slab (depth=64m) supported by 9 staggered tall Zhangjiajie vertical stone columns!
        _append_deck_slab(bm, col_layer, spec, n_ang=64, n_top_rings=16, n_under_rings=8)
        roots = [
            ((-148.0, -18.0, -48.0), 46.0, 28.0, 218.0, 0.28),
            ((-78.0,  -20.0,  52.0), 42.0, 26.0, 240.0, -0.45),
            ((-18.0,  -22.0, -76.0), 48.0, 30.0, 196.0, 0.72),
            (( 68.0,  -20.0, -42.0), 50.0, 30.0, 224.0, -0.22),
            ((142.0,  -18.0, -16.0), 42.0, 26.0, 185.0, 0.50),
            ((112.0,  -20.0,  64.0), 38.0, 24.0, 168.0, -0.68),
            ((-168.0, -18.0,  34.0), 32.0, 22.0, 152.0, 0.95),
            (( 18.0,  -28.0,  18.0), 52.0, 32.0, 205.0, 0.12),
            ((-112.0, -24.0,  -6.0), 36.0, 24.0, 134.0, -0.85),
        ]
        for idx, (off, prx, prz, pd, pyaw) in enumerate(roots):
            _append_zhangjiajie_pillar(bm, col_layer, off, prx, prz, pd, pyaw, sd + 100 + idx * 29,
                                       n_ang=20, n_top_rings=2, n_shaft_rings=12, is_shard=True)
        # 5 orbiting elongated stone needle shards drifting around 青云主峰
        shards = [
            (( 258.0, -42.0,  86.0), 18.0, 11.0, 96.0,  0.35),
            ((-268.0, -56.0,  54.0), 21.0, 12.0, 118.0, -0.52),
            (( 198.0, -98.0, -142.0), 16.0, 10.0, 88.0,  0.80),
            ((-196.0, -108.0,-128.0), 17.0, 10.0, 92.0, -0.25),
            ((  34.0, -155.0, 156.0), 14.0,  9.0, 74.0,  0.60),
        ]
        for idx, (off, prx, prz, pd, pyaw) in enumerate(shards):
            _append_zhangjiajie_pillar(bm, col_layer, off, prx, prz, pd, pyaw, sd + 400 + idx * 37,
                                       n_ang=14, n_top_rings=2, n_shaft_rings=8, is_shard=True)

    elif kind == "broad_tray":
        # Thinner elongated ridge plateau supported by 5-6 staggered Zhangjiajie vertical stone columns
        _append_deck_slab(bm, col_layer, spec, n_ang=52, n_top_rings=13, n_under_rings=7)
        n_cols = 6 if spec["id"] == "feixia" else 5
        for idx in range(n_cols):
            ang = (idx / n_cols) * math.tau + rng.uniform(-0.22, 0.22)
            rad = rng.uniform(0.38, 0.68)
            ox = math.cos(ang) * spec["rx"] * rad
            oz = math.sin(ang) * spec["rz"] * rad
            prx = spec["rx"] * rng.uniform(0.18, 0.28)
            prz = spec["rz"] * rng.uniform(0.18, 0.26)
            pd = rng.uniform(115.0, 175.0) if spec["id"] == "feixia" else rng.uniform(108.0, 156.0)
            _append_zhangjiajie_pillar(bm, col_layer, (ox, -16.0, oz), prx, prz, pd,
                                       yaw + rng.uniform(-0.6, 0.6), sd + 120 + idx * 31,
                                       n_ang=18, n_top_rings=2, n_shaft_rings=11, is_shard=True)
        # 2 slender flanking floating needle shards
        for idx, side in enumerate((1.0, -1.0)):
            sx = side * spec["rx"] * rng.uniform(1.06, 1.24)
            sz = -side * spec["rz"] * rng.uniform(0.35, 0.62)
            sy = rng.uniform(-68.0, -28.0)
            _append_zhangjiajie_pillar(bm, col_layer, (sx, sy, sz), 15.0, 9.0, rng.uniform(68.0, 98.0),
                                       yaw + idx * 0.9, sd + 350 + idx * 41,
                                       n_ang=12, n_top_rings=2, n_shaft_rings=7, is_shard=True)

    elif kind == "karst_pillar":
        # Pure Avatar Hallelujah / Zhangjiajie floating stone blade + 2 sister needles + 2 splinters
        _append_zhangjiajie_pillar(bm, col_layer, (0.0, 0.0, 0.0), spec["rx"], spec["rz"], spec["depth"],
                                   0.0, sd, n_ang=26, n_top_rings=7, n_shaft_rings=16, feature_spec=spec)
        # 2 staggered offset sister needles clinging tightly to the main blade
        sisters = [
            (( spec["rx"] * 0.72, -16.0, -spec["rz"] * 0.58), spec["rx"] * 0.42, spec["rz"] * 0.42, spec["depth"] * 0.78, yaw + 0.35),
            ((-spec["rx"] * 0.62, -28.0,  spec["rz"] * 0.62), spec["rx"] * 0.36, spec["rz"] * 0.36, spec["depth"] * 0.66, yaw - 0.55),
        ]
        for idx, (off, prx, prz, pd, pyaw) in enumerate(sisters):
            _append_zhangjiajie_pillar(bm, col_layer, off, prx, prz, pd, pyaw, sd + 150 + idx * 33,
                                       n_ang=16, n_top_rings=2, n_shaft_rings=11, is_shard=True)
        # 2 hovering small stone splinters
        for idx, sgn in enumerate((1.0, -1.0)):
            off = (sgn * spec["rx"] * 1.48, -spec["depth"] * (0.28 + 0.18 * idx), -sgn * spec["rz"] * 0.78)
            _append_zhangjiajie_pillar(bm, col_layer, off, 11.0, 7.0, rng.uniform(52.0, 78.0),
                                       yaw + sgn * 0.7, sd + 290 + idx * 29,
                                       n_ang=12, n_top_rings=2, n_shaft_rings=7, is_shard=True)

    elif kind == "stepped_crag":
        # Elongated narrow knife-ridge / stepped stone wall built from 4 overlapping vertical stone fins
        _append_zhangjiajie_pillar(bm, col_layer, (0.0, 0.0, 0.0), spec["rx"], spec["rz"], spec["depth"],
                                   0.0, sd, n_ang=32, n_top_rings=8, n_shaft_rings=14, feature_spec=spec)
        fins = [
            ((-spec["rx"] * 0.68, -12.0, -spec["rz"] * 0.22), spec["rx"] * 0.34, spec["rz"] * 0.62, spec["depth"] * 1.12, yaw + 0.18),
            (( spec["rx"] * 0.64, -18.0,  spec["rz"] * 0.28), spec["rx"] * 0.32, spec["rz"] * 0.56, spec["depth"] * 0.96, yaw - 0.15),
            ((-spec["rx"] * 0.18, -26.0,  spec["rz"] * 0.44), spec["rx"] * 0.28, spec["rz"] * 0.48, spec["depth"] * 1.24, yaw + 0.42),
        ]
        for idx, (off, prx, prz, pd, pyaw) in enumerate(fins):
            _append_zhangjiajie_pillar(bm, col_layer, off, prx, prz, pd, pyaw, sd + 180 + idx * 37,
                                       n_ang=18, n_top_rings=2, n_shaft_rings=11, is_shard=True)
        for idx, sgn in enumerate((1.0, -1.0)):
            off = (sgn * spec["rx"] * 1.18, -spec["depth"] * 0.36, -sgn * spec["rz"] * 0.85)
            _append_zhangjiajie_pillar(bm, col_layer, off, 13.0, 8.0, rng.uniform(58.0, 84.0),
                                       yaw + sgn * 0.5, sd + 310 + idx * 31,
                                       n_ang=12, n_top_rings=2, n_shaft_rings=7, is_shard=True)

    elif kind == "split_cluster":
        # True Zhangjiajie peak-forest cluster: main blade + 3 dramatic staggered tall slender columns!
        _append_zhangjiajie_pillar(bm, col_layer, (0.0, 0.0, 0.0), spec["rx"], spec["rz"], spec["depth"],
                                   0.0, sd, n_ang=30, n_top_rings=8, n_shaft_rings=15, feature_spec=spec)
        cluster = [
            (( spec["rx"] * 1.05,  18.0, -spec["rz"] * 0.85), spec["rx"] * 0.48, spec["rz"] * 0.52, spec["depth"] * 1.08, yaw + 0.42),
            ((-spec["rx"] * 0.96, -14.0,  spec["rz"] * 0.92), spec["rx"] * 0.42, spec["rz"] * 0.46, spec["depth"] * 0.94, yaw - 0.38),
            (( spec["rx"] * 0.32, -34.0,  spec["rz"] * 1.48), spec["rx"] * 0.34, spec["rz"] * 0.38, spec["depth"] * 0.82, yaw + 0.85),
        ]
        for idx, (off, prx, prz, pd, pyaw) in enumerate(cluster):
            _append_zhangjiajie_pillar(bm, col_layer, off, prx, prz, pd, pyaw, sd + 210 + idx * 43,
                                       n_ang=18, n_top_rings=4, n_shaft_rings=13, is_shard=False)
        for idx, sgn in enumerate((1.0, -1.0)):
            off = (-sgn * spec["rx"] * 1.42, -spec["depth"] * 0.40, -sgn * spec["rz"] * 1.12)
            _append_zhangjiajie_pillar(bm, col_layer, off, 12.0, 7.5, rng.uniform(52.0, 78.0),
                                       yaw + sgn * 0.6, sd + 360 + idx * 29,
                                       n_ang=12, n_top_rings=2, n_shaft_rings=7, is_shard=True)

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
    col_depth = spec["depth"]
    if spec["kind"] == "grand_sect":
        col_depth = 210.0
    elif spec["kind"] == "broad_tray":
        col_depth = 155.0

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
                by = -col_depth * (0.28 + 0.72 * (u ** 0.75))
                top_grid.append(round(cy + ly, 2))
                bot_grid.append(round(cy + by, 2))

    trees = []
    min_gap = 12.0 if spec["kind"] in ("grand_sect", "broad_tray") else 8.5
    for _ in range(spec["tree_count"] * 30):
        if len(trees) >= spec["tree_count"]:
            break
        ang = rng.uniform(0.0, math.tau)
        u = math.sqrt(rng.uniform(0.04, 0.88))
        rm = outline_r(ang, spec) * u
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
        if pl_w > 0.14 or wt_w > 0.15 or gr_w < 0.28:
            continue
        if any(math.hypot(lx - p["lx"], lz - p["lz"]) < 13.0 for p in spec["pavilions"]):
            continue
        if any(math.hypot(lx - p["lx"], lz - p["lz"]) < p["radius"] + 7.5 for p in spec["pads"]):
            continue
        if any(math.hypot((cx + lx) - t[0], (cz + lz) - t[2]) < min_gap for t in trees):
            continue
        roll = rng.random()
        if spec["kind"] in ("grand_sect", "broad_tray") and len(trees) < (3 if spec["kind"] == "grand_sect" else 2):
            tk = 0
            sc = rng.uniform(1.05, 1.38)
        elif roll < 0.24:
            tk = 4
            sc = rng.uniform(1.0, 1.55)
        elif roll < 0.52:
            tk = 1
            sc = rng.uniform(1.05, 1.65)
        elif roll < 0.78:
            tk = 2
            sc = rng.uniform(1.05, 1.65)
        else:
            tk = 3
            sc = rng.uniform(0.95, 1.50)
        trees.append([round(cx + lx, 2), round(cy + ly - 0.35, 2), round(cz + lz, 2), round(rng.uniform(0, math.tau), 3), round(sc, 2), tk])

    grass_spots = []
    for _ in range(spec["grass_count"] * 6):
        if len(grass_spots) >= spec["grass_count"]:
            break
        ang = rng.uniform(0.0, math.tau)
        u = math.sqrt(rng.uniform(0.01, 0.92))
        rm = outline_r(ang, spec) * u
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
        if pl_w > 0.28 or wt_w > 0.22 or gr_w < 0.18:
            continue
        grass_spots.append([round(cx + lx, 2), round(cy + ly, 2), round(cz + lz, 2)])

    # Longer dramatic Avatar-style hanging vine curtains draping off sheer Zhangjiajie cliffs
    vines = []
    for i in range(spec["vine_count"]):
        ang = (i / spec["vine_count"]) * math.tau + rng.uniform(-0.08, 0.08)
        rm = outline_r(ang, spec) * rng.uniform(0.88, 0.98)
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, _, wt_w, _ = eval_top(lx, lz, spec)
        if wt_w > 0.5:
            continue
        length = rng.uniform(34.0, 88.0) if spec["kind"] in ("grand_sect", "karst_pillar", "split_cluster") else rng.uniform(28.0, 68.0)
        rad = rng.uniform(0.95, 2.3)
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
        "depth": col_depth,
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
    keep = {f"island_{s['id']}.glb" for s in ISLAND_SPECS} | {"pavilion.glb", "manifest.json"}
    for fn in os.listdir(OUT):
        if fn.startswith("island_") and fn.endswith(".glb") and fn not in keep:
            os.remove(os.path.join(OUT, fn))
            print(f"REMOVED stale {fn}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    pav_obj = build_pavilion_mesh()
    export_single_glb(pav_obj, os.path.join(OUT, "pavilion.glb"))
    bpy.data.objects.remove(pav_obj, do_unlink=True)

    manifest = {"pavilion": "pavilion.glb", "islands": []}
    total_trees = 0
    total_grass = 0
    for spec in ISLAND_SPECS:
        obj = build_island_mesh(spec)
        export_single_glb(obj, os.path.join(OUT, f"island_{spec['id']}.glb"))
        bpy.data.objects.remove(obj, do_unlink=True)
        meta = sample_island_metadata(spec)
        total_trees += len(meta["trees"])
        total_grass += len(meta["grassSpots"])
        manifest["islands"].append(meta)

    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False)
    print(f"WROTE manifest.json: {len(manifest['islands'])} Zhangjiajie sky islands, {total_trees} trees, {total_grass} grass spots.")


if __name__ == "__main__":
    main()
