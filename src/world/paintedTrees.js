// Procedural painterly trees ported from painted-valley-sunset (src/valley/trees.js)
// adapted to Petalwake's ShaderMaterial, SKY_UNIFORMS, cloud shadows, wind gusts & aerial fog.
//
// Builds 5 distinct archetypes shared across ALL 3 ground islands + ALL 14 floating sky islands:
//   0: Ancient Hero Tree   (tall gnarled bole, sweeping boughs, massive layered crown)
//   1: Lush Valley Tree    (classic painterly jade-green broadleaf)
//   2: Tall Pine-Crown     (mountain pine-silhouette, favours higher slopes & cliffs)
//   3: Broad Shade Tree    (wide spreading canopy)
//   4: Peach-Blossom Tree  (Xianxia rose/peach/pear-white 4-tone painted blossom crown)
import * as THREE from 'three';
import { shared } from '../core/ctx.js';
import { NOISE, NOISE_TEX, ATMOSPHERE, CLOUD_SHADOW, WIND } from '../shaders/common.js';
import { SKY_UNIFORMS } from './sky.js';

const TAU = Math.PI * 2;
const V3 = THREE.Vector3;
const CELL = 48;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A spray of leaves/blossoms, white on black: red = painted value, green = alpha mask. */
function leafTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  const random = mulberry(77);
  const leaf = (x, y, angle, len) => {
    const wid = len * (0.36 + random() * 0.16);
    g.fillStyle = `rgb(${130 + Math.floor(random() * 125)},255,0)`;
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.quadraticCurveTo(-len * 0.05, -wid, len / 2, 0);
    g.quadraticCurveTo(-len * 0.05, wid, -len / 2, 0);
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * TAU * 2 + random() * 0.6;
    const d = 22 + random() * 78;
    leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, a + (random() - 0.5) * 1.5, 28 + random() * 22);
  }
  for (let i = 0; i < 8; i++) {
    leaf(128 + (random() - 0.5) * 60, 128 + (random() - 0.5) * 60, random() * TAU, 30 + random() * 18);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Grows one painted tree standing at origin.
 * Returns { wood, core, leaves, crown, crownY, height, girth }.
 */
function growTree(seed, o) {
  const random = mulberry(seed);
  const tubes = [];
  const clumps = [];
  const lean = random() * TAU;
  const top = new V3(Math.cos(lean) * o.trunk * 0.1, o.trunk, Math.sin(lean) * o.trunk * 0.1);
  tubes.push({
    pts: [
      new V3(0, -1.2, 0),
      new V3(Math.cos(lean + 1) * o.girth * 0.25, o.trunk * 0.45, Math.sin(lean + 1) * o.girth * 0.25),
      top,
    ],
    r0: o.girth,
    r1: o.girth * 0.74,
    sides: 12,
    root: true,
  });
  const crownY = o.trunk + o.rise * 0.42;
  const full = lean + 2 + random() * 2;
  const reach = (a) => o.crown * (0.82 + 0.26 * Math.cos(a - full) + 0.1 * Math.sin(a * 3 + seed));

  for (let i = 0; i < o.limbs; i++) {
    const a = ((i + 0.15 + random() * 0.7) / o.limbs) * TAU;
    const elev = 0.36 + random() * 0.62;
    const len = reach(a) * (0.62 + 0.26 * random());
    const dir = new V3(Math.cos(a) * Math.cos(elev), Math.sin(elev), Math.sin(a) * Math.cos(elev));
    const side = new V3(-Math.sin(a), 0, Math.cos(a));
    const bend = (random() - 0.5) * len * 0.3;
    const mid = top.clone().addScaledVector(dir, len * 0.5).addScaledVector(side, bend).add(new V3(0, -len * 0.07, 0));
    const end = top.clone().addScaledVector(dir, len).addScaledVector(side, bend * 0.4).add(new V3(0, len * 0.14, 0));
    const q1 = top.clone().lerp(mid, 0.5).add(new V3((random() - 0.5) * len * 0.12, len * 0.05, (random() - 0.5) * len * 0.12));
    const q3 = mid.clone().lerp(end, 0.5).add(new V3((random() - 0.5) * len * 0.14, -len * 0.04, (random() - 0.5) * len * 0.14));
    const limb = new THREE.CatmullRomCurve3([top.clone().add(new V3(0, -o.girth * 0.5, 0)), q1, mid, q3, end]);
    tubes.push({ curve: limb, r0: o.girth * (0.36 + 0.12 * random()), r1: o.girth * 0.1, sides: 8 });
    clumps.push({ c: end, r: o.clump * (0.88 + 0.4 * random()) });
    const boughs = 2 + (random() < 0.5 ? 1 : 0);
    for (let j = 0; j < boughs; j++) {
      const from = limb.getPoint(0.4 + 0.45 * random());
      const a2 = a + (random() - 0.5) * 2.2;
      const e2 = 0.25 + random() * 0.85;
      const l2 = len * (0.34 + 0.26 * random());
      const d2 = new V3(Math.cos(a2) * Math.cos(e2), Math.sin(e2), Math.sin(a2) * Math.cos(e2));
      const end2 = from.clone().addScaledVector(d2, l2);
      const mid2 = from.clone().addScaledVector(d2, l2 * 0.5).add(new V3((random() - 0.5) * l2 * 0.2, l2 * 0.06, (random() - 0.5) * l2 * 0.2));
      tubes.push({ pts: [from, mid2, end2], r0: o.girth * 0.13, r1: o.girth * 0.035, sides: 6 });
      clumps.push({ c: end2, r: o.clump * (0.78 + 0.45 * random()) });
    }
  }
  for (let i = 0; i < o.fill; i++) {
    const a = random() * TAU;
    const up = Math.min(0.96, -0.3 + 1.3 * random());
    const ring = Math.sqrt(1 - up * up);
    const r = reach(a) * 0.8;
    clumps.push({
      c: new V3(Math.cos(a) * ring * r, crownY + up * o.rise * 0.5, Math.sin(a) * ring * r),
      r: o.clump * (0.82 + 0.48 * random()),
    });
  }

  // ---- wood
  const pos = [], nor = [], bark = [], idx = [];
  for (const tube of tubes) {
    const curve = tube.curve ?? new THREE.CatmullRomCurve3(tube.pts);
    const rows = tube.root ? 10 : 7;
    const frames = curve.computeFrenetFrames(rows, false);
    const first = pos.length / 3;
    const phase = random() * TAU;
    const along = curve.getLength();
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const p = curve.getPoint(t);
      for (let i = 0; i <= tube.sides; i++) {
        const a = (i / tube.sides) * TAU;
        let r = tube.r0 + (tube.r1 - tube.r0) * t;
        if (tube.root) {
          r *= 1 + 1.05 * Math.exp(-t * 7.0) * (0.62 + 0.38 * Math.sin(a * 5 + phase) * Math.sin(a * 2 + 1)) + 0.07 * Math.sin(a * 3 + t * 6 + phase);
        }
        const n = frames.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[j], Math.sin(a));
        pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
        nor.push(n.x, n.y, n.z);
        bark.push(i / tube.sides, t * along);
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < tube.sides; i++) {
        const a = first + j * (tube.sides + 1) + i;
        const b = a + tube.sides + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wood.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  wood.setAttribute('aBark', new THREE.Float32BufferAttribute(bark, 2));
  wood.setIndex(idx);

  // ---- leaves & core balls
  const lp = [], luv = [], lball = [], lrand = [], lidx = [];
  const cp = [], cball = [], crand = [];
  const ico = new THREE.IcosahedronGeometry(1, 1).attributes.position;
  const centre = new V3(0, crownY, 0);
  const x = new V3(), y = new V3(), n = new V3();

  for (const clump of clumps) {
    const phase = random();
    {
      const e = Math.hypot((clump.c.x - centre.x) / o.crown, (clump.c.y - centre.y) / (o.rise * 0.5), (clump.c.z - centre.z) / o.crown);
      const low = THREE.MathUtils.smoothstep((clump.c.y - centre.y) / (o.rise * 0.5), -0.9, 0.2);
      const open = THREE.MathUtils.clamp((0.25 + 0.75 * THREE.MathUtils.smoothstep(e, 0.35, 0.95)) * (0.55 + 0.45 * low), 0, 1);
      const tone = random();
      const r = clump.r * 0.74;
      for (let i = 0; i < ico.count; i++) {
        const nx = ico.getX(i), ny = ico.getY(i), nz = ico.getZ(i);
        const k = r * (0.9 + 0.2 * Math.sin(nx * 5 + phase * 9) * Math.sin(nz * 4 + ny * 3));
        cp.push(clump.c.x + nx * k, clump.c.y + ny * k * 0.82, clump.c.z + nz * k);
        cball.push(nx, ny, nz);
        crand.push(tone, phase, open, clump.c.y);
      }
    }
    for (let k = 0; k < o.cards; k++) {
      const up = 1 - (2 * (k + 0.5)) / o.cards;
      const ring = Math.sqrt(1 - up * up);
      const a = k * 2.39996 + phase * TAU;
      const dir = new V3(Math.cos(a) * ring, up, Math.sin(a) * ring)
        .add(new V3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.5))
        .normalize();
      const at = clump.c.clone().addScaledVector(dir, clump.r * (0.62 + 0.42 * random()));
      n.copy(dir).add(new V3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(1.1)).normalize();
      x.set(random() - 0.5, random() - 0.5, random() - 0.5).cross(n).normalize();
      y.crossVectors(n, x);
      const size = o.spray * (0.75 + 0.6 * random());
      const first = lp.length / 3;
      const e = Math.hypot((at.x - centre.x) / o.crown, (at.y - centre.y) / (o.rise * 0.5), (at.z - centre.z) / o.crown);
      const low = THREE.MathUtils.smoothstep((at.y - centre.y) / (o.rise * 0.5), -0.9, 0.2);
      const open = THREE.MathUtils.clamp((0.25 + 0.75 * THREE.MathUtils.smoothstep(e, 0.35, 0.95)) * (0.55 + 0.45 * low), 0, 1);
      const tone = random();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        lp.push(at.x + (x.x * sx + y.x * sy) * size * 0.5, at.y + (x.y * sx + y.y * sy) * size * 0.5, at.z + (x.z * sx + y.z * sy) * size * 0.5);
        luv.push(sx * 0.5 + 0.5, sy * 0.5 + 0.5);
        lball.push(dir.x, dir.y, dir.z);
        lrand.push(tone, phase, open, at.y);
      }
      lidx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(luv, 2));
  leaves.setAttribute('aBall', new THREE.Float32BufferAttribute(lball, 3));
  leaves.setAttribute('aRand', new THREE.Float32BufferAttribute(lrand, 4));
  leaves.setIndex(lidx);

  const core = new THREE.BufferGeometry();
  core.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
  core.setAttribute('aBall', new THREE.Float32BufferAttribute(cball, 3));
  core.setAttribute('aRand', new THREE.Float32BufferAttribute(crand, 4));

  return { wood, leaves, core, crown: o.crown, crownY, height: o.trunk + o.rise, girth: o.girth };
}

export class PaintedTrees {
  constructor(terrain, river, skyTreePlacements = []) {
    this.group = new THREE.Group();
    this.grid = new Map();
    this.counts = {};

    const leafTex = leafTexture();
    const kinds = [
      // 0: Ancient Hero Tree (inspired by painted-valley-sunset's grand starting tree)
      growTree(11, { trunk: 4.2, girth: 1.02, crown: 13.0, rise: 13.5, limbs: 6, clump: 3.1, fill: 22, cards: 56, spray: 1.38 }),
      // 1: Lush Valley Tree
      growTree(23, { trunk: 3.2, girth: 0.52, crown: 6.8, rise: 9.8, limbs: 4, clump: 2.2, fill: 10, cards: 34, spray: 1.48 }),
      // 2: Tall Pine-Crown Tree
      growTree(37, { trunk: 4.6, girth: 0.44, crown: 5.4, rise: 11.8, limbs: 5, clump: 2.0, fill: 11, cards: 32, spray: 1.40 }),
      // 3: Broad Shade Tree
      growTree(51, { trunk: 2.6, girth: 0.58, crown: 8.2, rise: 8.4, limbs: 5, clump: 2.5, fill: 9, cards: 32, spray: 1.48 }),
      // 4: Xianxia Peach-Blossom Tree
      growTree(67, { trunk: 2.9, girth: 0.48, crown: 7.4, rise: 7.8, limbs: 5, clump: 2.3, fill: 10, cards: 36, spray: 1.45 }),
    ];

    const baseUniforms = shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uWind');
    this.woodMat = new THREE.ShaderMaterial({
      uniforms: { ...baseUniforms },
      vertexShader: WOOD_VERT,
      fragmentShader: WOOD_FRAG,
    });
    const makeLeafMat = (blossom) => new THREE.ShaderMaterial({
      uniforms: { ...baseUniforms, tLeaf: { value: leafTex }, uBlossom: { value: blossom } },
      vertexShader: LEAF_VERT,
      fragmentShader: LEAF_FRAG,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
    });
    const makeCoreMat = (blossom) => new THREE.ShaderMaterial({
      uniforms: { ...baseUniforms, tLeaf: { value: leafTex }, uBlossom: { value: blossom } },
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      side: THREE.DoubleSide,
    });

    this.leafGreenMat = makeLeafMat(0);
    this.leafBlossomMat = makeLeafMat(1);
    this.coreGreenMat = makeCoreMat(0);
    this.coreBlossomMat = makeCoreMat(1);

    // Gather ground trees across all 3 ground islands + merge floating island trees
    const buckets = [[], [], [], [], []];
    const groundTrees = this._scatterGround(terrain, river);
    for (const t of groundTrees) buckets[t[5]].push(t);
    for (const t of skyTreePlacements) {
      const k = Math.max(0, Math.min(4, (t[5] | 0) || 1));
      buckets[k].push([t[0], t[1], t[2], t[3], t[4], k]);
    }

    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new V3(0, 1, 0);
    const pos = new V3();
    const sc = new V3();

    this.total = 0;
    kinds.forEach((kind, k) => {
      const list = buckets[k];
      this.counts[k] = list.length;
      this.total += list.length;
      if (!list.length) return;
      const blossom = k === 4;
      const wood = new THREE.InstancedMesh(kind.wood, this.woodMat, list.length);
      const core = new THREE.InstancedMesh(kind.core, blossom ? this.coreBlossomMat : this.coreGreenMat, list.length);
      const leaves = new THREE.InstancedMesh(kind.leaves, blossom ? this.leafBlossomMat : this.leafGreenMat, list.length);

      list.forEach(([x, y, z, yaw, scale], i) => {
        q.setFromAxisAngle(up, yaw);
        const sy = scale * (0.92 + 0.16 * (((i * 7) % 5) * 0.25));
        m4.compose(pos.set(x, y, z), q, sc.set(scale, sy, scale));
        wood.setMatrixAt(i, m4);
        core.setMatrixAt(i, m4);
        leaves.setMatrixAt(i, m4);
        // Trunk collision disc
        this._addTrunk(x, z, kind.girth * scale * 1.15, y - 0.5, y + (kind.crownY - 1.2) * sy);
      });
      wood.instanceMatrix.needsUpdate = true;
      core.instanceMatrix.needsUpdate = true;
      leaves.instanceMatrix.needsUpdate = true;
      wood.frustumCulled = core.frustumCulled = leaves.frustumCulled = false;
      wood.renderOrder = 272;
      core.renderOrder = 273;
      leaves.renderOrder = 274;
      this.group.add(wood, core, leaves);
    });
  }

  _scatterGround(terrain, river) {
    const rng = mulberry(20261222);
    const meta = terrain.meta || {};
    const islands = meta.islands || [{ id: 'main', x: -40, z: -260, r: 1950 }];
    const towns = meta.townSites || [];
    const pools = [
      { x: -640, z: 320, r: 68 },
      { x: 2120, z: 660, r: 60 },
    ];
    const out = [];
    const nVec = new V3();

    const clearSite = (x, z, minGap) => {
      const y = terrain.heightAt(x, z);
      if (y < 6.0 || y > 325.0) return null;
      terrain.normalAt(x, z, nVec, 4.0);
      if (nVec.y < 0.85) return null;
      // Avoid rivers & plunge pools
      if (river && (river.levelAt(x, z) > -100 || river.levelAt(x + 8, z) > -100 || river.levelAt(x - 8, z) > -100 || river.levelAt(x, z + 8) > -100 || river.levelAt(x, z - 8) > -100)) {
        return null;
      }
      for (const p of pools) {
        if (Math.hypot(x - p.x, z - p.z) < p.r) return null;
      }
      for (const tw of towns) {
        if (Math.hypot(x - tw.x, z - tw.z) < tw.r * 0.72) return null;
      }
      const g2 = minGap * minGap;
      for (let i = 0; i < out.length; i++) {
        const dx = out[i][0] - x, dz = out[i][2] - z;
        if (dx * dx + dz * dz < g2) return null;
      }
      return y;
    };

    const copse = (cx, cz, count, spread, biasBlossom = false) => {
      const turn = rng() * TAU;
      const long = 1.2 + 0.8 * rng();
      let placed = 0;
      for (let tries = 0; tries < count * 22 && placed < count; tries++) {
        const a = rng() * TAU;
        const d = Math.pow(rng(), 0.72);
        const du = Math.cos(a) * d * spread * long;
        const dv = (Math.sin(a) * d * spread) / long;
        const x = cx + du * Math.cos(turn) - dv * Math.sin(turn);
        const z = cz + du * Math.sin(turn) + dv * Math.cos(turn);
        const y = clearSite(x, z, 11.5);
        if (y === null) continue;
        let kind;
        const r = rng();
        if (y > 165) {
          kind = r < 0.72 ? 2 : (r < 0.90 ? 1 : 4);
        } else if (biasBlossom && r < 0.56) {
          kind = 4;
        } else if (r < 0.24) {
          kind = 4;
        } else if (r < 0.54) {
          kind = 1;
        } else if (r < 0.76) {
          kind = 2;
        } else {
          kind = 3;
        }
        const scale = (1.85 - 0.65 * d) * (0.85 + 0.55 * rng());
        out.push([x, y - 0.35, z, rng() * TAU, scale, kind]);
        placed++;
      }
    };

    // Place copses across all 3 ground islands proportionally to island size
    const targets = { main: 22, east: 12, west: 8 };
    for (const isl of islands) {
      const nCopses = targets[isl.id] || 8;
      for (let g = 0; g < nCopses * 4 && nCopses > 0; g++) {
        const a = rng() * TAU;
        const rad = isl.r * Math.sqrt(0.05 + 0.78 * rng());
        const cx = isl.x + Math.cos(a) * rad;
        const cz = isl.z + Math.sin(a) * rad;
        const y = terrain.heightAt(cx, cz);
        if (y < 7.0 || y > 315.0) continue;
        const size = isl.id === 'main' ? 7 + Math.floor(rng() * 7) : 6 + Math.floor(rng() * 6);
        const spread = 32 + rng() * 38;
        copse(cx, cz, size, spread, rng() < 0.38);
        if (out.length >= (isl.id === 'main' ? 235 : isl.id === 'east' ? 325 : 395)) break;
      }
    }

    // Add a handful of iconic standalone Ancient Hero trees framing views across the islands
    const heroSpots = [
      [-420, 420], [520, 120], [-820, -240],
      [2260, 760], [2540, 1080],
      [-2240, 1260], [-2480, 1480],
    ];
    for (const [hx, hz] of heroSpots) {
      const y = clearSite(hx, hz, 18.0);
      if (y !== null) out.push([hx, y - 0.5, hz, rng() * TAU, 1.35 + rng() * 0.35, 0]);
    }
    return out;
  }

  _addTrunk(x, z, r, y0, y1) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    const k = cx * 4096 + cz;
    let a = this.grid.get(k);
    if (!a) this.grid.set(k, (a = []));
    a.push({ x, z, r, y0, y1 });
  }

  collide(pos, radius, out) {
    const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL);
    let hit = false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const a = this.grid.get((cx + dx) * 4096 + (cz + dz));
      if (!a) continue;
      for (const d of a) {
        if (pos.y < d.y0 || pos.y > d.y1) continue;
        const rx = pos.x - d.x, rz = pos.z - d.z, rr = d.r + radius;
        const l2 = rx * rx + rz * rz;
        if (l2 >= rr * rr) continue;
        const l = Math.sqrt(l2) || 1e-3;
        pos.x = d.x + (rx / l) * rr;
        pos.z = d.z + (rz / l) * rr;
        out.set(rx / l, 0, rz / l);
        hit = true;
      }
    }
    return hit;
  }
}

