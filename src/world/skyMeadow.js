// High-density brushstroke Bezier grass & petaled wildflowers for ALL 14 floating sky islands.
// Mirrors src/world/meadow.js 1-to-1 so floating-island meadows share the exact same
// painted-valley-sunset brushwork (uStrokesTex + meadowGreen), Bezier wind/wake blades, golden
// seed stalks, backlit translucency, and continuous multi-species petaled wildflower field.
import * as THREE from 'three';
import { shared } from '../core/ctx.js';
import { NOISE, NOISE_TEX, ATMOSPHERE, CLOUD_SHADOW, MEADOW, WIND, SHADOW } from '../shaders/common.js';
import { SKY_UNIFORMS } from './sky.js';
import { QUALITY } from './meadow.js';

const SHARED = [...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uStrokesTex', 'uWakeTex', 'uWake', 'uWind', 'uShadowTex', 'uShadowMat', 'uShadowOn'];
const TEX_S = 128;
const COV_G = 32;
const FLOWER_N0 = 42, FLOWER_D0 = 14, FLOWER_END = 180;

const smooth01 = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-6)));
  return t * t * (3 - 2 * t);
};

// Deterministic 2D value noise for organic wildflower drift distribution on floating islands
function hash2(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise2(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, z, seed) {
  return (vnoise2(x, z, seed) * 0.5 + vnoise2(x * 2.03, z * 2.03, seed + 17) * 0.3 + vnoise2(x * 4.07, z * 4.07, seed + 41) * 0.2);
}

/**
 * Bake one floating island's top-surface height, grass cover, flower density, and Voronoi species
 * ordinal from its actual glTF mesh geometry into a 128x128 HalfFloat RGBA DataTexture:
 *   R = local height ly (offset from meta.pos[1], metres)
 *   G = grass cover (0..1, masked out on flagstone plaza, sky lake, spillway & steep rims)
 *   B = flower density (0..1)
 *   A = species ordinal (0..1, matching MEADOW flowerPetal palette)
 */
export function bakeIslandSurfaceTex(meta, meshGeo) {
  const S = TEX_S;
  const spanX = meta.grid.spanX;
  const spanZ = meta.grid.spanZ;
  const cx = meta.pos[0], cy = meta.pos[1], cz = meta.pos[2];
  const lk = meta.lake || null;

  const hBuf = new Float32Array(S * S).fill(-9999);
  const pBuf = new Float32Array(S * S);
  const wBuf = new Float32Array(S * S);
  const gBuf = new Float32Array(S * S);
  const valid = new Uint8Array(S * S);

  if (meshGeo && meshGeo.attributes.position) {
    const pos = meshGeo.attributes.position;
    const col = meshGeo.attributes.color;
    const idx = meshGeo.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    const inv2X = 0.5 / spanX, inv2Z = 0.5 / spanZ;

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
      const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
      const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);

      // Upward-facing top-plateau triangles only (normal.y > 0.45)
      const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
      const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-6 || ny / nl <= 0.45) continue;

      const u0 = (x0 * inv2X + 0.5) * S - 0.5, v0 = (z0 * inv2Z + 0.5) * S - 0.5;
      const u1 = (x1 * inv2X + 0.5) * S - 0.5, v1 = (z1 * inv2Z + 0.5) * S - 0.5;
      const u2 = (x2 * inv2X + 0.5) * S - 0.5, v2 = (z2 * inv2Z + 0.5) * S - 0.5;

      const minX = Math.max(0, Math.floor(Math.min(u0, u1, u2)));
      const maxX = Math.min(S - 1, Math.ceil(Math.max(u0, u1, u2)));
      const minZ = Math.max(0, Math.floor(Math.min(v0, v1, v2)));
      const maxZ = Math.min(S - 1, Math.ceil(Math.max(v0, v1, v2)));

      const denom = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2);
      if (Math.abs(denom) < 1e-6) continue;
      const invD = 1 / denom;

      const pl0 = col ? col.getY(i0) : 0, pl1 = col ? col.getY(i1) : 0, pl2 = col ? col.getY(i2) : 0;
      const wt0 = col ? col.getZ(i0) : 0, wt1 = col ? col.getZ(i1) : 0, wt2 = col ? col.getZ(i2) : 0;
      const gr0 = col ? col.getW(i0) : 1, gr1 = col ? col.getW(i1) : 1, gr2 = col ? col.getW(i2) : 1;

      for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
          const w0 = ((v1 - v2) * (gx - u2) + (u2 - u1) * (gz - v2)) * invD;
          const w1 = ((v2 - v0) * (gx - u2) + (u0 - u2) * (gz - v2)) * invD;
          const w2 = 1 - w0 - w1;
          if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
          const y = w0 * y0 + w1 * y1 + w2 * y2;
          const k = gz * S + gx;
          if (y > hBuf[k]) {
            hBuf[k] = y;
            pBuf[k] = w0 * pl0 + w1 * pl1 + w2 * pl2;
            wBuf[k] = w0 * wt0 + w1 * wt1 + w2 * wt2;
            gBuf[k] = w0 * gr0 + w1 * gr1 + w2 * gr2;
            valid[k] = 1;
          }
        }
      }
    }
  }

  // Dilate valid height outward by 2 texels into empty border cells (keep G=0, B=0)
  // so bilinear filtering near cliff rims never dips blade roots downward.
  const hOut = new Float32Array(hBuf);
  const vSrc = new Uint8Array(valid);
  for (let pass = 0; pass < 2; pass++) {
    const vNext = new Uint8Array(vSrc);
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
      const k = z * S + x;
      if (vSrc[k]) continue;
      let sum = 0, cnt = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nx >= S || nz < 0 || nz >= S) continue;
        const nk = nz * S + nx;
        if (vSrc[nk]) { sum += hOut[nk]; cnt++; }
      }
      if (cnt > 0) { hOut[k] = sum / cnt; vNext[k] = 1; }
    }
    vSrc.set(vNext);
  }

  // Encode into RGBA HalfFloat DataTexture + build 32x32 max-pooled cover masks
  const data = new Uint16Array(S * S * 4);
  const coverGrass = new Uint8Array(COV_G * COV_G);
  const coverFlower = new Uint8Array(COV_G * COV_G);
  const seed = ((meta.rx * 13 + meta.rz * 7) | 0) + 91;
  const block = S / COV_G;

  for (let gz = 0; gz < S; gz++) {
    const lz = ((gz + 0.5) / S * 2 - 1) * spanZ;
    const wz = cz + lz;
    for (let gx = 0; gx < S; gx++) {
      const lx = ((gx + 0.5) / S * 2 - 1) * spanX;
      const wx = cx + lx;
      const k = gz * S + gx;

      let cover = 0, fdens = 0, species = 0.25;
      if (valid[k]) {
        const plW = pBuf[k], wtW = wBuf[k], grW = gBuf[k];
        cover = grW * (1 - smooth01(0.15, 0.55, plW)) * (1 - smooth01(0.15, 0.55, wtW));
        if (lk) {
          const ld = Math.hypot((wx - lk.x) / lk.rx, (wz - lk.z) / lk.rz);
          if (ld < 1.02) cover = 0;
        }
        if (cover > 0.01) {
          const dN = fbm2(wx / 58.0 + 3.1, wz / 58.0 - 1.7, seed);
          fdens = Math.min(1, cover * (0.22 + 0.78 * smooth01(0.24, 0.76, dN)));
          // Warped Voronoi-like species drift matching MEADOW palette (pink / white / lilac / gold / rare poppy)
          const sx = wx / 68.0 + fbm2(wx / 90.0, wz / 90.0, seed + 5) * 1.4;
          const sz = wz / 68.0 + fbm2(wx / 90.0 + 5.2, wz / 90.0 - 2.3, seed + 11) * 1.4;
          const cxi = Math.floor(sx), czi = Math.floor(sz);
          let best = 1e9, pick = 0.25;
          for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
            const tx = cxi + ox, tz = czi + oz;
            const px = tx + 0.15 + 0.7 * hash2(tx, tz, seed + 31);
            const pz = tz + 0.15 + 0.7 * hash2(tx, tz, seed + 53);
            const dd = (sx - px) * (sx - px) + (sz - pz) * (sz - pz);
            if (dd < best) { best = dd; pick = hash2(tx, tz, seed + 79); }
          }
          // Bias toward Xianxia peach-pink, pear-white, mist-lilac & gold (keep poppy rare)
          species = pick < 0.36 ? 0.22 : pick < 0.58 ? 0.51 : pick < 0.78 ? 0.69 : pick < 0.93 ? 0.84 : 0.95;
        }
      }

      const ly = vSrc[k] ? hOut[k] : 0;
      const o = k * 4;
      data[o] = THREE.DataUtils.toHalfFloat(ly);
      data[o + 1] = THREE.DataUtils.toHalfFloat(cover);
      data[o + 2] = THREE.DataUtils.toHalfFloat(fdens);
      data[o + 3] = THREE.DataUtils.toHalfFloat(species);

      const cg = ((gz / block) | 0) * COV_G + ((gx / block) | 0);
      const gByte = (cover * 255) | 0;
      const fByte = (fdens * 255) | 0;
      if (gByte > coverGrass[cg]) coverGrass[cg] = gByte;
      if (fByte > coverFlower[cg]) coverFlower[cg] = fByte;
    }
  }

  const topTex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
  topTex.minFilter = THREE.LinearFilter;
  topTex.magFilter = THREE.LinearFilter;
  topTex.wrapS = THREE.ClampToEdgeWrapping;
  topTex.wrapT = THREE.ClampToEdgeWrapping;
  topTex.flipY = false;
  topTex.generateMipmaps = false;
  topTex.needsUpdate = true;

  return { topTex, coverGrass, coverFlower, coverG: COV_G, spanX, spanZ };
}

