#!/usr/bin/env python3
"""
Phase 2A (Upgraded) floating sky-island generator for Blender 5.3.
Sculpts 14 widely dispersed, diverse Chinese Xianxia floating islands across the 10 km x 10 km
3-island archipelago using 5 distinct rock archetypes:
  1. grand_sect   : colossal multi-lobe sect peak (青云主峰) with 3 asymmetric karst roots,
                    stepped shelves, orbiting rock shards, huge palace reserve plateau, large
                    emerald sky lake, and massive waterfall into 青云灵潭 (-640, 320).
  2. broad_tray   : wide flat tray mountains (飞霞仙山, 听松浮屿) with sky lakes & cascades.
  3. karst_pillar : tall slender Avatar/Zhangjiajie hanging pillars (问剑孤峰, 东海石柱,
                    西海灵柱, 北海东峰, 青云侧峰).
  4. stepped_crag : terraced cliff mesas with wedge keels (北海岩台, 望海悬崖, 南海云门).
  5. split_cluster: twin-body floating mountains with prominent secondary hanging pinnacles
                    (蓬莱双峰, 雪山东屿, 南海西屿).

Also exports:
  - pavilion.glb (hexagonal Chinese viewing pavilion with upturned flying eaves)
  - ~7,500 grassSpots for dense grass & flower seas on every floating island
  - ~260 tree placements [x, y, z, yaw, scale, kind] (kind 0..4 matching PaintedTrees)
  - manifest.json in assets/skyislands/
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
    # ------------------------------------------------------------------ 1. Grand Sect Peak
    {
        "id": "qingyun",
        "name": "青云主峰",
        "kind": "grand_sect",
        "pos": [-640.0, 385.0, 110.0],
        "rx": 255.0,
        "rz": 195.0,
        "depth": 148.0,
        "seed": 101,
        "plaza": {"lx": -52.0, "lz": -34.0, "rx": 95.0, "rz": 68.0, "y": 4.2},
        "lake": {"lx": 16.0, "lz": 66.0, "rx": 70.0, "rz": 52.0, "waterY": -1.4, "depth": 6.8},
        # Ground plunge pool is at (-640, 320), ground height ~24.4m -> drop ~359m, t~8.56s, v0=4.2 -> travel ~36m
        "spill": {"lx": 0.0, "lz": 175.0, "dir": [0.0, 1.0], "width": 26.0, "v0": 4.2, "major": True},
        "pavilions": [
            {"lx": -68.0, "lz": 92.0, "yaw": 0.55, "scale": 1.8},
            {"lx": 118.0, "lz": 18.0, "yaw": -1.25, "scale": 1.55},
        ],
        "pads": [
            {"id": "sky_qingyun_plaza", "name": "青云仙宫台基", "lx": -44.0, "lz": -22.0, "radius": 10.0, "yaw": 0.0, "approach": 0.0},
            {"id": "sky_qingyun_falls", "name": "青云观瀑台", "lx": -68.0, "lz": 108.0, "radius": 5.5, "yaw": 0.35, "approach": 0.2},
        ],
        "tree_count": 72,
        "vine_count": 48,
        "grass_count": 1800,
    },
    # ------------------------------------------------------------------ 2. Broad Tray Mountains
    {
        "id": "feixia",
        "name": "飞霞仙山",
        "kind": "broad_tray",
        "pos": [2120.0, 310.0, 510.0],
        "rx": 162.0,
        "rz": 130.0,
        "depth": 110.0,
        "seed": 203,
        "plaza": {"lx": 26.0, "lz": -28.0, "rx": 54.0, "rz": 40.0, "y": 3.2},
        "lake": {"lx": -10.0, "lz": 42.0, "rx": 46.0, "rz": 34.0, "waterY": -1.2, "depth": 5.4},
        # Ground plunge pool is at (2120, 660), ground ~32.3m -> drop ~276m, t~7.51s, v0=4.0 -> travel ~30m
        "spill": {"lx": 0.0, "lz": 120.0, "dir": [0.0, 1.0], "width": 18.0, "v0": 4.0, "major": True},
        "pavilions": [
            {"lx": -58.0, "lz": 36.0, "yaw": 0.9, "scale": 1.6},
        ],
        "pads": [
            {"id": "sky_feixia_plaza", "name": "飞霞仙宫台基", "lx": 24.0, "lz": -22.0, "radius": 8.0, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 42,
        "vine_count": 32,
        "grass_count": 1000,
    },
    {
        "id": "tingsong_sky",
        "name": "听松浮屿",
        "kind": "broad_tray",
        "pos": [-2420.0, 275.0, 1360.0],
        "rx": 96.0,
        "rz": 78.0,
        "depth": 74.0,
        "seed": 241,
        "plaza": {"lx": -14.0, "lz": -10.0, "rx": 28.0, "rz": 22.0, "y": 2.0},
        "lake": {"lx": 16.0, "lz": 22.0, "rx": 24.0, "rz": 18.0, "waterY": -0.6, "depth": 3.4},
        "spill": {"lx": 12.0, "lz": 68.0, "dir": [0.16, 0.98], "width": 9.0, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -18.0, "lz": -12.0, "yaw": 0.65, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_tingsong", "name": "听松云台", "lx": -10.0, "lz": -2.0, "radius": 5.5, "yaw": 0.2, "approach": 0.0},
        ],
        "tree_count": 24,
        "vine_count": 24,
        "grass_count": 620,
    },
    # ------------------------------------------------------------------ 3. Karst Pillars (Avatar Spires)
    {
        "id": "wenjian",
        "name": "问剑孤峰",
        "kind": "karst_pillar",
        "pos": [620.0, 585.0, -1120.0],
        "rx": 44.0,
        "rz": 38.0,
        "depth": 165.0,
        "seed": 307,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 18.0, "rz": 16.0, "y": 1.8},
        "lake": {"lx": 8.0, "lz": 12.0, "rx": 11.0, "rz": 9.0, "waterY": 0.2, "depth": 2.2},
        "spill": {"lx": -8.0, "lz": 32.0, "dir": [-0.28, 0.96], "width": 5.2, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -2.0, "lz": -5.0, "yaw": 0.2, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_wenjian", "name": "问剑孤亭", "lx": 2.0, "lz": 6.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 10,
        "vine_count": 22,
        "grass_count": 260,
    },
    {
        "id": "donghai_spire",
        "name": "东海石柱",
        "kind": "karst_pillar",
        "pos": [3280.0, 360.0, 1180.0],
        "rx": 38.0,
        "rz": 32.0,
        "depth": 152.0,
        "seed": 331,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 14.0, "rz": 13.0, "y": 1.5},
        "lake": None,
        "spill": {"lx": 4.0, "lz": 26.0, "dir": [0.18, 0.98], "width": 4.6, "v0": 3.2, "major": False},
        "pavilions": [
            {"lx": 0.0, "lz": -2.0, "yaw": -0.7, "scale": 1.35},
        ],
        "pads": [],
        "tree_count": 8,
        "vine_count": 20,
        "grass_count": 240,
    },
    {
        "id": "xihai_spire",
        "name": "西海灵柱",
        "kind": "karst_pillar",
        "pos": [-3080.0, 310.0, 420.0],
        "rx": 42.0,
        "rz": 34.0,
        "depth": 142.0,
        "seed": 359,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 15.0, "rz": 13.0, "y": 1.5},
        "lake": None,
        "spill": {"lx": -4.0, "lz": 28.0, "dir": [-0.20, 0.98], "width": 4.8, "v0": 3.2, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 9,
        "vine_count": 20,
        "grass_count": 250,
    },
    {
        "id": "beihai_east",
        "name": "北海东峰",
        "kind": "karst_pillar",
        "pos": [1960.0, 285.0, -1720.0],
        "rx": 58.0,
        "rz": 46.0,
        "depth": 126.0,
        "seed": 389,
        "plaza": {"lx": -4.0, "lz": -4.0, "rx": 19.0, "rz": 16.0, "y": 1.6},
        "lake": {"lx": 12.0, "lz": 14.0, "rx": 15.0, "rz": 12.0, "waterY": -0.2, "depth": 2.6},
        "spill": {"lx": 10.0, "lz": 38.0, "dir": [0.24, 0.97], "width": 5.8, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -6.0, "yaw": 1.1, "scale": 1.4},
        ],
        "pads": [
            {"id": "sky_beihai_east", "name": "北海观澜亭", "lx": -2.0, "lz": 2.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 14,
        "vine_count": 24,
        "grass_count": 380,
    },
    {
        "id": "qingyun_sat",
        "name": "青云侧峰",
        "kind": "karst_pillar",
        "pos": [-1120.0, 445.0, -180.0],
        "rx": 36.0,
        "rz": 30.0,
        "depth": 108.0,
        "seed": 409,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 12.0, "rz": 11.0, "y": 1.2},
        "lake": None,
        "spill": None,
        "pavilions": [
            {"lx": 0.0, "lz": 0.0, "yaw": 0.85, "scale": 1.28},
        ],
        "pads": [],
        "tree_count": 8,
        "vine_count": 16,
        "grass_count": 220,
    },
    # ------------------------------------------------------------------ 4. Stepped Crags (Terraced Mesas)
    {
        "id": "beihai_crag",
        "name": "北海岩台",
        "kind": "stepped_crag",
        "pos": [-1180.0, 340.0, -1780.0],
        "rx": 92.0,
        "rz": 62.0,
        "depth": 78.0,
        "seed": 467,
        "plaza": {"lx": -14.0, "lz": -6.0, "rx": 26.0, "rz": 20.0, "y": 2.2},
        "lake": {"lx": 20.0, "lz": 12.0, "rx": 22.0, "rz": 16.0, "waterY": -0.5, "depth": 3.0},
        "spill": {"lx": 24.0, "lz": 52.0, "dir": [0.35, 0.94], "width": 7.5, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -18.0, "lz": -6.0, "yaw": 0.4, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_beihai_crag", "name": "北海云台", "lx": -10.0, "lz": 2.0, "radius": 5.5, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 20,
        "vine_count": 24,
        "grass_count": 560,
    },
    {
        "id": "wanghai",
        "name": "望海悬崖",
        "kind": "stepped_crag",
        "pos": [-1460.0, 235.0, 920.0],
        "rx": 68.0,
        "rz": 54.0,
        "depth": 82.0,
        "seed": 521,
        "plaza": {"lx": 0.0, "lz": -8.0, "rx": 21.0, "rz": 17.0, "y": 1.8},
        "lake": {"lx": -10.0, "lz": 14.0, "rx": 15.0, "rz": 12.0, "waterY": -0.1, "depth": 2.6},
        "spill": {"lx": -12.0, "lz": 46.0, "dir": [-0.22, 0.97], "width": 6.0, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": 4.0, "lz": -10.0, "yaw": 0.45, "scale": 1.42},
        ],
        "pads": [
            {"id": "sky_wanghai", "name": "望海亭", "lx": -4.0, "lz": -1.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 15,
        "vine_count": 22,
        "grass_count": 460,
    },
    {
        "id": "nanhai_gate",
        "name": "南海云门",
        "kind": "stepped_crag",
        "pos": [480.0, 195.0, 1980.0],
        "rx": 78.0,
        "rz": 52.0,
        "depth": 62.0,
        "seed": 563,
        "plaza": {"lx": -8.0, "lz": -4.0, "rx": 22.0, "rz": 17.0, "y": 1.8},
        "lake": None,
        "spill": {"lx": 6.0, "lz": 42.0, "dir": [0.12, 0.99], "width": 6.2, "v0": 3.2, "major": False},
        "pavilions": [
            {"lx": -10.0, "lz": -6.0, "yaw": -0.25, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_nanhai_gate", "name": "南海望岳台", "lx": -4.0, "lz": 2.0, "radius": 5.2, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 16,
        "vine_count": 20,
        "grass_count": 480,
    },
    # ------------------------------------------------------------------ 5. Split Clusters (Twin/Satellite Peaks)
    {
        "id": "penglai",
        "name": "蓬莱双峰",
        "kind": "split_cluster",
        "pos": [1320.0, 255.0, 220.0],
        "rx": 74.0,
        "rz": 58.0,
        "depth": 98.0,
        "seed": 611,
        "plaza": {"lx": -6.0, "lz": -8.0, "rx": 23.0, "rz": 18.0, "y": 1.8},
        "lake": {"lx": 14.0, "lz": 18.0, "rx": 18.0, "rz": 14.0, "waterY": 0.0, "depth": 2.8},
        "spill": {"lx": 16.0, "lz": 48.0, "dir": [0.28, 0.96], "width": 6.8, "v0": 3.6, "major": False},
        "pavilions": [
            {"lx": -8.0, "lz": -10.0, "yaw": -0.35, "scale": 1.5},
        ],
        "pads": [
            {"id": "sky_penglai", "name": "蓬莱云亭", "lx": 2.0, "lz": -1.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 18,
        "vine_count": 26,
        "grass_count": 500,
    },
    {
        "id": "xueshan_east",
        "name": "雪山东屿",
        "kind": "split_cluster",
        "pos": [1420.0, 465.0, -720.0],
        "rx": 66.0,
        "rz": 50.0,
        "depth": 118.0,
        "seed": 653,
        "plaza": {"lx": -4.0, "lz": -6.0, "rx": 20.0, "rz": 16.0, "y": 2.0},
        "lake": {"lx": 12.0, "lz": 14.0, "rx": 15.0, "rz": 11.0, "waterY": 0.0, "depth": 2.5},
        "spill": {"lx": 10.0, "lz": 42.0, "dir": [0.20, 0.98], "width": 5.8, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -6.0, "yaw": 0.55, "scale": 1.42},
        ],
        "pads": [],
        "tree_count": 16,
        "vine_count": 22,
        "grass_count": 420,
    },
    {
        "id": "nanhai_west",
        "name": "南海西屿",
        "kind": "split_cluster",
        "pos": [-820.0, 185.0, 2260.0],
        "rx": 50.0,
        "rz": 40.0,
        "depth": 64.0,
        "seed": 709,
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 15.0, "rz": 13.0, "y": 1.4},
        "lake": None,
        "spill": {"lx": -4.0, "lz": 32.0, "dir": [-0.14, 0.99], "width": 4.8, "v0": 3.1, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 12,
        "vine_count": 18,
        "grass_count": 320,
    },
]


def outline_r(ang, spec):
    """Organic scalloped perimeter wobble tailored per archetype."""
    sd = spec["seed"]
    kind = spec["kind"]
    n1 = fbm(math.cos(ang) * 1.7 + 5.0, math.sin(ang) * 1.7 + 5.0, 3, sd)
    if kind == "grand_sect":
        # multi-lobe silhouette with wide palace wing and lake promontory
        lobe = math.sin(ang * 3.0 + 0.4) * 0.13 + math.cos(ang * 2.0 - 0.8) * 0.10 + math.cos(ang * 5.0 + sd * 0.2) * 0.06
        return 0.82 + 0.30 * n1 + lobe
    elif kind == "stepped_crag":
        # elongated rocky promontory / wedge
        lobe = math.cos(ang * 2.0 + sd * 0.3) * 0.14 + math.sin(ang * 4.0 - 0.5) * 0.07
        return 0.80 + 0.28 * n1 + lobe
    elif kind == "karst_pillar":
        # craggy faceted spire outline
        lobe = math.sin(ang * 4.0 + sd * 0.5) * 0.10 + math.cos(ang * 3.0 - sd * 0.4) * 0.08
        return 0.82 + 0.26 * n1 + lobe
    elif kind == "split_cluster":
        lobe = math.sin(ang * 3.0 + sd * 0.6) * 0.11 + math.cos(ang * 5.0 - 0.3) * 0.06
        return 0.83 + 0.27 * n1 + lobe
    else:  # broad_tray
        lobe = math.sin(ang * 3.0 + sd * 0.7) * 0.08 + math.cos(ang * 5.0 - sd * 0.3) * 0.05
        return 0.84 + 0.28 * n1 + lobe


def eval_top(lx, lz, spec):
    sd = spec["seed"]
    kind = spec["kind"]
    rx, rz = spec["rx"], spec["rz"]
    r_ell = math.hypot(lx / rx, lz / rz)
    h = (3.8 if kind == "grand_sect" else 3.0) * (fbm(lx / 48.0, lz / 48.0, 3, sd + 11) - 0.5)
    h += 1.6 * (fbm(lx / 18.0, lz / 18.0, 2, sd + 17) - 0.5)
    if kind in ("grand_sect", "broad_tray"):
        h += 7.2 * smoothstep(0.15, 0.85, 1.0 - r_ell) * 0.42 + 2.6 * smoothstep(0.68, 0.94, r_ell) * (1.0 - smoothstep(0.94, 1.05, r_ell))
    elif kind == "stepped_crag":
        # terraced plateau steps on top
        raw = 9.0 * smoothstep(0.05, 0.92, 1.0 - r_ell)
        step = math.floor(raw / 3.0) * 3.0 + smoothstep(0.2, 0.8, (raw % 3.0) / 3.0) * 3.0
        h += step * 0.75
    else:
        h += 6.2 * smoothstep(0.0, 0.88, 1.0 - r_ell)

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
    h -= edge_roll * (3.8 if kind in ("grand_sect", "broad_tray") else 2.6)
    grass_w = (1.0 - plaza_w) * (1.0 - wet_w) * (1.0 - smoothstep(0.88, 1.0, r_ell))
    return h, plaza_w, wet_w, grass_w


def eval_bottom_y(u, ang, spec):
    """Distinct sculpted inverted-mountain underside profile per archetype."""
    sd = spec["seed"]
    kind = spec["kind"]
    depth = spec["depth"]
    t = 1.0 - u  # 0 rim -> 1 tip
    if kind == "grand_sect":
        profile = (t ** 0.82) * 0.86 + 0.14 * smoothstep(0.0, 1.0, t)
        strata = math.sin(t * math.pi * 8.0 + sd * 0.3) * 0.036 * (1.0 - t * 0.7)
    elif kind == "broad_tray":
        profile = (t ** 0.78) * 0.85 + 0.15 * smoothstep(0.0, 1.0, t)
        strata = math.sin(t * math.pi * 6.0 + sd * 0.3) * 0.032 * (1.0 - t)
    elif kind == "karst_pillar":
        # slender dramatic downward needle with gentle shelf ripples
        profile = (t ** 0.92) * 0.94 + 0.06 * smoothstep(0.0, 1.0, t)
        strata = math.sin(t * math.pi * 10.0 + sd * 0.5) * 0.025 * (1.0 - t * 0.5)
    elif kind == "stepped_crag":
        # bold flat sedimentary shelves stepping down to an off-center keel
        base = t ** 0.74
        step_wave = math.sin(t * math.pi * 7.0) * 0.048 * (1.0 - t * 0.65)
        profile = base
        strata = step_wave
    else:  # split_cluster
        profile = (t ** 0.70) * 0.90 + 0.10 * smoothstep(0.0, 1.0, t)
        strata = math.sin(t * math.pi * 6.0 + sd * 0.4) * 0.03 * (1.0 - t)

    n_var = (fbm(math.cos(ang) * 2.2 + t * 1.9, math.sin(ang) * 2.2 - t * 1.3, 3, sd + 41) - 0.5) * 0.19 * (1.0 - t * 0.7)
    return -depth * clamp(profile + strata + n_var, 0.02, 1.12)


def make_vertex_color_layer(bm):
    return bm.loops.layers.color.new("Col")


def _append_sculpted_body(bm, col_layer, spec, offset=(0.0, 0.0, 0.0), scale_xyz=(1.0, 1.0, 1.0),
                          is_shard=False, local_seed_off=0, n_ang=32, n_top_rings=8, n_under_rings=10,
                          force_kind=None, skip_features=False):
    """Append one organic floating rock body into `bm` (used for main bodies, karst roots, twin peaks & shards)."""
    ox, oy, oz = offset
    sx, sy, sz = scale_xyz
    sd = spec["seed"] + local_seed_off
    kind = force_kind or spec["kind"]
    rx = spec["rx"] * sx
    rz = spec["rz"] * sz
    depth = spec["depth"] * sy

    sub_spec = {
        "seed": sd,
        "kind": kind,
        "rx": rx,
        "rz": rz,
        "depth": depth,
        "plaza": None if skip_features else spec.get("plaza"),
        "lake": None if skip_features else spec.get("lake"),
        "spill": None if skip_features else spec.get("spill"),
    }

    edge_radii = [outline_r((i / n_ang) * math.tau, sub_spec) for i in range(n_ang)]

    if skip_features:
        top_cy = 1.8 * sy
        pl_c, wt_c, gr_c = 0.0, 0.0, (0.2 if is_shard else 0.85)
    else:
        top_cy, pl_c, wt_c, gr_c = eval_top(0.0, 0.0, sub_spec)
    v_top_c = bm.verts.new(to_bl(ox, oy + top_cy, oz))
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
            if skip_features:
                ly = (2.6 * (1.0 - u * u) + 1.4 * (fbm(lx / 20.0, lz / 20.0, 2, sd + 19) - 0.5)) * sy
                if is_shard:
                    ly -= u * u * 3.0 * sy
                pl_w, wt_w, gr_w = 0.0, 0.0, (0.0 if is_shard else (1.0 - smoothstep(0.8, 1.0, u)))
            else:
                ly, pl_w, wt_w, gr_w = eval_top(lx, lz, sub_spec)
            ao = 0.96 - 0.08 * smoothstep(0.82, 1.0, u)
            rv.append(bm.verts.new(to_bl(ox + lx, oy + ly, oz + lz)))
            rc.append((ao, pl_w, wt_w, gr_w))
        top_rings.append(rv)
        top_cols.append(rc)

    under_rings, under_cols = [], []
    drift_amp_x = 0.20 if kind in ("stepped_crag", "karst_pillar") else 0.11
    drift_amp_z = 0.16 if kind in ("stepped_crag", "karst_pillar") else 0.09
    for bi in range(1, n_under_rings):
        t = bi / n_under_rings
        u = 1.0 - t
        if kind == "karst_pillar":
            # tall vertical walls for the upper half, then a graceful needle taper
            rad_scale = (1.0 - 0.28 * t) if t < 0.45 else max(0.06, 0.874 * (1.0 - ((t - 0.45) / 0.55) ** 1.15))
        elif kind == "stepped_crag":
            # distinct sedimentary overhangs stepping inward
            rad_scale = (1.0 - t ** 1.32) * (1.0 + 0.075 * math.sin(t * math.pi * 6.0))
        elif kind == "grand_sect":
            rad_scale = 1.0 - t ** 1.56
        elif kind == "broad_tray":
            rad_scale = 1.0 - t ** 1.48
        else:
            rad_scale = 1.0 - t ** 1.25

        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * math.tau
            base_v = top_rings[-1][ai].co
            lx0, ly0, lz0 = base_v.x - ox, base_v.z - oy, -base_v.y - oz
            ledge = 1.0 + (0.072 if kind == "stepped_crag" else 0.055) * math.sin(t * math.pi * 5.0 + sd * 0.4) * (1.0 - t * 0.5)
            flute = 1.0 + (0.11 if kind == "karst_pillar" else 0.088) * (fbm(math.cos(ang) * 2.5 + t * 1.4, math.sin(ang) * 2.5, 3, sd + 59) - 0.5)
            drift_x = math.sin(sd) * rx * drift_amp_x * t
            drift_z = math.cos(sd) * rz * drift_amp_z * t
            s_xz = max(0.03, rad_scale * ledge * flute)
            lx = lx0 * s_xz + drift_x
            lz = lz0 * s_xz + drift_z
            ly = ly0 + eval_bottom_y(u, ang, sub_spec)
            ao = 0.88 - 0.28 * t
            wet_edge = top_cols[-1][ai][2] * max(0.0, 1.0 - t * 4.0)
            rv.append(bm.verts.new(to_bl(ox + lx, oy + ly, oz + lz)))
            rc.append((ao, 0.0, wet_edge, 0.0))
        under_rings.append(rv)
        under_cols.append(rc)

    keel_x = math.sin(sd) * rx * drift_amp_x
    keel_z = math.cos(sd) * rz * drift_amp_z
    v_bot_c = bm.verts.new(to_bl(ox + keel_x, oy - depth * 1.04, oz + keel_z))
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


def build_island_mesh(spec):
    bm = bmesh.new()
    col_layer = make_vertex_color_layer(bm)
    kind = spec["kind"]

    if kind == "grand_sect":
        _append_sculpted_body(bm, col_layer, spec, n_ang=64, n_top_rings=16, n_under_rings=16)
        # 2 asymmetric deep karst hanging roots fused under the colossal plateau
        _append_sculpted_body(bm, col_layer, spec, offset=(-118.0, -34.0, -52.0), scale_xyz=(0.34, 1.18, 0.36),
                              local_seed_off=107, n_ang=24, n_top_rings=4, n_under_rings=11,
                              force_kind="karst_pillar", skip_features=True)
        _append_sculpted_body(bm, col_layer, spec, offset=(128.0, -28.0, -48.0), scale_xyz=(0.28, 0.96, 0.32),
                              local_seed_off=211, n_ang=22, n_top_rings=4, n_under_rings=10,
                              force_kind="karst_pillar", skip_features=True)
        # 3 small orbiting floating rock shards drifting around the grand peak
        shards = [
            ((245.0, -38.0, 92.0), (0.09, 0.24, 0.10), 311),
            ((-260.0, -52.0, 48.0), (0.08, 0.22, 0.09), 349),
            ((95.0, -108.0, -172.0), (0.07, 0.20, 0.08), 389),
        ]
        for off, sc, soff in shards:
            _append_sculpted_body(bm, col_layer, spec, offset=off, scale_xyz=sc, is_shard=True,
                                  local_seed_off=soff, n_ang=14, n_top_rings=3, n_under_rings=6,
                                  force_kind="karst_pillar", skip_features=True)
    elif kind == "broad_tray":
        _append_sculpted_body(bm, col_layer, spec, n_ang=52, n_top_rings=13, n_under_rings=14)
        # one subtle trailing rock shard
        _append_sculpted_body(bm, col_layer, spec, offset=(spec["rx"] * 0.96, -spec["depth"] * 0.42, -spec["rz"] * 0.45),
                              scale_xyz=(0.14, 0.32, 0.15), is_shard=True, local_seed_off=149,
                              n_ang=14, n_top_rings=3, n_under_rings=6, force_kind="karst_pillar", skip_features=True)
    elif kind == "karst_pillar":
        _append_sculpted_body(bm, col_layer, spec, n_ang=32, n_top_rings=8, n_under_rings=14)
        # hovering micro-shard beside the tall pillar
        _append_sculpted_body(bm, col_layer, spec, offset=(-spec["rx"] * 1.15, -spec["depth"] * 0.32, spec["rz"] * 0.48),
                              scale_xyz=(0.24, 0.26, 0.24), is_shard=True, local_seed_off=173,
                              n_ang=12, n_top_rings=2, n_under_rings=5, force_kind="karst_pillar", skip_features=True)
    elif kind == "stepped_crag":
        _append_sculpted_body(bm, col_layer, spec, n_ang=42, n_top_rings=10, n_under_rings=14)
    elif kind == "split_cluster":
        # main floating island + prominent fused/hanging secondary pinnacle!
        _append_sculpted_body(bm, col_layer, spec, n_ang=40, n_top_rings=10, n_under_rings=12)
        side_x = spec["rx"] * (0.76 if spec["seed"] % 2 == 0 else -0.76)
        side_z = -spec["rz"] * 0.38
        _append_sculpted_body(bm, col_layer, spec, offset=(side_x, -16.0, side_z), scale_xyz=(0.56, 1.16, 0.56),
                              local_seed_off=233, n_ang=26, n_top_rings=6, n_under_rings=12,
                              force_kind="karst_pillar", skip_features=True)
        _append_sculpted_body(bm, col_layer, spec, offset=(-side_x * 1.18, -spec["depth"] * 0.46, spec["rz"] * 0.52),
                              scale_xyz=(0.20, 0.28, 0.20), is_shard=True, local_seed_off=277,
                              n_ang=12, n_top_rings=2, n_under_rings=5, force_kind="karst_pillar", skip_features=True)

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

    # Trees: [x, y, z, yaw, scale, kind] (kind 0..4 matching PaintedTrees; 4 = Peach Blossom)
    trees = []
    min_gap = 12.0 if spec["kind"] in ("grand_sect", "broad_tray") else 9.0
    for _ in range(spec["tree_count"] * 30):
        if len(trees) >= spec["tree_count"]:
            break
        ang = rng.uniform(0.0, math.tau)
        u = math.sqrt(rng.uniform(0.04, 0.88))
        rm = outline_r(ang, spec) * u
        lx, lz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(lx, lz, spec)
        if pl_w > 0.14 or wt_w > 0.15 or gr_w < 0.30:
            continue
        if any(math.hypot(lx - p["lx"], lz - p["lz"]) < 13.0 for p in spec["pavilions"]):
            continue
        if any(math.hypot(lx - p["lx"], lz - p["lz"]) < p["radius"] + 7.5 for p in spec["pads"]):
            continue
        if any(math.hypot((cx + lx) - t[0], (cz + lz) - t[2]) < min_gap for t in trees):
            continue
        roll = rng.random()
        if spec["kind"] in ("grand_sect", "broad_tray") and len(trees) < (3 if spec["kind"] == "grand_sect" else 2):
            tk = 0  # ancient hero tree
            sc = rng.uniform(1.05, 1.38)
        elif roll < 0.24:
            tk = 4  # Xianxia peach blossom tree
            sc = rng.uniform(1.0, 1.55)
        elif roll < 0.52:
            tk = 1  # lush valley tree
            sc = rng.uniform(1.05, 1.65)
        elif roll < 0.78:
            tk = 2  # tall pine-crown tree
            sc = rng.uniform(1.05, 1.65)
        else:
            tk = 3  # broad shade tree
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
        if pl_w > 0.28 or wt_w > 0.22 or gr_w < 0.20:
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
        length = rng.uniform(26.0, 72.0) if spec["kind"] in ("grand_sect", "karst_pillar") else rng.uniform(20.0, 52.0)
        rad = rng.uniform(0.95, 2.2)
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
    # Clean up any stale island_*.glb from earlier layouts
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
    print(f"WROTE manifest.json: {len(manifest['islands'])} sky islands, {total_trees} trees, {total_grass} grass spots.")


if __name__ == "__main__":
    main()
