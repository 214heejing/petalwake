// Multi-river network + cliff waterfalls + emerald plunge pools (tarns).
// Reads `meta.rivers` (falling back to single `meta.river`), builds a ribbon following each carved
// valley, ballistic waterfalls wherever a stream leaps off a cliff brink, and calm reflective tarns
// beneath the planned floating-island sky waterfalls.
import * as THREE from 'three';
import { shared } from '../core/ctx.js';
import { NOISE, NOISE_TEX, ATMOSPHERE, CLOUD_SHADOW, TERRAIN_LOOKUP, SHADOW } from '../shaders/common.js';
import { SKY_UNIFORMS, CLOUD_LOOKUP } from './sky.js';
import { makeWaveNormalTexture } from './water.js';

const STEP = 2.2;         // metres between ribbon rows (tuned for 10 km world)
const DEPTH = 1.35;       // deeper water column over the middle of the channel
const SPR_PUFF = 2;

export class River {
  constructor(terrain, meta, sky) {
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.streams = [];
    this.falls = [];
    this.pools = [];
    this.grids = [];
    this.near = 0;

    const ripple = makeWaveNormalTexture();
    const riverUniforms = {
      ...shared(...SKY_UNIFORMS, 'uTime', 'uHeightTex', 'uLightTex', 'uWorld', 'uNoiseTex', 'uWakeTex', 'uWake', 'uShadowTex', 'uShadowMat', 'uShadowOn'),
      uRipple: { value: ripple },
      uCloudTex: sky.cloudTex,
      uCloudOn: sky.cloudOn,
    };
    this.material = new THREE.ShaderMaterial({ uniforms: riverUniforms, vertexShader: RIVER_VERT, fragmentShader: RIVER_FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false });
    this.fallMat = new THREE.ShaderMaterial({
      uniforms: { ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uLightTex', 'uWorld') },
      vertexShader: FALL_VERT, fragmentShader: FALL_FRAG, side: THREE.DoubleSide, alphaToCoverage: true,
    });
    this.poolMat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS, 'uTime', 'uHeightTex', 'uLightTex', 'uWorld', 'uNoiseTex', 'uWakeTex', 'uWake', 'uShadowTex', 'uShadowMat', 'uShadowOn'),
        uRipple: { value: ripple },
        uCloudTex: sky.cloudTex,
        uCloudOn: sky.cloudOn,
      },
      vertexShader: POOL_VERT, fragmentShader: POOL_FRAG, transparent: true, depthWrite: false,
    });

    const defs = Array.isArray(meta.rivers) && meta.rivers.length
      ? meta.rivers
      : meta.river ? [{ id: 'main', name: 'River', kind: 'snowmelt', pool: null, cliffFall: true, points: meta.river }] : [];

    for (const def of defs) this._buildStream(def, terrain);

    // primary fall fallback so water.js uFallBase always receives a valid object
    this.fall = this.falls[0] || {
      top: new THREE.Vector3(1e6, 1e6, 1e6),
      base: new THREE.Vector3(1e6, 1e6, 1e6),
      dir: new THREE.Vector2(0, -1),
      T: 0, hw: 1, height: 0,
    };
    this.acc = new Float32Array(Math.max(2, this.falls.length * 2));
  }

  _buildStream(def, terrain) {
    const path = def.points;
    if (!path || path.length < 2) return;

    // ---- resample the path
    const rows = [];
    let s0 = 0, next = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      for (; next <= s0 + len; next += STEP) {
        const t = (next - s0) / len;
        rows.push({ x: a[0] + dx * t, z: a[1] + dz * t, hw: a[2] + (b[2] - a[2]) * t, tx: dx / len, tz: dz / len, s: next });
      }
      s0 += len;
    }
    if (rows.length < 2) return;

    // ---- plunge pool / emerald tarn at sky-waterfall impact point (slice past basin BEFORE computing river heights!)
    let startIdx = 0;
    let poolY = null;
    if (def.pool) {
      const [px, pz, pr] = def.pool;
      const bedCenter = terrain.heightAt(px, pz);
      let rimMin = Infinity;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const h = terrain.heightAt(px + Math.cos(a) * pr * 0.92, pz + Math.sin(a) * pr * 0.92);
        if (h < rimMin) rimMin = h;
      }
      for (let i = 0; i < rows.length; i++) {
        if (Math.hypot(rows[i].x - px, rows[i].z - pz) >= pr * 0.72) { startIdx = i; break; }
      }
      poolY = Math.min(Math.max(bedCenter + 3.2, rimMin - 0.15), Math.max(bedCenter + 5.4, rimMin + 0.35));
      const pg = new THREE.CircleGeometry(pr * 1.18, 64);
      pg.rotateX(-Math.PI / 2);
      const pm = new THREE.Mesh(pg, this.poolMat);
      pm.position.set(px, poolY, pz);
      pm.renderOrder = 12;
      this.group.add(pm);
      this.pools.push({ x: px, y: poolY, z: pz, r: pr * 1.08, mesh: pm });
    }

    // ---- sample bed and bank elevations from startIdx forward; only stop at a cliff brink or past submerged beach
    const count = rows.length - startIdx;
    const beds = new Float32Array(count);
    const bankMax = new Float32Array(count);
    const bankMin = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      const rw = rows[startIdx + k];
      beds[k] = terrain.heightAt(rw.x, rw.z);
      const bOff = rw.hw * 1.15;
      const bL = terrain.heightAt(rw.x - rw.tz * bOff, rw.z + rw.tx * bOff);
      const bR = terrain.heightAt(rw.x + rw.tz * bOff, rw.z - rw.tx * bOff);
      bankMax[k] = Math.max(bL, bR);
      bankMin[k] = Math.min(bL, bR);
    }

    let end = count, hitBrink = false;
    for (let k = 0; k < count; k++) {
      if (def.cliffFall && k > count * 0.45 && beds[k] > 18.0) {
        const drop1 = k > 0 ? beds[k - 1] - beds[k] : 0;
        const k4 = Math.min(count - 1, k + 4);
        const drop4 = k4 > k ? beds[k] - beds[k4] : 0;
        if (drop1 > 5.5 || drop4 > 16.0) { end = k; hitBrink = true; break; }
      }
      // For estuaries, keep extending past sandy banks into the shallow sea (+12 rows ~26 m)
      if (!def.cliffFall && k > 6 && bankMax[k] < -0.35) {
        end = Math.min(count, k + 12);
        break;
      }
    }

    const R = rows.slice(startIdx, startIdx + end);
    const n = R.length;
    if (n < 2) return;

    // Smooth, strictly non-increasing elevation tapering flush to sea level at beach estuaries
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!hitBrink && bankMax[i] <= 0.1) {
        raw[i] = 0.15;
        continue;
      }
      const seaT = hitBrink ? 1.0 : THREE.MathUtils.smoothstep(bankMax[i], 0.2, 5.0);
      let targetY = beds[i] + DEPTH * (0.28 + 0.72 * seaT);
      if (!hitBrink && bankMin[i] < 4.0 && bankMin[i] > 0.2) {
        targetY = Math.min(targetY, Math.max(beds[i] + 0.35, bankMin[i] - 0.12));
      }
      raw[i] = Math.max(targetY, 0.15);
    }
    const env = new Float32Array(n);
    env[n - 1] = raw[n - 1];
    for (let i = n - 2; i >= 0; i--) env[i] = Math.max(raw[i], env[i + 1]);
    for (let i = 0; i < n; i++) R[i].y = env[i];

    if (poolY !== null) {
      poolY = Math.max(R[0].y, poolY);
      const poolObj = this.pools[this.pools.length - 1];
      poolObj.y = poolY;
      poolObj.mesh.position.y = poolY;
      R[0].y = poolY;
      const blendN = Math.min(5, n);
      for (let i = 1; i < blendN; i++) {
        const t = i / blendN;
        const target = poolY * (1 - t) + R[i].y * t;
        R[i].y = Math.min(Math.max(target, beds[i] + 0.65), R[i - 1].y);
      }
    }

    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < n - 1; i++) {
        const seaT = hitBrink ? 1.0 : THREE.MathUtils.smoothstep(bankMax[i], 0.2, 5.0);
        const localSlope = Math.abs(beds[Math.min(n - 1, i + 2)] - beds[Math.max(0, i - 2)]) / (4.0 * STEP);
        const minClear = (localSlope > 0.18 ? 0.90 : 0.45) * (0.25 + 0.75 * seaT);
        const smoothed = (R[i - 1].y + R[i].y * 2 + R[i + 1].y) * 0.25;
        R[i].y = Math.max(beds[i] + minClear, smoothed, 0.15);
      }
      // Enforce strict forward non-increasing elevation after every smoothing pass
      for (let i = 1; i < n; i++) R[i].y = Math.min(R[i].y, R[i - 1].y);
    }
    for (let i = 0; i < n; i++) {
      const a = R[Math.max(i - 2, 0)], b = R[Math.min(i + 2, n - 1)];
      R[i].slope = Math.max(0, (a.y - b.y) / Math.max(b.s - a.s, 1e-3));
    }

    // ---- ribbon mesh (nestled inside carved channel, gently flaring at beach estuary mouths)
    const AC = 5;
    const widthMul = def.kind === 'snowmelt' ? 1.18 : 1.12;
    const pos = new Float32Array(n * AC * 3), flow = new Float32Array(n * AC * 4), dir = new Float32Array(n * AC * 2);
    for (let i = 0; i < n; i++) {
      const r = R[i];
      let w = r.hw * widthMul;
      if (!hitBrink && bankMax[i] < 2.2) {
        w *= 1.0 + 0.55 * (1.0 - THREE.MathUtils.clamp(bankMax[i] / 2.2, 0, 1));
      }
      for (let j = 0; j < AC; j++) {
        const u = (j / (AC - 1)) * 2 - 1, k = i * AC + j;
        pos[k * 3] = r.x - r.tz * u * w; pos[k * 3 + 1] = r.y; pos[k * 3 + 2] = r.z + r.tx * u * w;
        flow[k * 4] = u; flow[k * 4 + 1] = r.s; flow[k * 4 + 2] = r.slope; flow[k * 4 + 3] = w;
        dir[k * 2] = r.tx; dir[k * 2 + 1] = r.tz;
      }
    }
    const idx = [];
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < AC - 1; j++) {
      const a = i * AC + j, b = a + 1, c = a + AC, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 4));
    g.setAttribute('aDir', new THREE.BufferAttribute(dir, 2));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 12;
    this.group.add(mesh);
    this.streams.push({ id: def.id, name: def.name, rows: R, mesh });
    this._addGrid(R);

    // ---- cliff waterfall (only when the stream drops off a real cliff)
    const last = R[n - 1];
    if (hitBrink || (def.cliffFall && last.y > 5.0)) {
      const V0 = 5.5, G = 9.8;
      const top = new THREE.Vector3(last.x + last.tx * 1.2, last.y - 0.1, last.z + last.tz * 1.2);
      let T = 0;
      for (let t = 0; t < 14; t += 0.025) {
        const x = top.x + last.tx * V0 * t, z = top.z + last.tz * V0 * t, y = top.y - 0.5 * G * t * t;
        T = t;
        if (t > 0.3 && y < Math.max(terrain.heightAt(x, z), 0) + 0.2) break;
      }
      const dropH = 0.5 * G * T * T;
      if (dropH > 4.0) {
        const fall = {
          top, dir: new THREE.Vector2(last.tx, last.tz), T, hw: Math.max(last.hw, 4.5),
          base: new THREE.Vector3(top.x + last.tx * V0 * T, Math.max(top.y - dropH, 0), top.z + last.tz * V0 * T),
          height: dropH,
        };
        this.falls.push(fall);
        const FR = 52, FA = 7, layers = 3;
        const fpos = [], fa = [], fidx = [];
        for (let L = 0; L < layers; L++) {
          const off = (L - 1) * 1.0, wk = L === 1 ? 1.0 : 0.72, base0 = fpos.length / 3;
          for (let i = 0; i <= FR; i++) {
            const t = Math.pow(i / FR, 0.8) * T;
            const cx = top.x + last.tx * (V0 * t + off), cz = top.z + last.tz * (V0 * t + off), cy = top.y - 0.5 * G * t * t;
            const w = fall.hw * wk * (1.0 + 1.15 * (t / T));
            for (let j = 0; j < FA; j++) {
              const u = (j / (FA - 1)) * 2 - 1;
              const bow = (1 - u * u) * 0.7 * (t / T);
              fpos.push(cx - last.tz * u * w + last.tx * bow, cy, cz + last.tx * u * w + last.tz * bow);
              fa.push(u, t, t / T, L * 7.31);
            }
          }
          for (let i = 0; i < FR; i++) for (let j = 0; j < FA - 1; j++) {
            const a = base0 + i * FA + j, b = a + 1, c = a + FA, d = c + 1;
            fidx.push(a, b, c, b, d, c);
          }
        }
        const fg = new THREE.BufferGeometry();
        fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fpos), 3));
        fg.setAttribute('aFall', new THREE.BufferAttribute(new Float32Array(fa), 4));
        fg.setIndex(fidx);
        const fm = new THREE.Mesh(fg, this.fallMat);
        fm.frustumCulled = false;
        fm.renderOrder = 13;
        this.group.add(fm);
      }
    }
  }

  _addGrid(R) {
    const gc = 3.5;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const r of R) { x0 = Math.min(x0, r.x - 16); x1 = Math.max(x1, r.x + 16); z0 = Math.min(z0, r.z - 16); z1 = Math.max(z1, r.z + 16); }
    const gw = Math.ceil((x1 - x0) / gc), gh = Math.ceil((z1 - z0) / gc);
    const data = new Float32Array(gw * gh).fill(-Infinity);
    for (const r of R) {
      const rad = r.hw * 1.1, k = Math.ceil(rad / gc);
      const cx = Math.floor((r.x - x0) / gc), cz = Math.floor((r.z - z0) / gc);
      for (let dz = -k; dz <= k; dz++) for (let dx = -k; dx <= k; dx++) {
        const ix = cx + dx, iz = cz + dz;
        if (ix < 0 || iz < 0 || ix >= gw || iz >= gh) continue;
        const px = x0 + (ix + 0.5) * gc - r.x, pz = z0 + (iz + 0.5) * gc - r.z;
        if (px * px + pz * pz > rad * rad) continue;
        const o = iz * gw + ix;
        if (r.y > data[o]) data[o] = r.y;
      }
    }
    this.grids.push({ x0, z0, x1, z1, gc, gw, gh, data });
  }

  /** Water surface height at xz across all streams and plunge pools, or -Infinity away from water. */
  levelAt(x, z) {
    let best = -Infinity;
    for (const g of this.grids) {
      if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
      const ix = Math.floor((x - g.x0) / g.gc), iz = Math.floor((z - g.z0) / g.gc);
      if (ix < 0 || iz < 0 || ix >= g.gw || iz >= g.gh) continue;
      const v = g.data[iz * g.gw + ix];
      if (v > best) best = v;
    }
    for (const p of this.pools) {
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz <= p.r * p.r && p.y > best) best = p.y;
    }
    return best;
  }

  /** Mist at the foot of every waterfall and peeling off the falling sheets. */
  update(dt, sprites, camPos, sun) {
    let near = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const spawn = (idx, rate) => { this.acc[idx] += rate * dt; const n = this.acc[idx] | 0; this.acc[idx] -= n; return n; };

    for (let k = 0; k < this.falls.length; k++) {
      const f = this.falls[k];
      const d = camPos.distanceTo(f.base);
      near = Math.max(near, Math.max(0, 1 - d / 560));
      if (d > 1400) continue;
      for (let i = spawn(k * 2, 20); i > 0; i--) {
        const a = Math.random() * 6.283, r = Math.random() * f.hw * 1.6;
        sprites.spawn(f.base.x + Math.cos(a) * r, f.base.y + rnd(0.5, 4.5), f.base.z + Math.sin(a) * r,
          Math.cos(a) * rnd(1, 5) + f.dir.x * 2, rnd(1.5, 6.5), Math.sin(a) * rnd(1, 5) + f.dir.y * 2, {
            type: SPR_PUFF, r: 0.84 * sun[0], g: 0.90 * sun[1], b: 0.95 * sun[2], alpha: rnd(0.07, 0.16), size: rnd(4, 9), grow: rnd(14, 26), life: rnd(4, 8), drag: 0.9, grav: -0.25, add: 0.15,
          });
      }
      for (let i = spawn(k * 2 + 1, 14); i > 0; i--) {
        const t = rnd(0.35, 1) * f.T, u = rnd(-1, 1);
        const x = f.top.x + f.dir.x * 5.5 * t - f.dir.y * u * f.hw, z = f.top.z + f.dir.y * 5.5 * t + f.dir.x * u * f.hw, y = f.top.y - 4.9 * t * t;
        sprites.spawn(x, y, z, f.dir.x * 4 + rnd(-1.5, 1.5), -9.8 * t * 0.35, f.dir.y * 4 + rnd(-1.5, 1.5), {
          type: SPR_PUFF, r: 0.86 * sun[0], g: 0.91 * sun[1], b: 0.96 * sun[2], alpha: rnd(0.08, 0.18), size: rnd(1.5, 3.5), grow: rnd(6, 12), life: rnd(2, 4), drag: 1.2, grav: 1.5, add: 0.15,
        });
      }
    }
    this.near = near;
  }
}