// ----------------------------------------------------------------------------------------
// Mirror src/world/meadow.js shell definitions & geometries 1-to-1
// ----------------------------------------------------------------------------------------
function grassShells(q) {
  return [
    { cell: 7, per: 176 * q, segs: 5, width: 0.025, height: 0.58, fade: [-1, 0, 11, 16], lean: 1.0, root: 1.0, order: 267 },
    { cell: 15, per: 42 * q, segs: 3, width: 0.056, height: 0.62, fade: [10, 15, 40, 52], lean: 1.0, root: 0.72, order: 267 },
    { cell: 34, per: 6.2 * q, segs: 2, width: 0.165, height: 0.68, fade: [38, 50, 118, 150], lean: 0.9, root: 0.30, order: 266 },
  ];
}
function flowerShells(q) {
  const frac = [1, 0.38, 0.12], cell = [11, 22, 46], lod = [0, 1, 2];
  const at = (f) => FLOWER_D0 * Math.pow(1 / f, 2 / 3);
  return frac.map((f, i) => ({
    cell: cell[i], per: FLOWER_N0 * q * f, lod: lod[i], n0: FLOWER_N0 * q,
    near: i ? at(frac[i]) * 0.85 : -2,
    full: i ? at(frac[i]) : -1,
    far: i < frac.length - 1 ? at(frac[i + 1]) : FLOWER_END,
    order: 268,
  }));
}