// =========================================================================================
// Ported painterly tree shaders (GLSL1 compatible with Petalwake's ShaderMaterial pipeline)
const LEAF_VERT = /* glsl */`
precision highp float;
attribute vec3 aBall;
attribute vec4 aRand;   // tone, clump phase, sky openness, height in tree
uniform float uTime;
uniform vec4 uWind;
uniform sampler2D uNoiseTex;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vBall;
varying vec3 vRand;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vBall = normalize(mat3(m) * aBall);
  vec2 d = uWind.xy;
  vec2 a = vec2(dot(w.xz, d), dot(w.xz, vec2(-d.y, d.x)));
  float gust = smoothstep(0.28, 0.80, textureLod(uNoiseTex, vec2(a.x - uTime * 12.0, a.y * 0.42) / 256.0 * 0.62, 0.0).r);
  float U = max(uWind.z, 0.35);
  float high = smoothstep(1.0, 9.0, aRand.w);
  float sway = sin(uTime * (0.9 + 0.5 * aRand.y) + aRand.y * 37.0);
  w.xz += uWind.xy * (U * (0.04 + 0.16 * gust) + sway * 0.08 * U) * high;
  w.xyz += vBall * sin(uTime * (2.2 + 1.8 * aRand.x) + aRand.x * 61.0) * 0.04 * U * (0.4 + gust);
  vWorld = w.xyz;
  vUv = uv;
  vRand = aRand.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const CORE_VERT = /* glsl */`