// =========================================================================================
const VORONOI_CAUSTICS = /* glsl */`
float voronoiCaustic(vec2 p, float t){
  vec2 n = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++){
    for (int i = -1; i <= 1; i++){
      vec2 g = vec2(float(i), float(j));
      vec2 h = hash22(n + g);
      vec2 o = 0.5 + 0.44 * sin(t + 6.2831853 * h);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1){ d2 = d1; d1 = d; }
      else if (d < d2){ d2 = d; }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  return pow(saturate(1.0 - edge * 2.3), 4.0);
}
`;

const PEBBLE_BED = /* glsl */`
vec3 pebblePalette(float r){
  // Realistic varied river stones: warm ochre, cool slate, pale quartz, mossy green, dark basalt
  if (r < 0.22) return vec3(0.45, 0.35, 0.24);
  if (r < 0.44) return vec3(0.18, 0.24, 0.27);
  if (r < 0.64) return vec3(0.55, 0.52, 0.45);
  if (r < 0.82) return vec3(0.16, 0.25, 0.15);
  return vec3(0.09, 0.10, 0.12);
}

vec3 pebbleLayer(vec2 p, float scale){
  vec2 q = p * scale;
  vec2 n = floor(q), f = fract(q);
  float d1 = 8.0, d2 = 8.0;
  vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++){
    for (int i = -1; i <= 1; i++){
      vec2 g = vec2(float(i), float(j));
      vec2 h = hash22(n + g);
      vec2 o = 0.18 + 0.64 * h;
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1){ d2 = d1; d1 = d; id = n + g; }
      else if (d < d2){ d2 = d; }
    }
  }
  float r1 = sqrt(d1), r2 = sqrt(d2);
  float edge = r2 - r1;
  float h1 = hash12(id + 3.7);
  float h2 = hash12(id * 1.7 + 11.3);
  vec3 stoneCol = pebblePalette(h1) * (0.78 + 0.42 * h2);
  float dome = saturate(1.0 - r1 * 1.35);
  float crevice = smoothstep(0.02, 0.18, edge);
  vec3 gravel = vec3(0.14, 0.13, 0.11);
  vec3 col = mix(gravel, stoneCol * (0.68 + 0.44 * dome), crevice);
  return col * (0.45 + 0.55 * crevice);
}

vec3 pebbleBed(vec2 p, float camD){
  // Smooth far gravel average avoids aliasing/shimmer from altitude
  vec4 nz = ntex(p * 3.0);
  vec4 nz2 = ntex(p * 0.9 + 5.7);
  vec3 farCol = mix(vec3(0.14, 0.16, 0.15), vec3(0.36, 0.31, 0.25), nz.r)
              * mix(vec3(0.75, 0.85, 0.88), vec3(1.12, 1.04, 0.92), nz2.g)
              * (0.68 + 0.52 * nz.g);
  float nearW = 1.0 - smoothstep(140.0, 260.0, camD);
  if (nearW <= 0.005) return farCol;
  vec3 cobble = pebbleLayer(p, 1.9);
  vec3 gravel = pebbleLayer(p + 3.17, 4.4);
  vec3 detail = mix(cobble, gravel, 0.28 + 0.22 * nz2.r) * (0.86 + 0.28 * nz.b);
  return mix(farCol, detail, nearW);
}
`;

