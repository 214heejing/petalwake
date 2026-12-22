#!/usr/bin/env python3
"""
Phase 2A (Inverted Alpine Mountain Edition) floating sky-island generator for Blender 5.3.

Directly ports tools/terrain/bake.py's multi-peak ridged alpine mountain math (太白玄峰) and
FLIPS IT UPSIDE DOWN with a flattened lush meadow plateau on top:
  - No dangling "carrot" columns and no smooth round inverted cones.
  - Sharp branching alpine ridges, eroded concave glacial gullies, radiating spurs, and 1-4
    asymmetric inverted sub-peaks underneath each floating mountain.
  - Flattened rolling meadow tops with carved sky lakes, reserved palace terraces, and exact
    waterfalls plunging into the ground tarns (青云灵潭 -640,320 / 飞霞潭 2120,660).
  - Exports 14 island_*.glb, pavilion.glb, and manifest.json into assets/skyislands/.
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

TAU = math.tau


# ----------------------------------------------------------------------------------------
# Ported noise & alpine ridge math from tools/terrain/bake.py
# ----------------------------------------------------------------------------------------
def _hash(ix, iy, seed):
    h = (ix * 0x27D4EB2D) ^ (iy * 0x165667B1) ^ (seed * 0x9E3779B1)
    h &= 0xFFFFFFFF
    h ^= h >> 15
    h = (h * 0x2C1B3C6D) & 0xFFFFFFFF
    h ^= h >> 12
    h = (h * 0x297A2D39) & 0xFFFFFFFF
    h ^= h >> 15
    return h


def gnoise(x, y, seed):
    """Gradient noise, roughly [-1, 1] (matches tools/terrain/bake.py)."""
    x0 = math.floor(x)
    y0 = math.floor(y)
    ix = int(x0)
    iy = int(y0)
    fx = x - x0
    fy = y - y0
    u = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)
    v = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
    k = TAU / 4294967296.0
    a = _hash(ix, iy, seed) * k
    b = _hash(ix + 1, iy, seed) * k
    c = _hash(ix, iy + 1, seed) * k
    d = _hash(ix + 1, iy + 1, seed) * k
    n00 = math.cos(a) * fx + math.sin(a) * fy
    n10 = math.cos(b) * (fx - 1.0) + math.sin(b) * fy
    n01 = math.cos(c) * fx + math.sin(c) * (fy - 1.0)
    n11 = math.cos(d) * (fx - 1.0) + math.sin(d) * (fy - 1.0)
    nx0 = n00 + (n10 - n00) * u
    nx1 = n01 + (n11 - n01) * u
    return (nx0 + (nx1 - nx0) * v) * 1.4142


def fbm(x, y, octaves=4, seed=0):
    s = 0.0
    a = 0.5
    f = 1.0
    norm = 0.0
    for o in range(octaves):
        rx = x * 0.8 - y * 0.6
        ry = x * 0.6 + y * 0.8
        x, y = rx, ry
        s += a * gnoise(x * f, y * f, seed + o * 17)
        norm += a
        a *= 0.5
        f *= 2.02
    return s / norm


def ridged(x, y, octaves=5, seed=0):
    s = 0.0
    a = 0.5
    f = 1.0
    w = 1.0
    norm = 0.0
    for o in range(octaves):
        rx = x * 0.8 - y * 0.6
        ry = x * 0.6 + y * 0.8
        x, y = rx, ry
        n = 1.0 - abs(gnoise(x * f, y * f, seed + o * 31))
        n = n * n
        s += a * n * w
        norm += a
        w = min(1.0, max(0.0, n * 1.6))
        a *= 0.5
        f *= 2.07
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


# ----------------------------------------------------------------------------------------
# 14 dispersed floating islands across the 10 km x 10 km 3-island world
# Every island is an upside-down multi-peak ridged alpine mountain (太白玄峰 flipped!)
# ----------------------------------------------------------------------------------------
ISLAND_SPECS = [
    # ------------------------------------------------------------------ 1. Grand Sect Peak (4 asymmetric inverted peaks)
    {
        "id": "qingyun",
        "name": "青云主峰",
        "kind": "grand_sect",
        "pos": [-640.0, 385.0, 110.0],
        "rx": 250.0,
        "rz": 185.0,
        "depth": 205.0,
        "yaw": 0.0,
        "seed": 101,
        "lobes": [
            # [cx_frac, cz_frac, rx_frac, rz_frac, h_frac, seed_off]
            (-0.08, -0.06, 0.90, 0.86, 1.00, 20),   # main inverted summit
            (-0.42,  0.08, 0.62, 0.56, 0.72, 25),   # western shoulder peak
            ( 0.40, -0.14, 0.64, 0.58, 0.78, 29),   # eastern ridge peak
            ( 0.04,  0.34, 0.56, 0.52, 0.64, 33),   # southern spur peak
        ],
        "cirques": [(-0.26, -0.16, 0.28, 0.22), (0.24, -0.22, 0.26, 0.22), (0.30, 0.20, 0.26, 0.22)],
        "shards": [
            {"off": [ 268.0, -34.0,  72.0], "rx": 34.0, "rz": 26.0, "depth": 56.0, "yaw":  0.4, "seed_off": 401},
            {"off": [-276.0, -48.0,  46.0], "rx": 38.0, "rz": 28.0, "depth": 62.0, "yaw": -0.5, "seed_off": 431},
            {"off": [ 148.0, -96.0, -158.0], "rx": 26.0, "rz": 22.0, "depth": 44.0, "yaw":  0.9, "seed_off": 461},
        ],
        "plaza": {"lx": -48.0, "lz": -28.0, "rx": 92.0, "rz": 64.0, "y": 4.2},
        "lake": {"lx": 16.0, "lz": 56.0, "rx": 66.0, "rz": 48.0, "waterY": -1.4, "depth": 6.8},
        # Ground plunge pool is at (-640, 320), ground height ~24.4m -> drop ~359m, t~8.56s, v0=4.2 -> travel ~36m
        "spill": {"lx": 0.0, "lz": 174.0, "dir": [0.0, 1.0], "width": 26.0, "v0": 4.2, "major": True},
        "pavilions": [
            {"lx": -68.0, "lz": 86.0, "yaw": 0.55, "scale": 1.8},
            {"lx": 116.0, "lz": 12.0, "yaw": -1.25, "scale": 1.55},
        ],
        "pads": [
            {"id": "sky_qingyun_plaza", "name": "青云仙宫台基", "lx": -42.0, "lz": -18.0, "radius": 10.0, "yaw": 0.0, "approach": 0.0},
            {"id": "sky_qingyun_falls", "name": "青云观瀑台", "lx": -68.0, "lz": 102.0, "radius": 5.5, "yaw": 0.35, "approach": 0.2},
        ],
        "tree_count": 78,
        "vine_count": 48,
        "grass_count": 1950,
    },
    # ------------------------------------------------------------------ 2. Broad Tray Mountains (2-3 inverted peaks)
    {
        "id": "feixia",
        "name": "飞霞仙山",
        "kind": "broad_tray",
        "pos": [2120.0, 310.0, 510.0],
        "rx": 165.0,
        "rz": 125.0,
        "depth": 148.0,
        "yaw": 0.0,
        "seed": 203,
        "lobes": [
            ( 0.06, -0.04, 0.88, 0.84, 1.00, 20),
            (-0.40,  0.12, 0.58, 0.54, 0.72, 27),
            ( 0.36,  0.22, 0.52, 0.50, 0.66, 35),
        ],
        "cirques": [(-0.22, -0.22, 0.28, 0.24), (0.28, -0.18, 0.26, 0.22)],
        "shards": [
            {"off": [ 188.0, -32.0, -68.0], "rx": 28.0, "rz": 22.0, "depth": 46.0, "yaw": 0.6, "seed_off": 409},
            {"off": [-182.0, -44.0,  58.0], "rx": 24.0, "rz": 19.0, "depth": 40.0, "yaw": -0.3, "seed_off": 439},
        ],
        "plaza": {"lx": 24.0, "lz": -22.0, "rx": 54.0, "rz": 38.0, "y": 3.2},
        "lake": {"lx": -10.0, "lz": 40.0, "rx": 46.0, "rz": 34.0, "waterY": -1.2, "depth": 5.4},
        # Ground plunge pool is at (2120, 660), ground ~32.3m -> drop ~276m, t~7.51s, v0=4.0 -> travel ~30m
        "spill": {"lx": 0.0, "lz": 120.0, "dir": [0.0, 1.0], "width": 18.0, "v0": 4.0, "major": True},
        "pavilions": [
            {"lx": -58.0, "lz": 32.0, "yaw": 0.9, "scale": 1.6},
        ],
        "pads": [
            {"id": "sky_feixia_plaza", "name": "飞霞仙宫台基", "lx": 22.0, "lz": -18.0, "radius": 8.0, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 46,
        "vine_count": 32,
        "grass_count": 1100,
    },
    {
        "id": "tingsong_sky",
        "name": "听松浮屿",
        "kind": "broad_tray",
        "pos": [-2420.0, 275.0, 1360.0],
        "rx": 106.0,
        "rz": 74.0,
        "depth": 112.0,
        "yaw": -0.25,
        "seed": 241,
        "lobes": [
            (-0.10,  0.00, 0.88, 0.86, 1.00, 21),
            ( 0.36, -0.10, 0.60, 0.56, 0.72, 29),
        ],
        "cirques": [(0.14, 0.24, 0.30, 0.24)],
        "shards": [],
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
        "vine_count": 24,
        "grass_count": 640,
    },
    # ------------------------------------------------------------------ 3. Dispersed Inverted Alpine Peaks
    {
        "id": "wenjian",
        "name": "问剑孤峰",
        "kind": "karst_pillar",
        "pos": [620.0, 585.0, -1120.0],
        "rx": 64.0,
        "rz": 48.0,
        "depth": 152.0,
        "yaw": 0.36,
        "seed": 307,
        "lobes": [
            ( 0.00,  0.00, 0.94, 0.92, 1.00, 20),
            (-0.34,  0.16, 0.56, 0.52, 0.68, 28),
        ],
        "cirques": [(0.24, -0.18, 0.30, 0.26)],
        "shards": [],
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 18.0, "rz": 14.0, "y": 1.8},
        "lake": {"lx": 10.0, "lz": 10.0, "rx": 11.0, "rz": 8.0, "waterY": 0.2, "depth": 2.2},
        "spill": {"lx": -10.0, "lz": 34.0, "dir": [-0.28, 0.96], "width": 5.2, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -2.0, "lz": -4.0, "yaw": 0.2, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_wenjian", "name": "问剑孤亭", "lx": 4.0, "lz": 4.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 12,
        "vine_count": 20,
        "grass_count": 280,
    },
    {
        "id": "donghai_spire",
        "name": "东海石柱",
        "kind": "karst_pillar",
        "pos": [3280.0, 360.0, 1180.0],
        "rx": 54.0,
        "rz": 38.0,
        "depth": 140.0,
        "yaw": -0.62,
        "seed": 331,
        "lobes": [
            ( 0.04, -0.02, 0.92, 0.90, 1.00, 20),
            (-0.36, -0.12, 0.52, 0.48, 0.62, 31),
        ],
        "cirques": [],
        "shards": [],
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 14.0, "rz": 11.0, "y": 1.5},
        "lake": None,
        "spill": {"lx": 4.0, "lz": 26.0, "dir": [0.18, 0.98], "width": 4.6, "v0": 3.2, "major": False},
        "pavilions": [
            {"lx": 0.0, "lz": -1.0, "yaw": -0.7, "scale": 1.35},
        ],
        "pads": [],
        "tree_count": 10,
        "vine_count": 18,
        "grass_count": 240,
    },
    {
        "id": "xihai_spire",
        "name": "西海灵柱",
        "kind": "karst_pillar",
        "pos": [-3080.0, 310.0, 420.0],
        "rx": 58.0,
        "rz": 40.0,
        "depth": 136.0,
        "yaw": 0.82,
        "seed": 359,
        "lobes": [
            (-0.04, 0.02, 0.92, 0.90, 1.00, 20),
            ( 0.34, 0.14, 0.54, 0.50, 0.66, 29),
        ],
        "cirques": [],
        "shards": [],
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 15.0, "rz": 12.0, "y": 1.5},
        "lake": None,
        "spill": {"lx": -4.0, "lz": 28.0, "dir": [-0.20, 0.98], "width": 4.8, "v0": 3.2, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 11,
        "vine_count": 18,
        "grass_count": 260,
    },
    {
        "id": "beihai_east",
        "name": "北海东峰",
        "kind": "karst_pillar",
        "pos": [1960.0, 285.0, -1720.0],
        "rx": 72.0,
        "rz": 50.0,
        "depth": 146.0,
        "yaw": -0.28,
        "seed": 389,
        "lobes": [
            (-0.08, -0.04, 0.90, 0.86, 1.00, 20),
            ( 0.34,  0.14, 0.56, 0.52, 0.72, 26),
        ],
        "cirques": [(-0.24, 0.22, 0.28, 0.22)],
        "shards": [],
        "plaza": {"lx": -4.0, "lz": -2.0, "rx": 19.0, "rz": 14.0, "y": 1.6},
        "lake": {"lx": 14.0, "lz": 10.0, "rx": 14.0, "rz": 10.0, "waterY": -0.2, "depth": 2.6},
        "spill": {"lx": 10.0, "lz": 36.0, "dir": [0.24, 0.97], "width": 5.8, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -4.0, "yaw": 1.1, "scale": 1.4},
        ],
        "pads": [
            {"id": "sky_beihai_east", "name": "北海观澜亭", "lx": -2.0, "lz": 2.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 16,
        "vine_count": 22,
        "grass_count": 380,
    },
    {
        "id": "qingyun_sat",
        "name": "青云侧峰",
        "kind": "karst_pillar",
        "pos": [-1120.0, 445.0, -180.0],
        "rx": 46.0,
        "rz": 34.0,
        "depth": 96.0,
        "yaw": 0.48,
        "seed": 409,
        "lobes": [
            (0.00, 0.00, 0.94, 0.92, 1.00, 20),
        ],
        "cirques": [],
        "shards": [],
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 12.0, "rz": 10.0, "y": 1.2},
        "lake": None,
        "spill": None,
        "pavilions": [
            {"lx": 0.0, "lz": 0.0, "yaw": 0.85, "scale": 1.28},
        ],
        "pads": [],
        "tree_count": 9,
        "vine_count": 16,
        "grass_count": 220,
    },
    # ------------------------------------------------------------------ 4. Stepped Ridge Mountains
    {
        "id": "beihai_crag",
        "name": "北海岩台",
        "kind": "stepped_crag",
        "pos": [-1180.0, 340.0, -1780.0],
        "rx": 108.0,
        "rz": 58.0,
        "depth": 116.0,
        "yaw": 0.28,
        "seed": 467,
        "lobes": [
            (-0.22, -0.02, 0.72, 0.84, 1.00, 20),
            ( 0.26,  0.04, 0.68, 0.78, 0.84, 29),
            ( 0.02, -0.24, 0.50, 0.56, 0.64, 37),
        ],
        "cirques": [(0.04, 0.24, 0.28, 0.24)],
        "shards": [],
        "plaza": {"lx": -14.0, "lz": -4.0, "rx": 26.0, "rz": 17.0, "y": 2.2},
        "lake": {"lx": 20.0, "lz": 8.0, "rx": 21.0, "rz": 13.0, "waterY": -0.5, "depth": 3.0},
        "spill": {"lx": 24.0, "lz": 42.0, "dir": [0.35, 0.94], "width": 7.5, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -18.0, "lz": -4.0, "yaw": 0.4, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_beihai_crag", "name": "北海云台", "lx": -10.0, "lz": 2.0, "radius": 5.5, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 22,
        "vine_count": 24,
        "grass_count": 580,
    },
    {
        "id": "wanghai",
        "name": "望海悬崖",
        "kind": "stepped_crag",
        "pos": [-1460.0, 235.0, 920.0],
        "rx": 88.0,
        "rz": 50.0,
        "depth": 106.0,
        "yaw": -0.40,
        "seed": 521,
        "lobes": [
            (-0.14,  0.04, 0.78, 0.86, 1.00, 20),
            ( 0.28, -0.08, 0.62, 0.72, 0.78, 30),
        ],
        "cirques": [(0.12, 0.26, 0.28, 0.24)],
        "shards": [],
        "plaza": {"lx": 0.0, "lz": -4.0, "rx": 20.0, "rz": 15.0, "y": 1.8},
        "lake": {"lx": -10.0, "lz": 10.0, "rx": 14.0, "rz": 10.0, "waterY": -0.1, "depth": 2.6},
        "spill": {"lx": -12.0, "lz": 36.0, "dir": [-0.22, 0.97], "width": 6.0, "v0": 3.4, "major": False},
        "pavilions": [
            {"lx": 4.0, "lz": -5.0, "yaw": 0.45, "scale": 1.42},
        ],
        "pads": [
            {"id": "sky_wanghai", "name": "望海亭", "lx": -4.0, "lz": 0.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 16,
        "vine_count": 20,
        "grass_count": 460,
    },
    {
        "id": "nanhai_gate",
        "name": "南海云门",
        "kind": "stepped_crag",
        "pos": [480.0, 195.0, 1980.0],
        "rx": 96.0,
        "rz": 52.0,
        "depth": 92.0,
        "yaw": 0.16,
        "seed": 563,
        "lobes": [
            (-0.18,  0.00, 0.76, 0.86, 1.00, 20),
            ( 0.26, -0.06, 0.64, 0.74, 0.82, 29),
        ],
        "cirques": [],
        "shards": [],
        "plaza": {"lx": -8.0, "lz": -2.0, "rx": 22.0, "rz": 15.0, "y": 1.8},
        "lake": None,
        "spill": {"lx": 6.0, "lz": 34.0, "dir": [0.12, 0.99], "width": 6.2, "v0": 3.2, "major": False},
        "pavilions": [
            {"lx": -10.0, "lz": -3.0, "yaw": -0.25, "scale": 1.45},
        ],
        "pads": [
            {"id": "sky_nanhai_gate", "name": "南海望岳台", "lx": -4.0, "lz": 2.0, "radius": 5.2, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 18,
        "vine_count": 20,
        "grass_count": 490,
    },
    # ------------------------------------------------------------------ 5. Multi-Peak Inverted Clusters
    {
        "id": "penglai",
        "name": "蓬莱双峰",
        "kind": "split_cluster",
        "pos": [1320.0, 255.0, 220.0],
        "rx": 86.0,
        "rz": 58.0,
        "depth": 144.0,
        "yaw": 0.22,
        "seed": 611,
        "lobes": [
            (-0.18,  0.06, 0.76, 0.82, 1.00, 20),
            ( 0.30, -0.10, 0.66, 0.72, 0.86, 28),
            ( 0.02,  0.28, 0.48, 0.50, 0.64, 34),
        ],
        "cirques": [(-0.08, -0.24, 0.26, 0.22)],
        "shards": [
            {"off": [108.0, -28.0, -54.0], "rx": 24.0, "rz": 18.0, "depth": 42.0, "yaw": 0.5, "seed_off": 421},
        ],
        "plaza": {"lx": -6.0, "lz": -4.0, "rx": 22.0, "rz": 15.0, "y": 1.8},
        "lake": {"lx": 14.0, "lz": 12.0, "rx": 16.0, "rz": 11.0, "waterY": 0.0, "depth": 2.8},
        "spill": {"lx": 16.0, "lz": 40.0, "dir": [0.28, 0.96], "width": 6.8, "v0": 3.6, "major": False},
        "pavilions": [
            {"lx": -8.0, "lz": -6.0, "yaw": -0.35, "scale": 1.5},
        ],
        "pads": [
            {"id": "sky_penglai", "name": "蓬莱云亭", "lx": 2.0, "lz": -1.0, "radius": 4.8, "yaw": 0.0, "approach": 0.0},
        ],
        "tree_count": 20,
        "vine_count": 26,
        "grass_count": 520,
    },
    {
        "id": "xueshan_east",
        "name": "雪山东屿",
        "kind": "split_cluster",
        "pos": [1420.0, 465.0, -720.0],
        "rx": 78.0,
        "rz": 52.0,
        "depth": 138.0,
        "yaw": -0.48,
        "seed": 653,
        "lobes": [
            (-0.14, -0.04, 0.78, 0.84, 1.00, 20),
            ( 0.28,  0.14, 0.64, 0.68, 0.82, 27),
        ],
        "cirques": [(0.16, -0.22, 0.26, 0.22)],
        "shards": [
            {"off": [-92.0, -34.0, 44.0], "rx": 22.0, "rz": 16.0, "depth": 38.0, "yaw": -0.4, "seed_off": 433},
        ],
        "plaza": {"lx": -4.0, "lz": -4.0, "rx": 19.0, "rz": 14.0, "y": 2.0},
        "lake": {"lx": 12.0, "lz": 10.0, "rx": 14.0, "rz": 10.0, "waterY": 0.0, "depth": 2.5},
        "spill": {"lx": 10.0, "lz": 36.0, "dir": [0.20, 0.98], "width": 5.8, "v0": 3.5, "major": False},
        "pavilions": [
            {"lx": -6.0, "lz": -4.0, "yaw": 0.55, "scale": 1.42},
        ],
        "pads": [],
        "tree_count": 18,
        "vine_count": 22,
        "grass_count": 460,
    },
    {
        "id": "nanhai_west",
        "name": "南海西屿",
        "kind": "split_cluster",
        "pos": [-820.0, 185.0, 2260.0],
        "rx": 64.0,
        "rz": 44.0,
        "depth": 88.0,
        "yaw": 0.58,
        "seed": 709,
        "lobes": [
            (-0.12,  0.00, 0.80, 0.84, 1.00, 20),
            ( 0.26, -0.10, 0.58, 0.62, 0.76, 31),
        ],
        "cirques": [],
        "shards": [],
        "plaza": {"lx": 0.0, "lz": 0.0, "rx": 16.0, "rz": 12.0, "y": 1.4},
        "lake": None,
        "spill": {"lx": -4.0, "lz": 30.0, "dir": [-0.14, 0.99], "width": 4.8, "v0": 3.1, "major": False},
        "pavilions": [],
        "pads": [],
        "tree_count": 14,
        "vine_count": 18,
        "grass_count": 340,
    },
]


def eval_mountain_footprint(ang, spec):
    """Organic jagged mountain-base radius with irregular radiating ridge spurs (never a circle/oval)."""
    sd = spec["seed"]
    cx, cz = math.cos(ang), math.sin(ang)
    # Use the exact fbm + ridged style of mountain bases in bake.py
    spur1 = ridged(cx * 1.45 + 2.3, cz * 1.45 - 1.7, 3, sd + 5)
    spur2 = fbm(cx * 2.1 - 4.1, cz * 2.1 + 3.2, 3, sd + 9)
    wave = math.sin(ang * 3.0 + sd * 0.4) * 0.07 + math.cos(ang * 5.0 - sd * 0.3) * 0.05
    return clamp(0.76 + 0.34 * spur1 + 0.16 * spur2 + wave, 0.70, 1.26)


def _peak_lobe(lx, lz, cx, cz, rx, rz, hmax, seed):
    """Direct port of tools/terrain/bake.py::_peak_lobe — sharp branching alpine ridge mountain."""
    warp_s = max(rx, rz) * 0.38
    wx = (lx - cx) + fbm(lx / warp_s, lz / warp_s, 2, seed) * (warp_s * 0.28)
    wz = (lz - cz) + fbm(lx / warp_s + 7.3, lz / warp_s, 2, seed + 1) * (warp_s * 0.28)
    r = math.hypot(wx / max(rx, 1e-3), wz / max(rz, 1e-3))
    if r >= 1.0:
        return 0.0
    f = 1.0 - r
    f = f * f * (3.0 - 2.0 * f)
    r_scale = max(rx, rz) * 0.44
    rd = ridged(lx / r_scale + 1.4, lz / r_scale - 0.8, 5, seed + 2)
    return hmax * (f ** 1.35) * (0.45 + 0.85 * rd * (0.38 + 0.62 * f))


def eval_inverted_mountain(lx, lz, spec, rn_override=None):
    """Upside-down drop depth H(lx, lz) >= 0 matching 太白玄峰's multi-peak ridged alpine mountain."""
    rx, rz = spec["rx"], spec["rz"]
    depth = spec["depth"]
    sd = spec["seed"]
    if rn_override is not None:
        rn = rn_override
    else:
        ang = math.atan2(lz / rz, lx / rx)
        rm = eval_mountain_footprint(ang, spec)
        rn = math.hypot(lx / rx, lz / rz) / max(rm, 0.2)
    if rn >= 1.0:
        return 0.0

    # Multi-peak lobes (1 to 4 asymmetric inverted summits)
    h = 0.0
    for cx_f, cz_f, rx_f, rz_f, h_f, soff in spec["lobes"]:
        val = _peak_lobe(lx, lz, cx_f * rx, cz_f * rz, rx_f * rx, rz_f * rz, h_f * depth, sd + soff)
        if val > h:
            h = val

    # Smooth mountain apron tapering cleanly down to zero at the jagged base perimeter
    apron_f = 1.0 - min(rn, 1.0)
    apron = (apron_f ** 1.85) * depth * 0.30
    h = max(h, apron) + apron * 0.22

    # Concave glacial cirque hollows carved between radiating ridges (just like bake.py)
    cirque_fade = smoothstep(0.10, 0.55, apron_f)
    for ccx, ccz, crx, crz in spec.get("cirques", []):
        dx = (lx - ccx * rx) / max(crx * rx, 1.0)
        dz = (lz - ccz * rz) / max(crz * rz, 1.0)
        h -= depth * 0.11 * math.exp(-(dx * dx + dz * dz)) * cirque_fade

    # Guarantee smooth exact seal at the perimeter (rn -> 1.0)
    edge_taper = smoothstep(0.0, 0.18, apron_f)
    return max(0.0, h * edge_taper)