precision highp float;
attribute vec3 aBall;
attribute vec4 aRand;
uniform float uTime;
uniform vec4 uWind;
uniform sampler2D uNoiseTex;
varying vec3 vWorld;
varying vec3 vBall;
varying vec3 vRand;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vBall = normalize(mat3(m) * aBall);
  vec2 d = uWind.xy;
  vec2 a = vec2(dot(w.xz, d), dot(w.xz, vec2(-d.y, d.x)));
  float gust = smoothstep(0.28, 0.80, textureLod(uNoiseTex, vec2(a.x - uTime * 12.0, a.y * 0.42) / 256.0 * 0.62, 0.0).r);
  float U = max(uWind.z, 0.35);
  float high = smoothstep(1.0, 9.0, aRand.w);
  float sway = sin(uTime * (0.9 + 0.5 * aRand.y) + aRand.y * 37.0);
  w.xz += uWind.xy * (U * (0.04 + 0.16 * gust) + sway * 0.08 * U) * high;
  vWorld = w.xyz;
  vRand = aRand.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const LEAF_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tLeaf;
uniform float uTime;
uniform float uBlossom;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vBall;
varying vec3 vRand;
${NOISE}
${ATMOSPHERE}
${CLOUD_SHADOW}
void main() {
  float dist = distance(vWorld, uCamPos);
  vec4 leaf = texture(tLeaf, vUv);
  float a = leaf.g;
  // Keep crowns solid and painterly from afar
  float cut = mix(0.46, 0.14, smoothstep(80.0, 650.0, dist));
  a = clamp((a - cut) / max(fwidth(a), 1e-4) + 0.5, 0.0, 1.0);
  if (a < 0.05) discard;
  vec3 N = normalize(vBall);
  vec3 V = normalize(uCamPos - vWorld);
  float tone = dot(N, uSunDir) * 0.5 + 0.5;
  float fine = mix(1.0, 0.25, smoothstep(60.0, 480.0, dist));
  tone = tone * mix(0.55, 1.0, vRand.z) + ((vRand.x - 0.5) * 0.34 + (leaf.r / max(leaf.g, 0.05) - 0.75) * 0.45) * fine;

  // 4-tone painted jade green foliage (ported directly from painted-valley-sunset)
  vec3 gCol = mix(vec3(0.018, 0.11, 0.10), vec3(0.042, 0.22, 0.12), smoothstep(0.28, 0.42, tone));
  gCol = mix(gCol, vec3(0.11, 0.39, 0.13), smoothstep(0.54, 0.68, tone));
  gCol = mix(gCol, vec3(0.32, 0.58, 0.16), smoothstep(0.82, 0.92, tone));

  // 4-tone Xianxia peach-blossom palette (deep rose-plum shade -> blush -> pear white tips)
  vec3 bCol = mix(vec3(0.26, 0.08, 0.16), vec3(0.62, 0.24, 0.38), smoothstep(0.28, 0.44, tone));
  bCol = mix(bCol, vec3(0.92, 0.56, 0.68), smoothstep(0.54, 0.69, tone));
  bCol = mix(bCol, vec3(0.99, 0.88, 0.91), smoothstep(0.82, 0.93, tone));

  vec3 col = mix(gCol, bCol, uBlossom);
  float cs = cloudShadow(vWorld.xz, uTime);
  vec3 light = uAmbSky * 1.18 + uAmbGround * 0.38 + uSunColor * (0.34 + 0.30 * smoothstep(0.45, 0.9, tone)) * mix(0.55, 1.0, cs);
  float through = pow(max(dot(-V, uSunDir), 0.0), 2.0);
  vec3 glowTint = mix(vec3(0.30, 0.52, 0.06), vec3(0.98, 0.58, 0.68), uBlossom);
  col = col * light + glowTint * uSunColor * through * (0.06 + 0.24 * vRand.x * vRand.x);
  gl_FragColor = vec4(applyAtmosphere(col, vWorld), a);
}
`;

const CORE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tLeaf;
uniform float uTime;
uniform float uBlossom;
varying vec3 vWorld;
varying vec3 vBall;
varying vec3 vRand;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_SHADOW}
void main() {
  vec3 N = normalize(vBall);
  vec3 w = abs(N);
  vec2 uv = w.y > max(w.x, w.z) ? N.xz : w.x > w.z ? N.zy : N.xy;
  if (texture(tLeaf, uv * 2.3 + vRand.y * 7.0).g < 0.34) discard;
  if (!gl_FrontFacing) N = -N;
  float n = ntex(vWorld.xz * 2.2 + vWorld.y * 0.9).r;
  float tone = dot(N, uSunDir) * 0.5 + 0.5;
  tone = tone * mix(0.55, 1.0, vRand.z) + (n - 0.5) * 0.34 - 0.04;

  vec3 gCol = mix(vec3(0.016, 0.10, 0.095), vec3(0.038, 0.20, 0.115), smoothstep(0.28, 0.42, tone));
  gCol = mix(gCol, vec3(0.10, 0.35, 0.12), smoothstep(0.56, 0.70, tone));

  vec3 bCol = mix(vec3(0.22, 0.07, 0.14), vec3(0.54, 0.21, 0.34), smoothstep(0.28, 0.44, tone));
  bCol = mix(bCol, vec3(0.84, 0.48, 0.62), smoothstep(0.56, 0.70, tone));

  vec3 col = mix(gCol, bCol, uBlossom);
  float cs = cloudShadow(vWorld.xz, uTime);
  col *= uAmbSky * 1.12 + uAmbGround * 0.36 + uSunColor * (0.28 + 0.22 * smoothstep(0.45, 0.9, tone)) * mix(0.55, 1.0, cs);
  gl_FragColor = vec4(applyAtmosphere(col, vWorld), 1.0);
}
`;