const TIERED_FLOW = /* glsl */`
const float FLOW_BASE = 1.0;
const float FLOW_RATIO = 1.55;
const float FLOW_INV_LOG = 2.2817769; // 1.0 / log(1.55)
const float FLOW_MAX_TIER = 8.0;      // 9 discrete tiers: 0..8

// Returns vec3(t0, t1, blend) for discrete speed-tier crossfading (prevents uTime * grad(speed) tearing)
vec3 flowTier(float speed){
  float tf = clamp(log(max(speed, FLOW_BASE) / FLOW_BASE) * FLOW_INV_LOG, 0.0, FLOW_MAX_TIER);
  float t0 = floor(tf);
  float t1 = min(t0 + 1.0, FLOW_MAX_TIER);
  return vec3(t0, t1, smoothstep(0.0, 1.0, fract(tf)));
}

vec2 tieredRippleSlope(sampler2D tex, vec2 f, vec2 scale, float rateMul, float phaseX, vec3 tr, float time){
  float v0 = FLOW_BASE * pow(FLOW_RATIO, tr.x) * rateMul;
  float v1 = FLOW_BASE * pow(FLOW_RATIO, tr.y) * rateMul;
  vec2 uv0 = f / scale + vec2(phaseX + tr.x * 0.37, -mod(time * v0, scale.y) / scale.y);
  vec2 uv1 = f / scale + vec2(phaseX + tr.y * 0.37 + 0.19, -mod(time * v1, scale.y) / scale.y);
  vec2 s0 = texture(tex, uv0).xy - 0.5;
  vec2 s1 = texture(tex, uv1).xy - 0.5;
  // Variance-preserving crossfade keeps ripple crispness constant across tier boundaries
  float vp = inversesqrt(tr.z * tr.z + (1.0 - tr.z) * (1.0 - tr.z));
  return mix(s0, s1, tr.z) * vp;
}

float tieredStreak(vec2 f, float chevron, vec3 tr, float time){
  float v0 = FLOW_BASE * pow(FLOW_RATIO, tr.x);
  float v1 = FLOW_BASE * pow(FLOW_RATIO, tr.y);
  float a0 = ntex(vec2(f.x * 1.25 + tr.x * 19.3, (f.y + chevron) * 0.20 - mod(time * v0 * 0.95, 256.0))).b;
  float b0 = ntex(vec2(f.x * 2.6 + 1.3 + tr.x * 31.7, f.y * 0.48 - mod(time * v0 * 1.75, 256.0)) + 0.4).a;
  float a1 = ntex(vec2(f.x * 1.25 + tr.y * 19.3, (f.y + chevron) * 0.20 - mod(time * v1 * 0.95, 256.0))).b;
  float b1 = ntex(vec2(f.x * 2.6 + 1.3 + tr.y * 31.7, f.y * 0.48 - mod(time * v1 * 1.75, 256.0)) + 0.4).a;
  float st0 = a0 * 0.62 + b0 * 0.38;
  float st1 = a1 * 0.62 + b1 * 0.38;
  float vp = mix(1.0, inversesqrt(tr.z * tr.z + (1.0 - tr.z) * (1.0 - tr.z)), 0.65);
  return saturate(0.5 + (mix(st0, st1, tr.z) - 0.5) * vp);
}

// Broad longitudinal flow ribbons so gentle AND steep rivers unmistakably rush downstream
float tieredFlowCurrent(vec2 f, float chevron, vec3 tr, float time){
  float v0 = FLOW_BASE * pow(FLOW_RATIO, tr.x);
  float v1 = FLOW_BASE * pow(FLOW_RATIO, tr.y);
  float c0a = ntex(vec2(f.x * 0.52 + tr.x * 11.3, (f.y + chevron) * 0.085 - mod(time * v0 * 1.85, 256.0))).r;
  float c0b = ntex(vec2(f.x * 1.15 + 3.7 + tr.x * 23.1, f.y * 0.17 - mod(time * v0 * 2.60, 256.0))).g;
  float c1a = ntex(vec2(f.x * 0.52 + tr.y * 11.3, (f.y + chevron) * 0.085 - mod(time * v1 * 1.85, 256.0))).r;
  float c1b = ntex(vec2(f.x * 1.15 + 3.7 + tr.y * 23.1, f.y * 0.17 - mod(time * v1 * 2.60, 256.0))).g;
  float f0 = c0a * 0.64 + c0b * 0.36;
  float f1 = c1a * 0.64 + c1b * 0.36;
  float vp = mix(1.0, inversesqrt(tr.z * tr.z + (1.0 - tr.z) * (1.0 - tr.z)), 0.60);
  return saturate(0.5 + (mix(f0, f1, tr.z) - 0.5) * vp);
}
`;

