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
const DEPTH = 0.75;       // water depth over the middle of the channel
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

    // ---- sample bed elevations from startIdx forward; only stop at a true sheer cliff brink or sea entry
    const beds = new Float32Array(rows.length - startIdx);
    for (let i = startIdx; i < rows.length; i++) beds[i - startIdx] = terrain.heightAt(rows[i].x, rows[i].z);

    let end = beds.length, hitBrink = false;
    for (let k = 0; k < beds.length; k++) {
      if (k > 4 && beds[k] < -1.8) { end = k; break; }
      if (def.cliffFall && k > beds.length * 0.45 && beds[k] > 18.0) {
        const drop1 = k > 0 ? beds[k - 1] - beds[k] : 0;
        const k4 = Math.min(beds.length - 1, k + 4);
        const drop4 = k4 > k ? beds[k] - beds[k4] : 0;
        if (drop1 > 5.5 || drop4 > 16.0) { end = k; hitBrink = true; break; }
      }
    }

    const R = rows.slice(startIdx, startIdx + end);
    const n = R.length;
    if (n < 2) return;

    // Initialize heights strictly above the bed so NO snowmelt creek or river is ever buried underground
    for (let i = 0; i < n; i++) R[i].y = Math.max(beds[i] + DEPTH, 0.12);
    if (poolY !== null) R[0].y = Math.max(poolY, beds[0] + 0.55);

    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < n - 1; i++) {
        const localSlope = Math.abs(beds[Math.min(n - 1, i + 2)] - beds[Math.max(0, i - 2)]) / (4.0 * STEP);
        const minClear = localSlope > 0.18 ? 0.72 : 0.46;
        const smoothed = (R[i - 1].y + R[i].y * 2 + R[i + 1].y) * 0.25;
        R[i].y = Math.max(beds[i] + minClear, smoothed, 0.10);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = R[Math.max(i - 2, 0)], b = R[Math.min(i + 2, n - 1)];
      R[i].slope = Math.max(0, (a.y - b.y) / Math.max(b.s - a.s, 1e-3));
    }

    // ---- ribbon mesh (nestled cleanly inside the carved wet-pebble channel)
    const AC = 5;
    const widthMul = def.kind === 'snowmelt' ? 1.18 : 1.12;
    const pos = new Float32Array(n * AC * 3), flow = new Float32Array(n * AC * 4), dir = new Float32Array(n * AC * 2);
    for (let i = 0; i < n; i++) {
      const r = R[i], w = r.hw * widthMul;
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
  // Subtle lift only enough to avoid z-fighting on steep slopes & distant mip levels (never hover like tape)
  p.y += clamp((camD - 180.0) * 0.0025, 0.0, 2.2) + 0.12 * smoothstep(0.08, 0.38, aFlow.z);
  p.xz -= vec2(-aDir.y, aDir.x) * aFlow.x * aFlow.w * 0.12 * smoothstep(200.0, 700.0, camD);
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
void main(){
  vec3 P = vWorld;
  float bed = terrainH(P.xz);
  float depth = P.y - bed;
  float camD = distance(P, uCamPos);
  if (depth < -0.35 && camD < 160.0) discard;
  depth = max(depth, 0.0);
  float u = vFlow.x, s = vFlow.y, slope = vFlow.z, w = vFlow.w;
  vec3 V = normalize(uCamPos - P);
  // Natural directional flow for alpine snowmelt brooks & gentle valley streams
  float speed = (2.2 + 12.0 * slope) * (1.0 - 0.35 * u * u);
  vec2 f = vec2(u * w, s);
  vec4 r1 = texture(uRipple, f / vec2(5.6, 10.5) + vec2(0.0, -uTime * speed / 10.5));
  vec4 r2 = texture(uRipple, f / vec2(2.4, 4.2) + vec2(0.37, -uTime * speed * 1.4 / 4.2));
  vec2 rip = (r1.xy - 0.5) * 0.72 + (r2.xy - 0.5) * 0.58;
  vec2 across = vec2(-vDir.y, vDir.x);
  vec2 nxz = (across * rip.x + vDir * rip.y) * (0.28 + 1.45 * slope);
  vec3 N = normalize(vec3(nxz.x, 1.0, nxz.y));

  vec4 light = texture(uLightTex, worldUV(P.xz));
  float sun = light.r * cloudShadow(P.xz, uTime) * riderShadow(P);
  vec4 nz = ntex((P.xz + N.xz * 0.6) * 3.0);
  // Dark wet pebble riverbed matches terrain.js bankW so the river melts into its carved channel
  vec3 bedCol = mix(vec3(0.09, 0.12, 0.11), vec3(0.22, 0.24, 0.21), nz.r) * (0.65 + 0.55 * nz.g);
  vec3 absorb = exp(-max(depth, 0.0) * vec3(1.85, 0.78, 0.82));
  vec3 lightIn = uSunColor * 0.30 * (0.25 + 0.75 * sun) + uAmbSky * 0.58;
  vec3 body = bedCol * absorb * lightIn + vec3(0.020, 0.105, 0.115) * (1.0 - absorb.g) * lightIn;
  float F = 0.04 + 0.96 * pow(1.0 - saturate(dot(N, V)), 4.6);
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 sky = skyBase(R);
  vec4 cl = sampleClouds(R);
  sky = sky * (1.0 - cl.a) + cl.rgb;
  // Soften sky reflection only by baked ambient occlusion (no artificial dark olive border!)
  sky *= mix(0.76, 1.0, light.g);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(saturate(dot(N, H)), 300.0) * 20.0 * sun;
  float farK = smoothstep(260.0, 950.0, camD);
  vec3 col = mix(body, sky, clamp(F * mix(0.95, 0.82, farK) + 0.08, 0.0, 0.92)) + uSunColor * spec * 0.36 * (1.0 - farK * 0.65);

  // Broken moving current strands & aerated whitewater ONLY where the stream actually rushes steeply
  float chevron = abs(u) * 2.2;
  float streak1 = ntex(vec2(f.x * 2.9, (f.y + chevron) * 0.55 - uTime * speed * 0.65)).b;
  float streak2 = ntex(vec2(f.x * 6.0 + 1.3, f.y * 1.55 - uTime * speed * 1.48) + 0.4).a;
  float streak = streak1 * 0.58 + streak2 * 0.42;
  float rapids = smoothstep(0.09, 0.34, slope);
  float foam = smoothstep(0.78 - 0.30 * rapids, 0.93 - 0.24 * rapids, streak) * (0.22 + 0.78 * rapids);
  float bankFoam = smoothstep(0.22, 0.02, depth) * smoothstep(0.62, 0.82, streak) * (0.25 + 0.55 * rapids) * step(camD, 220.0);
  foam = max(foam, bankFoam);
  // Soft translucent sheen along shallow edges instead of opaque white tape
  foam *= smoothstep(1.0, 0.55, abs(u));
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
  // Soft cross-stream bank feathering + smooth sea-estuary blend so every river melts into its surroundings!
  float edgeNoise = (nz.r - 0.5) * 0.22;
  float edgeAlpha = smoothstep(1.0, 0.58, abs(u) + edgeNoise);
  float estuaryAlpha = smoothstep(-1.1, 0.45, bed);
  float shoreAlpha = camD < 180.0 ? smoothstep(-0.18, 0.36, P.y - bed) : smoothstep(-0.45, 0.15, P.y - bed);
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
void main(){
  vec3 P = vWorld;
  float depth = P.y - terrainH(P.xz);
  if (depth <= 0.0) discard;
  vec3 V = normalize(uCamPos - P);
  float dist = distance(P, uCamPos);
  vec2 r1 = texture(uRipple, P.xz / 14.0 + vec2(uTime * 0.018, -uTime * 0.012)).xy - 0.5;
  vec2 r2 = texture(uRipple, P.xz.yx / 5.2 + vec2(-uTime * 0.025, uTime * 0.021)).xy - 0.5;
  vec2 rip = (r1 + r2 * 0.6) * 0.06 * smoothstep(0.0, 0.6, depth) / (1.0 + dist * 0.008);
  vec3 N = normalize(vec3(rip.x, 1.0, rip.y));
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 sky = skyBase(normalize(R + vec3(0.0, 0.22, 0.0)));
  vec4 cl = sampleClouds(R);
  sky = sky * (1.0 - cl.a) + cl.rgb;
  vec4 light = texture(uLightTex, worldUV(P.xz));
  float sun = light.r * cloudShadow(P.xz, uTime) * riderShadow(P);
  vec3 lightIn = uSunColor * 0.30 * (0.25 + 0.75 * sun) + uAmbSky * 0.65;
  vec3 bed = mix(vec3(0.10, 0.26, 0.22), vec3(0.02, 0.10, 0.13), smoothstep(0.0, 3.2, depth)) * lightIn;
  float fres = 0.06 + 0.94 * pow(1.0 - saturate(dot(N, V)), 4.5);
  vec3 col = mix(bed, sky, clamp(fres * 1.08 + 0.14, 0.0, 0.92));
  vec3 H = normalize(uSunDir + V);
  col += uSunColor * pow(saturate(dot(N, H)), 380.0) * 1.8 * sun;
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
  float strands = ntex(vec2((u + seed) * 60.0, a * 256.0 * 0.11)).r * 0.55 + ntex(vec2((u + seed) * 150.0 + 9.0, a * 256.0 * 0.23)).g * 0.45;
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