def eval_top(lx, lz, spec):
    sd = spec["seed"]
    kind = spec["kind"]
    rx, rz = spec["rx"], spec["rz"]
    r_ell = math.hypot(lx / rx, lz / rz)
    h = (3.6 if kind == "grand_sect" else 2.8) * (fbm(lx / 48.0, lz / 48.0, 3, sd + 11) - 0.5)
    h += 1.6 * (fbm(lx / 18.0, lz / 18.0, 2, sd + 17) - 0.5)
    if kind in ("grand_sect", "broad_tray"):
        h += 6.2 * smoothstep(0.15, 0.85, 1.0 - r_ell) * 0.40 + 2.0 * smoothstep(0.68, 0.94, r_ell) * (1.0 - smoothstep(0.94, 1.05, r_ell))
    else:
        h += 4.8 * smoothstep(0.0, 0.88, 1.0 - r_ell)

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

    edge_roll = smoothstep(0.84, 1.02, r_ell)
    h -= edge_roll * (3.2 if kind in ("grand_sect", "broad_tray") else 2.2)
    grass_w = (1.0 - plaza_w) * (1.0 - wet_w) * (1.0 - smoothstep(0.86, 1.0, r_ell))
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


def _append_inverted_mountain_body(bm, col_layer, spec, offset=(0.0, 0.0, 0.0),
                                   n_ang=56, n_rad=14, is_shard=False):
    """
    Build a dense watertight floating island:
      - Flattened rolling lush top plateau (with plaza/lake/spill carved on main islands).
      - Short rugged rocky rim cliff lip (2 rings dropping 4..9 m).
      - Exact upside-down multi-peak ridged alpine mountain underside (太白玄峰 flipped!).
    """
    ox, oy, oz = offset
    rx, rz = spec["rx"], spec["rz"]
    yaw = spec.get("yaw", 0.0)
    sd = spec["seed"]
    depth = spec["depth"]
    edge_radii = [eval_mountain_footprint((i / n_ang) * TAU, spec) for i in range(n_ang)]

    # Helper mapping local unrotated (ux, uz) -> mesh space (ox + lx, oz + lz)
    def map_xz(ux, uz):
        lx, lz = rot2(ux, uz, yaw)
        return ox + lx, oz + lz

    # 1. Top surface
    if is_shard:
        top_cy, pl_c, wt_c, gr_c = 1.6, 0.0, 0.0, 0.35
    else:
        top_cy, pl_c, wt_c, gr_c = eval_top(0.0, 0.0, spec)
    v_top_c = bm.verts.new(to_bl(ox, oy + top_cy, oz))
    top_c_col = (0.98, pl_c, wt_c, gr_c)

    top_rings, top_cols = [], []
    rim_y = []
    rim_uxz = []
    for ri in range(1, n_rad + 1):
        u = ri / n_rad
        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * TAU
            rm = edge_radii[ai] * u
            ux = math.cos(ang) * rx * rm
            uz = math.sin(ang) * rz * rm
            if is_shard:
                ly = 1.6 * (1.0 - u * u) + 1.4 * fbm(ux / 22.0, uz / 22.0, 2, sd + 17)
                pl_w, wt_w, gr_w = 0.0, 0.0, 0.30 * (1.0 - smoothstep(0.6, 1.0, u))
            else:
                ly, pl_w, wt_w, gr_w = eval_top(ux, uz, spec)
            lx, lz = map_xz(ux, uz)
            ao = 0.98 - 0.08 * smoothstep(0.82, 1.0, u)
            rv.append(bm.verts.new(to_bl(lx, oy + ly, lz)))
            rc.append((ao, pl_w, wt_w, gr_w))
            if ri == n_rad:
                rim_y.append(ly)
                rim_uxz.append((ux, uz))
        top_rings.append(rv)
        top_cols.append(rc)

    # 2. Short rugged rocky rim cliff lip (2 rings dropping 4..9 m so top edge feels solid & natural)
    lip_h_base = 4.2 if is_shard else (8.5 if spec["kind"] in ("grand_sect", "broad_tray") else 6.0)
    lip_rings, lip_cols = [], []
    lip_end_y = []
    for li, (frac_d, rad_k) in enumerate(((0.45, 1.015), (1.0, 0.988))):
        rv, rc = [], []
        for ai in range(n_ang):
            ang = (ai / n_ang) * TAU
            ux0, uz0 = rim_uxz[ai]
            wt_edge = top_cols[-1][ai][2]
            lip_h = lip_h_base * (0.45 if wt_edge > 0.35 else (0.78 + 0.44 * abs(gnoise(math.cos(ang) * 3.0, math.sin(ang) * 3.0, sd + 61))))
            crag = 1.0 + 0.028 * gnoise(math.cos(ang) * 4.5, math.sin(ang) * 4.5, sd + 67 + li * 7)
            ux = ux0 * rad_k * crag
            uz = uz0 * rad_k * crag
            ly = rim_y[ai] - lip_h * frac_d
            lx, lz = map_xz(ux, uz)
            ao = 0.92 - 0.08 * frac_d
            rv.append(bm.verts.new(to_bl(lx, oy + ly, lz)))
            rc.append((ao, 0.0, wt_edge * (1.0 - frac_d), 0.0))
            if li == 1:
                lip_end_y.append(ly)
        lip_rings.append(rv)
        lip_cols.append(rc)

    # 3. Upside-down alpine mountain underside (mirrored radial grid from u=1 inward to u=0!)
    # Every ridge, spur, concave valley & asymmetric sub-peak of the flipped mountain is sculpted directly!
    bot_rings, bot_cols = [], []
    for ri in range(n_rad - 1, 0, -1):
        u = ri / n_rad  # goes from ~0.95 inward to ~0.05
        rv, rc = [], []
        # Compute drops along this ring first so AO highlights sharp inverted ridges vs recessed valleys
        ring_uxz = []
        ring_h = []
        for ai in range(n_ang):
            ang = (ai / n_ang) * TAU
            rm = edge_radii[ai] * u * 0.988
            ux = math.cos(ang) * rx * rm
            uz = math.sin(ang) * rz * rm
            ring_uxz.append((ux, uz))
            ring_h.append(eval_inverted_mountain(ux, uz, spec, rn_override=u))
        h_avg = sum(ring_h) / max(len(ring_h), 1)
        for ai in range(n_ang):
            ux, uz = ring_uxz[ai]
            drop = ring_h[ai]
            ly = lip_end_y[ai] * u + (sum(lip_end_y) / n_ang) * (1.0 - u) - drop
            lx, lz = map_xz(ux, uz)
            # Ridge crests (dropping further down than neighbors) stay brighter; concave valleys get soft AO
            ridge_rel = clamp((drop - h_avg) / max(depth * 0.25, 1.0), -1.0, 1.0)
            ao = clamp(0.84 - 0.16 * (1.0 - u) + 0.12 * ridge_rel, 0.62, 0.98)
            rv.append(bm.verts.new(to_bl(lx, oy + ly, lz)))
            rc.append((ao, 0.0, 0.0, 0.0))
        bot_rings.append(rv)
        bot_cols.append(rc)

    # Bottom center point of the flipped mountain
    avg_lip_y = sum(lip_end_y) / n_ang
    center_drop = eval_inverted_mountain(0.0, 0.0, spec, rn_override=0.0)
    v_bot_c = bm.verts.new(to_bl(ox, oy + avg_lip_y - center_drop, oz))
    bot_c_col = (0.76, 0.0, 0.0, 0.0)

    # Stitch top fan + rings
    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        _add_face(bm, col_layer, [v_top_c, top_rings[0][ni], top_rings[0][ai]], [top_c_col, top_cols[0][ni], top_cols[0][ai]])
    for ri in range(len(top_rings) - 1):
        r0, r1 = top_rings[ri], top_rings[ri + 1]
        c0, c1 = top_cols[ri], top_cols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            _add_face(bm, col_layer, [r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])

    # Stitch rim cliff lip + underside rings
    all_under = [top_rings[-1]] + lip_rings + bot_rings
    all_ucols = [top_cols[-1]] + lip_cols + bot_cols
    for ri in range(len(all_under) - 1):
        r0, r1 = all_under[ri], all_under[ri + 1]
        c0, c1 = all_ucols[ri], all_ucols[ri + 1]
        for ai in range(n_ang):
            ni = (ai + 1) % n_ang
            _add_face(bm, col_layer, [r0[ai], r0[ni], r1[ni], r1[ai]], [c0[ai], c0[ni], c1[ni], c1[ai]])

    # Stitch bottom center fan
    last_r, last_c = bot_rings[-1], bot_cols[-1]
    for ai in range(n_ang):
        ni = (ai + 1) % n_ang
        _add_face(bm, col_layer, [last_r[ai], last_r[ni], v_bot_c], [last_c[ai], last_c[ni], bot_c_col])