const RIVER_VERT = /* glsl */`
precision highp float;
attribute vec4 aFlow;   // across (-1..1), arc length, slope, half width
attribute vec2 aDir;
varying vec3 vWorld;
varying vec4 vFlow;
varying vec2 vDir;
uniform vec3 uCamPos;
void main(){
  vFlow = aFlow; vDir = aDir;
  vec3 p = position;
  float camD = distance(p, uCamPos);
  // Subtle lift only inland so sea-level estuaries stay flush with the ocean surface
  float inlandLift = smoothstep(0.6, 3.5, position.y);
  p.y += (clamp((camD - 180.0) * 0.0025, 0.0, 2.2) + 0.12 * smoothstep(0.08, 0.38, aFlow.z)) * inlandLift;
  p.xz -= vec2(-aDir.y, aDir.x) * aFlow.x * aFlow.w * 0.12 * smoothstep(200.0, 700.0, camD) * inlandLift;
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const RIVER_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec4 vFlow;
varying vec2 vDir;
uniform float uTime;
uniform sampler2D uRipple;
uniform sampler2D uWakeTex;
uniform vec4 uWake;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_SHADOW}
${CLOUD_LOOKUP}
${TERRAIN_LOOKUP}
${SHADOW}
${VORONOI_CAUSTICS}
${PEBBLE_BED}
${TIERED_FLOW}
void main(){
  vec3 P = vWorld;
  float bed = terrainH(P.xz);
  float depth = P.y - bed;
  float camD = distance(P, uCamPos);
  if (depth < -0.35 && camD < 160.0) discard;
  depth = max(depth, 0.0);
  float u = vFlow.x, s = vFlow.y, slope = vFlow.z, w = vFlow.w;
  vec3 V = normalize(uCamPos - P);
  // Natural directional flow for alpine snowmelt brooks & gentle valley streams (broad, elongated ripples)
  float speed = (2.6 + 12.0 * slope) * (1.0 - 0.35 * u * u);
  vec2 f = vec2(u * w, s);
  float chevron = abs(u) * 2.4;
  vec3 tr = flowTier(speed);
  float fineFade = 1.0 / (1.0 + camD * 0.006);
  vec2 rip = tieredRippleSlope(uRipple, f, vec2(18.0, 52.0), 1.15, 0.0, tr, uTime) * 0.78
           + tieredRippleSlope(uRipple, f, vec2(9.5, 28.0), 1.65, 0.37, tr, uTime) * (0.42 * fineFade);
  float cur = tieredFlowCurrent(f, chevron, tr, uTime);
  vec2 across = vec2(-vDir.y, vDir.x);
  vec2 nxz = (across * (rip.x + (cur - 0.5) * 0.28) + vDir * rip.y) * (0.19 + 0.95 * slope);
  vec3 N = normalize(vec3(nxz.x, 1.0, nxz.y));

  vec4 light = texture(uLightTex, worldUV(P.xz));
  float off = shoreDist(light.b);
  float sun = light.r * cloudShadow(P.xz, uTime) * riderShadow(P);
  vec4 nz = ntex((P.xz + N.xz * 0.6) * 3.0);
  // Varied multi-colored wet river pebbles transitioning smoothly to golden beach sand near coast
  vec3 bedCol = pebbleBed(P.xz + N.xz * (0.45 + 0.35 * min(depth, 1.8)), camD) * 0.85;
  float beachSand = smoothstep(3.2, 0.3, P.y) * (1.0 - smoothstep(0.25, 0.65, light.a));
  bedCol = mix(bedCol, vec3(0.46, 0.40, 0.28) * (0.85 + 0.30 * nz.g), beachSand * 0.72);
  vec3 absorb = exp(-depth * vec3(1.12, 0.42, 0.45));
  float caustFade = (1.0 - smoothstep(220.0, 420.0, camD)) * smoothstep(0.04, 0.25, depth) * exp(-depth * 0.40) * sun;
  float caust = caustFade > 0.005 ? voronoiCaustic(vec2(f.x * 0.24, f.y * 0.20 - uTime * 1.15) + N.xz * 0.9, uTime * 1.05) * caustFade : 0.0;
  vec3 lightIn = uSunColor * 0.30 * (0.25 + 0.75 * sun) + uAmbSky * 0.58;
  vec3 bedLit = bedCol * lightIn + mix(bedCol * 2.4, vec3(0.52, 0.96, 0.88), 0.48) * uSunColor * caust * 1.15;
  vec3 waterScatter = mix(vec3(0.042, 0.28, 0.26), vec3(0.010, 0.085, 0.13), smoothstep(0.4, 2.6, depth));
  vec3 body = bedLit * absorb + waterScatter * (1.0 - absorb * 0.88) * lightIn;
  float F = 0.03 + 0.97 * pow(1.0 - saturate(dot(N, V)), 4.8);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 sky = skyBase(R);
  vec4 cl = sampleClouds(R);
  sky = sky * (1.0 - cl.a) + cl.rgb;
  sky *= mix(0.76, 1.0, light.g);
  vec3 H = normalize(uSunDir + V);
  float ndh = saturate(dot(N, H));
  float spec = pow(ndh, 300.0) * 16.0 * sun;
  float farK = smoothstep(260.0, 950.0, camD);
  // Broad liquid sun-glint ribbons drifting downstream (remapped before multiplying)
  vec2 gUv1 = f * vec2(0.08, 0.045) + fract(vec2( 0.04, -0.22) * uTime);
  vec2 gUv2 = mat2( 0.866, -0.500, 0.500,  0.866) * (f * 0.11) + fract(vec2(-0.07, -0.18) * uTime) + 0.37;
  vec2 gUv3 = mat2( 0.707,  0.707, -0.707, 0.707) * (f * 0.15) + fract(vec2( 0.09, -0.27) * uTime) + 0.71;
  float g1 = smoothstep(0.32, 0.72, texture(uRipple, gUv1).b);
  float g2 = smoothstep(0.32, 0.72, texture(uRipple, gUv2).a);
  float g3 = smoothstep(0.32, 0.72, texture(uRipple, gUv3).b);
  float glint = smoothstep(0.24, 0.58, g1 * g2 * g3) * mix(0.22, 1.0, pow(ndh, 3.0)) * sun * (1.0 - farK * 0.70);
  vec3 col = mix(body, sky, clamp(F * mix(0.92, 0.78, farK) + 0.04, 0.0, 0.88))
           + uSunColor * (spec * 0.34 * (1.0 - farK * 0.65) + glint * 2.2);

  // Clear downstream current sheen + elongated translucent flow threads (visible even on gentle slopes)
  float rapids = smoothstep(0.07, 0.30, slope);
  float currentSheen = smoothstep(0.50, 0.84, cur) * (1.0 - abs(u) * 0.7) * (0.22 + 0.35 * rapids) * smoothstep(0.08, 0.35, depth);
  col += vec3(0.42, 0.78, 0.76) * lightIn * currentSheen * 0.55;
  float streak = tieredStreak(f, chevron, tr, uTime);
  float flowDepthMask = smoothstep(0.05, 0.24, depth);
  float flowThreads = smoothstep(0.68, 0.88, cur) * (0.28 + 0.55 * rapids) * smoothstep(0.08, 0.35, depth);
  float foam = smoothstep(0.76 - 0.30 * rapids, 0.92 - 0.24 * rapids, streak) * (0.26 + 0.74 * rapids) * mix(flowDepthMask, 1.0, rapids);
  foam = max(foam, flowThreads);
  float bankFoam = smoothstep(0.22, 0.02, depth) * smoothstep(0.62, 0.82, streak) * (0.25 + 0.55 * rapids) * step(camD, 220.0);
  foam = max(foam, bankFoam);
  // Subtle estuarine mixing sheen where freshwater river meets beach surf
  float estuaryAlpha = 1.0 - smoothstep(-3.0, 24.0, off);
  float estMix = smoothstep(-6.0, 2.0, off) * (1.0 - smoothstep(2.0, 14.0, off)) * smoothstep(0.56, 0.80, cur);
  foam = max(foam, estMix * 0.32) * estuaryAlpha;
  foam *= smoothstep(1.0, 0.50, abs(u));
  vec2 wuv = (P.xz - uWake.xy) * uWake.z + 0.5;
  if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0){
    vec4 wk = texture(uWakeTex, wuv);
    float ageN = clamp(-log(max(wk.a, 1e-4)) / 3.3, 0.0, 1.0);
    float cut = 0.24 + 0.62 * sqrt(ageN);
    foam = max(foam, smoothstep(cut, cut + 0.16, streak) * (1.0 - smoothstep(0.80, 1.0, ageN)) * step(0.003, wk.a));
  }
  vec3 foamCol = vec3(0.92, 0.96, 0.99) * (uSunColor * 0.30 * (0.28 + 0.72 * sun) + uAmbSky * 0.64);
  col = mix(col, foamCol, saturate(foam * 0.85));
  col = applyAtmosphere(col, P);
  // Soft cross-stream bank feathering + seamless shoreDist estuary dissolve into the ocean
  float edgeNoise = (nz.r - 0.5) * 0.22;
  float edgeAlpha = smoothstep(1.0, 0.56, abs(u) + edgeNoise);
  float shoreAlpha = off > -15.0 ? 1.0 : (camD < 180.0 ? smoothstep(-0.18, 0.36, P.y - bed) : smoothstep(-0.45, 0.15, P.y - bed));
  float waterAlpha = edgeAlpha * estuaryAlpha * shoreAlpha * mix(0.92, 0.78, smoothstep(0.45, 0.95, abs(u)));
  gl_FragColor = vec4(col, saturate(waterAlpha));
}
`;

