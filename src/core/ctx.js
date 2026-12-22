// Shared state: one set of uniform objects referenced by every material, plus world constants.
import * as THREE from 'three';

export const U = {
  uTime: { value: 0 },
  uCamPos: { value: new THREE.Vector3() },
  uSunDir: { value: new THREE.Vector3(0.3, 0.6, -0.5).normalize() },
  uSunColor: { value: new THREE.Vector3(1, 0.95, 0.85) },

  // sky / atmosphere palette (linear)
  uSkyZenith: { value: new THREE.Vector3() },
  uSkyMid: { value: new THREE.Vector3() },
  uSkyHorizon: { value: new THREE.Vector3() },
  uSunHalo: { value: new THREE.Vector3() },
  uAmbSky: { value: new THREE.Vector3() },
  uAmbGround: { value: new THREE.Vector3() },
  uFog: { value: new THREE.Vector4(1.5e-4, 1 / 420, 0, 0) }, // density, falloff, -, -

  // terrain lookups
  uHeightTex: { value: null },
  uSplatTex: { value: null },
  uLightTex: { value: null },
  uTintTex: { value: null },
  uWorld: { value: new THREE.Vector4(10240, 1 / 10240, 1 / 4096, 0) }, // size, 1/size, texel(uv), lodBias
  uSnowline: { value: 420 },
  uCloudLit: { value: new THREE.Vector3(1.12, 1.12, 1.08) },
  uCloudShade: { value: new THREE.Vector3(0.55, 0.66, 0.80) },

  // wind + wake
  uWind: { value: new THREE.Vector4(0.361, 0.933, 1, 0) }, // dir.xz (toward the SSE), strength, -
  uWakeTex: { value: null },
  uWake: { value: new THREE.Vector4(0, 0, 1 / 160, 0) }, // centre.xz, 1/extent, -
  uStripTex: { value: null },                            // world map: where the wake has stripped the flowers
  uRider: { value: new THREE.Vector4(0, 100, 0, 0) },   // rider position, speed
  uRiderVel: { value: new THREE.Vector3() },

  // rider shadow map
  uShadowTex: { value: null },
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowOn: { value: 0 },
  // the towns' static shadow maps (world/town.js)
  uTownSh0: { value: null },
  uTownSh1: { value: null },
  uTownShM0: { value: new THREE.Matrix4() },
  uTownShM1: { value: new THREE.Matrix4() },
  uTownShP: { value: new THREE.Vector4(0, 0, 1, 1) },
  // the towns' ground masks (paving, bare earth, where nothing grows)
  uTownMask0: { value: null },
  uTownMask1: { value: null },
  uTownRect0: { value: new THREE.Vector4(0, 0, 0, 0) },
  uTownRect1: { value: new THREE.Vector4(0, 0, 0, 0) },

  // detail noise + material textures
  uNoiseTex: { value: null },
  uStrokesTex: { value: null },
};

export const World = {
  size: 10240,
  half: 5120,
  ceil: 1350,
  snowline: 420,
  sea: 0,
  meta: null,
};

/** Painterly time-of-day palettes (harmonised with painted-valley-sunset). All colours linear. */
export const ENV_ORDER = ['qinglv', 'afternoon', 'golden', 'sunset'];
export const ENV_LABELS = {
  qinglv: '青绿晴昼',
  afternoon: '午后暖阳',
  golden: '黄金云海',
  sunset: '绯红晚霞',
};
export const ENV = {
  qinglv: {
    sunColor: [3.2, 3.05, 2.75],
    zenith: [0.036, 0.21, 0.60],
    mid: [0.095, 0.42, 0.78],
    horizon: [0.46, 0.74, 0.86],
    halo: [1.0, 0.90, 0.70],
    ambSky: [0.34, 0.54, 0.82],
    ambGround: [0.18, 0.24, 0.16],
    fog: [1.05e-4, 1 / 620],
    cloudLit: [1.14, 1.14, 1.10],
    cloudShade: [0.48, 0.62, 0.82],
  },
  afternoon: {
    sunColor: [3.3, 2.95, 2.45],
    zenith: [0.048, 0.175, 0.56],
    mid: [0.135, 0.38, 0.84],
    horizon: [0.56, 0.76, 0.90],
    halo: [1.0, 0.80, 0.52],
    ambSky: [0.36, 0.52, 0.80],
    ambGround: [0.20, 0.23, 0.14],
    fog: [1.12e-4, 1 / 560],
    cloudLit: [1.18, 1.10, 0.98],
    cloudShade: [0.46, 0.56, 0.76],
  },
  golden: {
    sunColor: [3.8, 2.25, 1.05],
    zenith: [0.032, 0.13, 0.46],
    mid: [0.24, 0.39, 0.64],
    horizon: [1.02, 0.72, 0.40],
    halo: [1.55, 0.88, 0.38],
    ambSky: [0.32, 0.38, 0.66],
    ambGround: [0.18, 0.15, 0.09],
    fog: [1.30e-4, 1 / 500],
    cloudLit: [1.45, 1.02, 0.64],
    cloudShade: [0.38, 0.38, 0.58],
  },
  sunset: {
    sunColor: [3.2, 1.25, 0.52],
    zenith: [0.028, 0.082, 0.34],
    mid: [0.36, 0.30, 0.54],
    horizon: [1.14, 0.52, 0.26],
    halo: [2.05, 0.78, 0.30],
    ambSky: [0.25, 0.26, 0.52],
    ambGround: [0.14, 0.10, 0.08],
    fog: [1.38e-4, 1 / 480],
    cloudLit: [1.55, 0.72, 0.42],
    cloudShade: [0.30, 0.25, 0.48],
  },
};

export function applyEnv(name) {
  const e = ENV[name] || ENV.qinglv;
  U.uSunColor.value.fromArray(e.sunColor);
  U.uSkyZenith.value.fromArray(e.zenith);
  U.uSkyMid.value.fromArray(e.mid);
  U.uSkyHorizon.value.fromArray(e.horizon);
  U.uSunHalo.value.fromArray(e.halo);
  U.uAmbSky.value.fromArray(e.ambSky);
  U.uAmbGround.value.fromArray(e.ambGround);
  U.uFog.value.set(e.fog[0], e.fog[1], 0, 0);
  U.uCloudLit.value.fromArray(e.cloudLit);
  U.uCloudShade.value.fromArray(e.cloudShade);
}

/** Pick the shared uniforms a material needs. */
export function shared(...names) {
  const o = {};
  for (const n of names) {
    if (!U[n]) throw new Error(`unknown shared uniform ${n}`);
    o[n] = U[n];
  }
  return o;
}