def build_island_mesh(spec):
    bm = bmesh.new()
    col_layer = make_vertex_color_layer(bm)
    kind = spec["kind"]

    if kind == "grand_sect":
        n_ang, n_rad = 96, 24
    elif kind == "broad_tray":
        n_ang, n_rad = 76, 18
    else:
        n_ang, n_rad = 56, 14

    _append_inverted_mountain_body(bm, col_layer, spec, offset=(0.0, 0.0, 0.0), n_ang=n_ang, n_rad=n_rad, is_shard=False)

    # Small orbiting miniature inverted-mountain rock crags (never thin carrots)
    for sh in spec.get("shards", []):
        sub_spec = {
            "kind": "shard",
            "rx": sh["rx"],
            "rz": sh["rz"],
            "depth": sh["depth"],
            "yaw": sh["yaw"],
            "seed": spec["seed"] + sh["seed_off"],
            "lobes": [(0.0, 0.0, 0.94, 0.92, 1.0, 19), (0.28, -0.14, 0.56, 0.52, 0.65, 29)],
            "cirques": [],
        }
        _append_inverted_mountain_body(bm, col_layer, sub_spec, offset=tuple(sh["off"]), n_ang=24, n_rad=7, is_shard=True)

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
        a = (i / segs) * TAU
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
        a = (i / 6) * TAU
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
            a = (i / 6) * TAU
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
    yaw = spec.get("yaw", 0.0)
    rng = random.Random(spec["seed"] + 999)

    # Grid spans rotated footprint cleanly
    GN = 24
    span_x = max(rx, rz) * 1.24
    span_z = max(rx, rz) * 1.24
    top_grid, bot_grid = [], []
    lip_h_base = 8.5 if spec["kind"] in ("grand_sect", "broad_tray") else 6.0
    for gz in range(GN):
        lz = ((gz / (GN - 1)) * 2.0 - 1.0) * span_z
        for gx in range(GN):
            lx = ((gx / (GN - 1)) * 2.0 - 1.0) * span_x
            # Inverse-rotate into island local unrotated frame
            ux, uz = rot2(lx, lz, -yaw)
            ang = math.atan2(uz / rz, ux / rx)
            rm = eval_mountain_footprint(ang, spec)
            rn = math.hypot(ux / rx, uz / rz) / max(rm, 0.2)
            if rn > 1.02:
                top_grid.append(-9999.0)
                bot_grid.append(9999.0)
            else:
                ly, _, _, _ = eval_top(ux, uz, spec)
                by = -lip_h_base - eval_inverted_mountain(ux, uz, spec, rn_override=min(rn, 1.0))
                top_grid.append(round(cy + ly, 2))
                bot_grid.append(round(cy + by, 2))

    def place_world(ux, uz):
        lx, lz = rot2(ux, uz, yaw)
        return cx + lx, cz + lz

    trees = []
    min_gap = 12.0 if spec["kind"] in ("grand_sect", "broad_tray") else 9.0
    for _ in range(spec["tree_count"] * 30):
        if len(trees) >= spec["tree_count"]:
            break
        ang = rng.uniform(0.0, TAU)
        u = math.sqrt(rng.uniform(0.04, 0.88))
        rm = eval_mountain_footprint(ang, spec) * u
        ux, uz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(ux, uz, spec)
        if pl_w > 0.14 or wt_w > 0.15 or gr_w < 0.28:
            continue
        if any(math.hypot(ux - p["lx"], uz - p["lz"]) < 13.0 for p in spec["pavilions"]):
            continue
        if any(math.hypot(ux - p["lx"], uz - p["lz"]) < p["radius"] + 7.5 for p in spec["pads"]):
            continue
        wx, wz = place_world(ux, uz)
        if any(math.hypot(wx - t[0], wz - t[2]) < min_gap for t in trees):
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
        trees.append([round(wx, 2), round(cy + ly - 0.35, 2), round(wz, 2), round(rng.uniform(0, TAU), 3), round(sc, 2), tk])

    grass_spots = []
    for _ in range(spec["grass_count"] * 6):
        if len(grass_spots) >= spec["grass_count"]:
            break
        ang = rng.uniform(0.0, TAU)
        u = math.sqrt(rng.uniform(0.01, 0.92))
        rm = eval_mountain_footprint(ang, spec) * u
        ux, uz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, pl_w, wt_w, gr_w = eval_top(ux, uz, spec)
        if pl_w > 0.28 or wt_w > 0.22 or gr_w < 0.18:
            continue
        wx, wz = place_world(ux, uz)
        grass_spots.append([round(wx, 2), round(cy + ly, 2), round(wz, 2)])

    vines = []
    for i in range(spec["vine_count"]):
        ang = (i / spec["vine_count"]) * TAU + rng.uniform(-0.08, 0.08)
        rm = eval_mountain_footprint(ang, spec) * rng.uniform(0.88, 0.98)
        ux, uz = math.cos(ang) * rx * rm, math.sin(ang) * rz * rm
        ly, _, wt_w, _ = eval_top(ux, uz, spec)
        if wt_w > 0.5:
            continue
        wx, wz = place_world(ux, uz)
        length = rng.uniform(28.0, 72.0) if spec["kind"] in ("grand_sect", "broad_tray") else rng.uniform(22.0, 56.0)
        rad = rng.uniform(0.95, 2.2)
        vines.append([round(wx, 2), round(cy + ly - 2.0, 2), round(wz, 2), round(length, 1), round(rad, 2)])

    lake_out = None
    if spec.get("lake"):
        lk = spec["lake"]
        wx, wz = place_world(lk["lx"], lk["lz"])
        lake_out = {"x": round(wx, 2), "y": round(cy + lk["waterY"], 2), "z": round(wz, 2), "rx": lk["rx"], "rz": lk["rz"]}

    fall_out = None
    if spec.get("spill"):
        sp = spec["spill"]
        wx, wz = place_world(sp["lx"], sp["lz"])
        dx, dz = rot2(sp["dir"][0], sp["dir"][1], yaw)
        lip_y = cy + ((spec["lake"]["waterY"] - 0.35) if spec.get("lake") else -0.5)
        fall_out = {"top": [round(wx, 2), round(lip_y, 2), round(wz, 2)], "dir": [round(dx, 3), round(dz, 3)], "width": sp["width"], "v0": sp["v0"], "major": sp["major"]}

    pavs_out = []
    for p in spec["pavilions"]:
        py, _, _, _ = eval_top(p["lx"], p["lz"], spec)
        wx, wz = place_world(p["lx"], p["lz"])
        pavs_out.append({"pos": [round(wx, 2), round(cy + py, 2), round(wz, 2)], "yaw": p["yaw"] + yaw, "scale": p["scale"]})

    pads_out = []
    for p in spec["pads"]:
        py, _, _, _ = eval_top(p["lx"], p["lz"], spec)
        wx, wz = place_world(p["lx"], p["lz"])
        pads_out.append({"id": p["id"], "name": p["name"], "pos": [round(wx, 2), round(cy + py, 2), round(wz, 2)], "radius": p["radius"], "yaw": p["yaw"] + yaw, "approach": p["approach"]})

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
    print(f"WROTE manifest.json: {len(manifest['islands'])} inverted alpine sky islands, {total_trees} trees, {total_grass} grass spots.")


if __name__ == "__main__":
    main()