// Calm reflective emerald tarn / plunge pool (blends Petalwake ripples with painted-valley-sunset's tarn style)
const POOL_VERT = /* glsl */`
precision highp float;
varying vec3 vWorld;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const POOL_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
uniform float uTime;
uniform sampler2D uRipple;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_SHADOW}
${CLOUD_LOOKUP}
${TERRAIN_LOOKUP}
${SHADOW}
${VORONOI_CAUSTICS}
${PEBBLE_BED}
void main(){
  vec3 P = vWorld;
  float depth = P.y - terrainH(P.xz);
  if (depth <= 0.0) discard;
  vec3 V = normalize(uCamPos - P);
  float dist = distance(P, uCamPos);
  vec2 r1 = texture(uRipple, P.xz / 42.0 + vec2(uTime * 0.014, -uTime * 0.009)).xy - 0.5;
  vec2 r2 = texture(uRipple, P.xz.yx / 19.0 + vec2(-uTime * 0.019, uTime * 0.016)).xy - 0.5;
  vec2 rip = (r1 + r2 * 0.5) * 0.06 * smoothstep(0.0, 0.6, depth) / (1.0 + dist * 0.008);
  vec3 N = normalize(vec3(rip.x, 1.0, rip.y));
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 sky = skyBase(normalize(R + vec3(0.0, 0.22, 0.0)));
  vec4 cl = sampleClouds(R);
  sky = sky * (1.0 - cl.a) + cl.rgb;
  vec4 light = texture(uLightTex, worldUV(P.xz));
  float sun = light.r * cloudShadow(P.xz, uTime) * riderShadow(P);
  vec3 lightIn = uSunColor * 0.30 * (0.25 + 0.75 * sun) + uAmbSky * 0.65;
  float caustFade = (1.0 - smoothstep(240.0, 460.0, dist)) * smoothstep(0.06, 0.38, depth) * exp(-depth * 0.36) * sun;
  float caust = caustFade > 0.005 ? voronoiCaustic(P.xz * 0.22 + N.xz * 1.1, uTime * 0.85) * caustFade : 0.0;
  vec3 bedCol = pebbleBed(P.xz + N.xz * 0.9, dist) * 0.9;
  vec3 bedBase = mix(bedCol, vec3(0.02, 0.11, 0.14), smoothstep(0.25, 3.2, depth));
  vec3 bed = bedBase * lightIn + mix(bedBase * 2.2, vec3(0.45, 0.96, 0.88), 0.52) * uSunColor * caust * 1.25;
  float fres = 0.05 + 0.95 * pow(1.0 - saturate(dot(N, V)), 4.6);
  vec3 col = mix(bed, sky, clamp(fres * 1.04 + 0.10, 0.0, 0.90));
  vec3 H = normalize(uSunDir + V);
  float ndh = saturate(dot(N, H));
  vec2 pUv1 = P.xz * 0.06 + fract(vec2( 0.022, -0.016) * uTime);
  vec2 pUv2 = mat2( 0.866, -0.500, 0.500,  0.866) * (P.xz * 0.09) + fract(vec2(-0.019,  0.024) * uTime) + 0.37;
  vec2 pUv3 = mat2( 0.707,  0.707, -0.707, 0.707) * (P.xz * 0.13) + fract(vec2( 0.015,  0.021) * uTime) + 0.71;
  float p1 = smoothstep(0.32, 0.72, texture(uRipple, pUv1).b);
  float p2 = smoothstep(0.32, 0.72, texture(uRipple, pUv2).a);
  float p3 = smoothstep(0.32, 0.72, texture(uRipple, pUv3).b);
  float pGlint = smoothstep(0.24, 0.58, p1 * p2 * p3) * mix(0.20, 1.0, pow(ndh, 3.5)) * sun * smoothstep(0.08, 0.45, depth) * (1.0 - smoothstep(220.0, 560.0, dist));
  col += uSunColor * (pow(ndh, 380.0) * 1.6 * sun + pGlint * 2.2);
  // soft wet-pebble rim where tarn meets basin shore (blends naturally into terrain.js bankW)
  col = mix(vec3(0.08, 0.11, 0.10) * lightIn, col, smoothstep(0.06, 0.55, depth));
  float alpha = smoothstep(0.0, 0.72, depth);
  col = applyAtmosphere(col, P);
  gl_FragColor = vec4(col, alpha);
}
`;