const WOOD_VERT = /* glsl */`
precision highp float;
attribute vec2 aBark;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vBark;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(m) * normal);
  vBark = aBark;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const WOOD_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vBark;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
void main() {
  vec3 N = normalize(vNormal);
  float stroke = ntex(vec2(vBark.x * 12.0, vBark.y * 0.75)).r;
  float patchy = ntex(vec2(vBark.x * 4.5 + 0.3, vBark.y * 0.35)).g;
  vec3 col = mix(vec3(0.085, 0.062, 0.050), vec3(0.22, 0.17, 0.13), smoothstep(0.3, 0.7, stroke));
  col = mix(col, vec3(0.25, 0.24, 0.21), smoothstep(0.55, 0.75, patchy) * 0.55);
  float moss = smoothstep(0.45, 0.7, patchy * 0.6 + N.y * 0.5 - dot(N, uSunDir) * 0.2 + 0.25) * 0.70;
  col = mix(col, vec3(0.06, 0.14, 0.04), moss);
  float spot = smoothstep(0.52, 0.68, ntex(vec2(vBark.x * 6.0, vBark.y * 0.9) + uTime * vec2(0.06, 0.04)).b);
  float sun = smoothstep(-0.15, 0.6, dot(N, uSunDir)) * mix(0.25, 1.0, spot);
  vec3 lit = col * (uSunColor * sun * 0.58 + mix(uAmbGround * 1.4, uAmbSky * 1.05, N.y * 0.5 + 0.5));
  gl_FragColor = vec4(applyAtmosphere(lit, vWorld), 1.0);
}
`;