function bladeGeometry(segs) {
  const pos = [], idx = [];
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    pos.push(-1, t, 0, 1, t, 0);
  }
  pos.push(0, 1, 0);
  for (let i = 0; i < segs - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const a = (segs - 1) * 2;
  idx.push(a, a + 1, a + 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

function flowerGeometry(lod) {
  const pos = [], idx = [];
  if (lod < 1) {
    const S = 4;
    for (let i = 0; i <= S; i++) pos.push(-1, i / S, 0, 1, i / S, 0);
    for (let i = 0; i < S; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const base = pos.length / 3;
  const R = lod === 0 ? 10 : lod === 1 ? 6 : 4;
  pos.push(0, 0, 1);
  for (let i = 0; i < R; i++) { const a = (i / R) * Math.PI * 2; pos.push(Math.cos(a), Math.sin(a), 1); }
  for (let i = 0; i < R; i++) idx.push(base, base + 1 + i, base + 1 + ((i + 1) % R));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

// ----------------------------------------------------------------------------------------
// Shaders (exact same painted-valley-sunset grass & flower shading as src/world/meadow.js)
// ----------------------------------------------------------------------------------------
const PLACE = /* glsl */`
uniform vec4 uCell;     // origin.xz, cell size, seed
uniform vec4 uFade;     // in0, in1, out0, out1
uniform float uGridN;
uniform sampler2D uSkyTopTex;
uniform vec4 uSkyRect;  // cx, cz, 0.5/spanX, 0.5/spanZ
uniform float uSkyDeckY;
vec2 skyUV(vec2 xz){ return (xz - uSkyRect.xy) * uSkyRect.zw + 0.5; }
vec2 placeInstance(out vec4 rnd){
  float id = float(gl_InstanceID);
  vec2 g = vec2(mod(id, uGridN), floor(id / uGridN));
  rnd = hash42(g * 1.37 + uCell.w * vec2(17.13, 91.71) + 3.1);
  vec4 r2 = hash42(g.yx * 2.11 + uCell.w * vec2(5.3, 47.9) + 11.7);
  return uCell.xy + (g + r2.xy) / uGridN * uCell.z;
}
float lodFade(float d){
  return smoothstep(uFade.x, uFade.y, d) * (1.0 - smoothstep(uFade.z, uFade.w, d));
}
`;

const SKY_GRASS_VERT = /* glsl */`
precision highp float;
uniform float uTime;
uniform vec2 uBlade;    // width, height
uniform float uLeanK;
uniform sampler2D uStrokesTex;
uniform vec3 uCamPos;
${NOISE}
${NOISE_TEX}
${WIND}
${MEADOW}
${PLACE}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;     // t, random/stalk, gust, 1.0
varying vec3 vTint;
varying vec2 vAux;      // ao, wake pressure

void main(){
  vec4 rnd;
  vec2 xz = placeInstance(rnd);
  vec2 uv = skyUV(xz);
  if (uv.x < 0.008 || uv.x > 0.992 || uv.y < 0.008 || uv.y > 0.992){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 top = textureLod(uSkyTopTex, uv, 0.0);
  float cover = top.g;
  if (cover <= 0.02){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float y = uSkyDeckY + top.r;
  vec3 root = vec3(xz.x, y, xz.y);
  float d = distance(root, uCamPos);
  float keep = step(rnd.z, cover * 1.35) * smoothstep(0.02, 0.42, cover);
  float fade = lodFade(d) * keep;
  if (fade <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  // clumps & painted-valley brushstroke patches (exact same 3 scales as src/world/meadow.js)
  vec4 cl = hash42(floor(xz / 0.75));
  float patchT = (textureLod(uStrokesTex, xz.yx / 27.0 + 0.37, 0.0).r - 0.5) * 0.7 + (textureLod(uStrokesTex, xz / 95.0 + 0.11, 0.0).r - 0.5) * 0.9;
  float dab = (textureLod(uStrokesTex, xz / 6.0, 0.0).r - 0.5) * 0.5 + patchT;
  bool stalk = rnd.w > 0.945;
  float hgt = uBlade.y * mix(0.55, 1.32, rnd.w) * mix(0.75, 1.25, cl.x) * (0.58 + 0.42 * cover);
  hgt *= mix(1.30, 0.80, clamp(0.5 + patchT * 1.4, 0.0, 1.0));
  if (stalk) hgt *= 1.42;
  hgt *= 1.0 - 0.18 * top.b;
  float wid = uBlade.x * mix(0.72, 1.28, rnd.x) * (stalk ? 0.62 : 1.0);

  // ---- wind + wake
  float gust = windGust(xz, uTime);
  vec2 wdir = uWind.xy;
  float ang = (rnd.y * 0.55 + cl.y) * 6.2831853;
  vec2 rdir = vec2(cos(ang), sin(ang));
  float flutter = sin(uTime * (3.4 + rnd.x * 3.1) + rnd.y * 6.2831) * (0.035 + 0.11 * gust);
  vec2 lean = rdir * (0.16 + 0.26 * cl.z) + wdir * (0.10 + 0.82 * gust) * uWind.z * uLeanK + vec2(-wdir.y, wdir.x) * flutter;
  vec4 wk = wakeAt(xz);
  float whip = sin(uTime * 23.0 + rnd.y * 40.0) * 0.5 * min(wk.z, 1.0);
  lean += wk.xy * (1.0 + whip) + vec2(-wk.y, wk.x) * whip * 0.35;
  float ll = length(lean);
  float tilt = min(ll, 1.42);
  vec2 ldir = lean / max(ll, 1e-4);
  hgt *= 1.0 - 0.18 * min(wk.z, 1.0);

  // ---- bezier blade in the plane of its lean
  float t = position.y;
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 l3 = vec3(ldir.x, 0.0, ldir.y);
  vec3 p2 = up * (hgt * cos(tilt)) + l3 * (hgt * sin(tilt));
  vec3 p1 = up * (hgt * 0.58) + l3 * (hgt * sin(tilt) * 0.18);
  float it = 1.0 - t;
  vec3 c = p1 * (2.0 * it * t) + p2 * (t * t);
  vec3 tg = normalize(p1 * (2.0 * it - 2.0 * t) + p2 * (2.0 * t));
  vec3 side = normalize(cross(up, l3));
  vec3 toCam = normalize(uCamPos - (root + c));
  vec3 vside = normalize(cross(tg, toCam));
  side = normalize(mix(side, vside * sign(dot(side, vside) + 1e-4), 0.42));
  float w = wid * (1.0 - pow(t, 1.7)) * (0.55 + 0.45 * smoothstep(0.0, 0.25, t));
  vec3 P = root + c * fade + side * (position.x * w * fade);
  vec3 n = normalize(cross(side, tg));
  n = normalize(n + side * position.x * 0.55);

  vWorld = P;
  vNormal = n;
  vInfo = vec4(t, stalk ? 1.5 : rnd.w, gust, 1.0);
  float tone = 0.56 + dab * 0.72 + (cl.w - 0.5) * 0.14 + (t - 0.55) * 0.14 + 0.12 * gust;
  tone += rnd.z < 0.08 ? -0.24 : (rnd.z > 0.93 ? 0.18 : 0.0);
  vec3 painted = meadowGreen(tone) * mix(vec3(1.0), meadowTint(xz, 0.0) * 2.1, 0.42);
  painted *= mix(vec3(1.08, 1.0, 0.84), vec3(0.90, 1.0, 1.10), cl.y);
  vTint = painted * mix(0.90, 1.12, cl.w);
  vAux = vec2(1.0, min(wk.z, 1.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}
`;

const SKY_GRASS_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
uniform float uRoot;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;
varying vec3 vTint;
varying vec2 vAux;
${NOISE}
${ATMOSPHERE}
${CLOUD_SHADOW}
${SHADOW}
void main(){
  float t = clamp(vInfo.x, 0.0, 1.0);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 N = normalize(vNormal);
  if (dot(N, V) < 0.0) N = -N;
  bool isStalk = vInfo.y > 1.2;
  float seedR = isStalk ? 0.95 : vInfo.y;
  vec3 rootC = vTint * mix(0.92, 0.34, uRoot) * vec3(0.85, 0.98, 1.06);
  vec3 tipC = vTint * mix(1.22, 1.56, uRoot) + vec3(0.055, 0.072, 0.008) * uRoot;
  vec3 alb = mix(rootC, tipC, pow(t, 1.18)) * mix(0.86, 1.16, seedR);
  if (isStalk) alb = mix(alb, vec3(0.54, 0.50, 0.19), smoothstep(0.68, 0.86, t));
  else alb = mix(alb, vec3(0.50, 0.46, 0.20), smoothstep(0.82, 1.0, t) * 0.24 * seedR);

  float sh = vInfo.w * cloudShadow(vWorld.xz, uTime) * riderShadow(vWorld);
  float ndl = dot(N, uSunDir);
  float dif = saturate(ndl * 0.55 + 0.45);
  float back = pow(saturate(dot(V, -uSunDir) * 0.5 + 0.5), 3.2);
  vec3 trans = vTint * vec3(1.0, 1.16, 0.36) * 1.9 * back * (0.28 + 0.72 * t);
  float ao = mix(mix(0.82, 0.24, uRoot), 1.0, smoothstep(0.0, 0.72, t)) * vAux.x;
  vec3 col = alb * (uSunColor * dif * sh * mix(mix(0.92, 0.52, uRoot), 1.0, t)) + trans * uSunColor * sh * 0.42;
  col += alb * mix(uAmbGround, uAmbSky, N.y * 0.5 + 0.5) * ao;
  vec3 H = normalize(uSunDir + V);
  float spec = pow(saturate(dot(N, H)), 24.0) * (0.12 + 0.40 * vInfo.z) * smoothstep(0.12, 0.68, t);
  col += uSunColor * spec * sh * 0.28;
  col = applyAtmosphere(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
}
`;

const SKY_FLOWER_VERT = /* glsl */`
precision highp float;
uniform float uTime;
uniform vec4 uShell;    // candidates per m2, near, full, far
uniform vec2 uField;    // n0, D0
uniform vec3 uCamPos;
uniform vec3 uSunDir;
${NOISE}
${NOISE_TEX}
${WIND}
${MEADOW}
${PLACE}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;     // part, random, 1.0, 1.0
varying vec3 vPetal;
varying vec3 vShape;    // petal count, eye size, eye darkness
varying vec3 vDisc;

void main(){
  vec4 rnd;
  vec2 xz = placeInstance(rnd);
  vec2 uv = skyUV(xz);
  if (uv.x < 0.008 || uv.x > 0.992 || uv.y < 0.008 || uv.y > 0.992){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 top = textureLod(uSkyTopTex, uv, 0.0);
  float cover = top.g;
  if (cover <= 0.02){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float y = uSkyDeckY + top.r;
  vec3 root = vec3(xz.x, y, xz.y);
  float d = distance(root, uCamPos);
  vec4 r2 = hash42(xz * 3.7 + 1.9);
  float dens = top.b * cover;
  float keep = step(r2.x, dens * 1.18) * step(0.02, dens);
  float rank = hash12(xz * 7.31 + 4.7);
  float dn = max(d, uField.y) / uField.y;
  float want = min(uField.x * pow(dn, -1.5) / uShell.x, 1.0);
  float share = smoothstep(uShell.y, uShell.z, d) * (1.0 - smoothstep(uShell.w * 0.85, uShell.w, d));
  float thr = want * share;
  float fade = smoothstep(0.0, 0.3 * thr + 1e-5, thr - rank) * keep;
  if (fade <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float uSize = 1.15 * pow(dn, 0.75);
  float farK = pow(clamp((d - 6.0) / 110.0, 0.0, 1.0), 0.7);
  // Unfiltered species lookup from jittered spot so drifts interleave cleanly
  vec2 juv = clamp(skyUV(xz + (r2.zw - 0.5) * 14.0), 0.0, 1.0);
  float species = textureLod(uSkyTopTex, (floor(juv * ${TEX_S}.0) + 0.5) / ${TEX_S}.0, 0.0).a;
  species = clamp(species + (r2.y > 0.93 ? (r2.y - 0.965) * 9.0 : 0.0), 0.0, 1.0);

  vec3 petal = flowerPetal(species, rnd.z);
  vec4 shp = flowerShape(species);
  float count = shp.x, eye = shp.y;
  float eyeDark = (species >= SP4 && rnd.z < 0.66) ? 1.0 : 0.0;
  float headR = uSize * mix(0.052, 0.080, rnd.w) * shp.z;
  float stemH = mix(0.58, 1.04, rnd.x) * shp.w * (0.7 + 0.3 * cover);

  float gust = windGust(xz, uTime);
  vec2 wdir = uWind.xy;
  float sway = sin(uTime * (2.3 + rnd.y * 1.9) + rnd.x * 6.2831) * (0.05 + 0.11 * gust);
  float ang = rnd.y * 6.2831853;
  vec2 lean = vec2(cos(ang), sin(ang)) * 0.13 + wdir * (0.05 + 0.42 * gust) * uWind.z + vec2(-wdir.y, wdir.x) * sway;
  vec4 wk = wakeAt(xz);
  float whip = sin(uTime * 19.0 + rnd.y * 40.0) * 0.45 * min(wk.z, 1.0);
  lean += wk.xy * 0.85 * (1.0 + whip) + vec2(-wk.y, wk.x) * whip * 0.3;
  float ll = length(lean);
  float tilt = min(ll, 1.25);
  vec2 ldir = lean / max(ll, 1e-4);
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 l3 = vec3(ldir.x, 0.0, ldir.y);
  vec3 p2 = up * (stemH * cos(tilt)) + l3 * (stemH * sin(tilt));
  vec3 p1 = up * (stemH * 0.62) + l3 * (stemH * sin(tilt) * 0.12);

  vec3 P, n;
  float part = position.z;
  if (part < 0.5){
    float t = position.y, it = 1.0 - t;
    vec3 c = p1 * (2.0 * it * t) + p2 * (t * t);
    vec3 tg = normalize(p1 * (2.0 * it - 2.0 * t) + p2 * (2.0 * t));
    vec3 toCam = normalize(uCamPos - (root + c));
    vec3 side = normalize(cross(tg, toCam));
    P = root + c * fade + side * (position.x * 0.0048 * uSize * fade);
    n = normalize(toCam + up * 0.5);
    vDisc = vec3(0.0, 0.0, farK);
  } else {
    vec3 tipTan = normalize(p2 - p1);
    vec3 hn = normalize(tipTan * 0.55 + up * 0.55 + uSunDir * 0.30 + vec3(rnd.x - 0.5, 0.0, rnd.z - 0.5) * 0.7);
    hn = normalize(mix(hn, normalize(uCamPos - root), 0.16 + 0.50 * farK));
    vec3 tx = normalize(cross(hn, vec3(0.31, 0.2, 0.93)));
    vec3 ty = cross(hn, tx);
    float r = length(position.xy);
    P = root + p2 * fade + (tx * position.x + ty * position.y) * headR * fade + hn * (r * r * headR * 0.34 * fade);
    n = normalize(hn + (tx * position.x + ty * position.y) * -0.35);
    vDisc = vec3(position.xy, farK);
  }
  vWorld = P;
  vNormal = n;
  vInfo = vec4(part, rnd.w, 1.0, 1.0);
  vPetal = petal;
  vShape = vec3(count, eye, eyeDark);
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}
`;

const SKY_FLOWER_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;
varying vec3 vPetal;
varying vec3 vShape;
varying vec3 vDisc;
${NOISE}
${ATMOSPHERE}
${CLOUD_SHADOW}
${SHADOW}
void main(){
  vec3 V = normalize(uCamPos - vWorld);
  vec3 N = normalize(vNormal);
  float sh = vInfo.z * cloudShadow(vWorld.xz, uTime) * riderShadow(vWorld);
  vec3 alb;
  float alpha = 1.0;
  float glow = 0.0;
  if (vInfo.x < 0.5){
    alb = vec3(0.10, 0.22, 0.045);
  } else {
    float r = length(vDisc.xy);
    float a = atan(vDisc.y, vDisc.x);
    float k = vShape.x;
    float pa = abs(fract(a * k / 6.2831853 + 0.5) - 0.5) * 2.0;
    float outline = mix(1.0, 0.36, pow(pa, k > 10.0 ? 1.1 : 2.4));
    outline *= 1.0 - 0.07 * cos(pa * 9.0) * step(k, 9.0);
    float fw = max(fwidth(r) * 1.5, 0.02);
    outline = mix(outline, 0.90, vDisc.z);
    alpha = smoothstep(outline, outline - max(fw, 0.18 * vDisc.z), r);
    float eye = smoothstep(vShape.y, vShape.y - 0.06, r);
    vec3 pc = vPetal * mix(0.72, 1.08, smoothstep(vShape.y, 0.95, r));
    pc *= 1.0 - 0.14 * pow(pa, 3.0);
    pc *= 0.94 + 0.10 * sin(a * k * 3.0) * smoothstep(0.3, 0.9, r);
    vec3 eyeC = mix(vec3(0.95, 0.66, 0.06), vec3(0.05, 0.035, 0.05), vShape.z);
    eyeC *= 0.75 + 0.5 * hash12(floor(vDisc.xy * 22.0));
    alb = mix(pc, eyeC, eye);
    glow = (1.0 - eye);
    if (alpha < 0.02) discard;
  }
  if (dot(N, V) < 0.0) N = -N;
  float ndl = dot(N, uSunDir);
  float dif = saturate(ndl * 0.5 + 0.5);
  float back = pow(saturate(dot(V, -uSunDir) * 0.5 + 0.5), 3.0) * glow;
  vec3 col = alb * uSunColor * (dif + back * 0.9) * sh;
  col += alb * mix(uAmbGround, uAmbSky, N.y * 0.5 + 0.5) * (0.55 + 0.45 * vInfo.w) * mix(0.8, 1.25, glow);
  col = applyAtmosphere(col, vWorld);
  gl_FragColor = vec4(col, alpha);
}
`;

// ----------------------------------------------------------------------------------------
class SkyShell {
  constructor(owner, def, kind) {
    this.owner = owner;
    this.def = def;
    this.kind = kind;
    this.n = Math.max(2, Math.round(Math.sqrt(def.per * def.cell * def.cell)));
    this.geo = kind === 'grass' ? bladeGeometry(def.segs) : flowerGeometry(def.lod);
    this.geo.instanceCount = this.n * this.n;
    this.pool = [];
    this.active = 0;
  }
  material() {
    const def = this.def;
    const uniforms = {
      ...shared(...SHARED),
      uCell: { value: new THREE.Vector4() },
      uFade: { value: new THREE.Vector4(...(def.fade || [0, 0, 1e9, 1e9])) },
      uGridN: { value: this.n },
      uSkyTopTex: { value: null },
      uSkyRect: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSkyDeckY: { value: 0 },
    };
    if (this.kind === 'grass') {
      Object.assign(uniforms, { uBlade: { value: new THREE.Vector2(def.width, def.height) }, uLeanK: { value: def.lean }, uRoot: { value: def.root } });
      return new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_GRASS_VERT, fragmentShader: SKY_GRASS_FRAG, side: THREE.DoubleSide });
    }
    uniforms.uShell = { value: new THREE.Vector4(def.per, def.near, def.full, def.far) };
    uniforms.uField = { value: new THREE.Vector2(def.n0, FLOWER_D0) };
    return new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_FLOWER_VERT, fragmentShader: SKY_FLOWER_FRAG, side: THREE.DoubleSide, alphaToCoverage: true });
  }
  mesh(i) {
    while (this.pool.length <= i) {
      const m = new THREE.Mesh(this.geo, this.material());
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.visible = false;
      this.owner.group.add(m);
      this.pool.push(m);
    }
    return this.pool[i];
  }
}

export class SkyMeadow {
  constructor(islands, quality = 'high') {
    this.islands = islands;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    const q = QUALITY[quality] || QUALITY.high;
    this.shells = [
      ...grassShells(q.grass).map((d) => new SkyShell(this, d, 'grass')),
      ...flowerShells(q.flowers).map((d) => new SkyShell(this, d, 'flower')),
    ];
    this._fr = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._box = new THREE.Box3();
    this._list = [];
  }

  _covered(isl, grid, x0, z0, size) {
    const s = isl.meadow;
    if (!s) return false;
    const G = s.coverG;
    const gx0 = Math.max(0, Math.floor(((x0 - isl.cx) / s.spanX * 0.5 + 0.5) * G));
    const gx1 = Math.min(G - 1, Math.floor(((x0 + size - isl.cx) / s.spanX * 0.5 + 0.5) * G));
    const gz0 = Math.max(0, Math.floor(((z0 - isl.cz) / s.spanZ * 0.5 + 0.5) * G));
    const gz1 = Math.min(G - 1, Math.floor(((z0 + size - isl.cz) / s.spanZ * 0.5 + 0.5) * G));
    for (let z = gz0; z <= gz1; z++) for (let x = gx0; x <= gx1; x++) {
      if (grid[z * G + x] > 3) return true;
    }
    return false;
  }

  _hideAll() {
    for (const sh of this.shells) {
      for (let i = 0; i < sh.active; i++) sh.pool[i].visible = false;
      sh.active = 0;
    }
  }

  update(camera) {
    const cam = camera.position;
    let best = null, bestD = Infinity;
    for (const isl of this.islands) {
      if (!isl.meadow) continue;
      if (Math.abs(cam.y - isl.cy) > 175) continue;
      const d = Math.hypot(cam.x - isl.cx, cam.z - isl.cz);
      if (d < isl.boundR + 170 && d - isl.boundR < bestD) {
        bestD = d - isl.boundR;
        best = isl;
      }
    }
    if (!best) { this._hideAll(); return; }

    this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._fr.setFromProjectionMatrix(this._m, camera.coordinateSystem, camera.reversedDepth);
    const box = this._box;
    const sm = best.meadow;
    const inv2X = 0.5 / sm.spanX, inv2Z = 0.5 / sm.spanZ;

    for (const sh of this.shells) {
      const { cell, fade } = sh.def;
      const R = fade ? fade[3] : sh.def.far;
      const Rin = fade ? 0 : Math.max(0, sh.def.near - cell * 1.5 - 3);
      const grid = sh.kind === 'grass' ? sm.coverGrass : sm.coverFlower;
      const list = this._list;
      list.length = 0;

      if (Math.abs(cam.y - best.cy) < R + 36) {
        const cx0 = Math.floor((cam.x - R) / cell), cx1 = Math.floor((cam.x + R) / cell);
        const cz0 = Math.floor((cam.z - R) / cell), cz1 = Math.floor((cam.z + R) / cell);
        for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
          const x0 = cx * cell, z0 = cz * cell;
          const nx = Math.max(x0, Math.min(cam.x, x0 + cell)), nz = Math.max(z0, Math.min(cam.z, z0 + cell));
          const mx = x0 + cell * 0.5, mz = z0 + cell * 0.5;
          const dy = cam.y - best.cy;
          const d2 = (nx - cam.x) ** 2 + (nz - cam.z) ** 2;
          if (d2 + Math.max(0, Math.abs(dy) - cell) ** 2 > R * R) continue;
          if (Rin > 0 && (mx - cam.x) ** 2 + (mz - cam.z) ** 2 + dy * dy < Rin * Rin) continue;
          if (!this._covered(best, grid, x0, z0, cell)) continue;
          box.min.set(x0 - 0.5, best.cy - 14, z0 - 0.5);
          box.max.set(x0 + cell + 0.5, best.cy + 14, z0 + cell + 0.5);
          if (!this._fr.intersectsBox(box)) continue;
          list.push({ x0, z0, d2, seed: ((cx * 73856093) ^ (cz * 19349663)) & 0xffff });
        }
        list.sort((a, b) => a.d2 - b.d2);
      }

      for (let i = 0; i < list.length; i++) {
        const c = list[i], m = sh.mesh(i), u = m.material.uniforms;
        u.uCell.value.set(c.x0, c.z0, cell, c.seed * 0.0137);
        u.uSkyTopTex.value = sm.topTex;
        u.uSkyRect.value.set(best.cx, best.cz, inv2X, inv2Z);
        u.uSkyDeckY.value = best.cy;
        m.renderOrder = sh.def.order;
        m.visible = true;
      }
      for (let i = list.length; i < sh.active; i++) sh.pool[i].visible = false;
      sh.active = list.length;
    }
  }
}