const FALL_VERT = /* glsl */`
precision highp float;
attribute vec4 aFall;   // across, fall time, fraction, layer seed
varying vec4 vFall;
varying vec3 vWorld;
void main(){
  vFall = aFall; vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const FALL_FRAG = /* glsl */`
precision highp float;
varying vec4 vFall;
varying vec3 vWorld;
uniform float uTime;
uniform sampler2D uLightTex;
uniform vec4 uWorld;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  float u = vFall.x, t = vFall.y, k = clamp(vFall.z, 0.0, 1.0), seed = vFall.w;
  float a = (t - uTime) * 0.55;
  float strands = ntex(vec2((u + seed) * 28.0, a * 256.0 * 0.075)).r * 0.55 + ntex(vec2((u + seed) * 68.0 + 9.0, a * 256.0 * 0.15)).g * 0.45;
  float clumps = ntex(vec2((u + seed) * 20.0 + 3.0, a * 256.0 * 0.05)).b;
  float body = mix(1.0, 0.74, smoothstep(0.05, 0.7, k));
  float cut = mix(-0.05, 0.42, smoothstep(0.0, 0.85, k)) - (clumps - 0.5) * 0.35;
  float alpha = smoothstep(cut, cut + 0.22, strands) * body + (1.0 - smoothstep(0.0, 0.06, k)) * 0.9;
  alpha *= pow(max(1.0 - u * u, 0.0), mix(0.35, 0.9, k));
  alpha *= 1.0 - smoothstep(0.90, 1.0, k) * 0.6;
  if (alpha < 0.02) discard;
  float sun = texture(uLightTex, vWorld.xz * uWorld.y + 0.5).r;
  vec3 white = vec3(0.90, 0.95, 0.99) * (uSunColor * 0.30 * (0.3 + 0.7 * sun) + uAmbSky * 0.72);
  vec3 glass = vec3(0.28, 0.58, 0.56) * (uSunColor * 0.2 * sun + uAmbSky * 0.6);
  vec3 col = mix(glass, white, smoothstep(0.0, 0.10, k) * (0.6 + 0.4 * strands));
  col = applyAtmosphere(col, vWorld);
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;
