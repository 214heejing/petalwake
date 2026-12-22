// Circling white cranes (仙鹤) drawn in a single BufferGeometry, adapted from painted-valley-sunset's swallows.
// Graceful gliding flocks orbit the central snow peak「太白玄峰」and the two sky-waterfall plunge-pool valleys.
import * as THREE from 'three';
import { shared } from '../core/ctx.js';
import { SKY_UNIFORMS } from './sky.js';

const FLOCKS = [
  { cx: 40, cz: -560, r: 460, y: 530, n: 8, speed: 0.075, scale: 2.3 },     // around 太白玄峰 summit
  { cx: -780, cz: 480, r: 280, y: 240, n: 6, speed: -0.105, scale: 1.9 },   // over 青云灵潭 & west strait
  { cx: 1580, cz: 480, r: 360, y: 220, n: 6, speed: 0.115, scale: 1.9 },    // over east strait & 飞霞东屿
];

// 10 vertices per crane: beak/head, shoulders, wing elbows, wingtips, tail base, tail tips
const VERTS = 10;
const TRIS = [
  0, 1, 2,   // body forward
  1, 3, 4,   // left inner wing
  3, 5, 4,   // left outer wing (ink tip)
  2, 6, 7,   // right inner wing
  6, 8, 7,   // right outer wing (ink tip)
  1, 9, 2,   // body to tail
  3, 9, 1,   // left wing root
  2, 9, 6,   // right wing root
];
// vertex colors: crisp white body/inner wings, dark ink outer tips & tail accents
const BASE_COLORS = [
  [0.98, 0.96, 0.92], // 0 head
  [0.98, 0.98, 0.96], // 1 left shoulder
  [0.98, 0.98, 0.96], // 2 right shoulder
  [0.97, 0.97, 0.95], // 3 left mid wing
  [0.95, 0.96, 0.96], // 4 left trailing
  [0.14, 0.16, 0.22], // 5 left ink wingtip
  [0.97, 0.97, 0.95], // 6 right mid wing
  [0.95, 0.96, 0.96], // 7 right trailing
  [0.14, 0.16, 0.22], // 8 right ink wingtip
  [0.18, 0.20, 0.26], // 9 ink tail plume
];

export class Cranes {
  constructor() {
    this.birds = [];
    for (const f of FLOCKS) {
      for (let i = 0; i < f.n; i++) {
        this.birds.push({
          ...f,
          phase: (i / f.n) * Math.PI * 2 + Math.random() * 0.6,
          rOff: (Math.random() - 0.5) * f.r * 0.32,
          yOff: (Math.random() - 0.5) * 48,
          flapPh: Math.random() * Math.PI * 2,
          flapRate: 2.8 + Math.random() * 0.8,
        });
      }
    }
    const count = this.birds.length;
    const pos = new Float32Array(count * VERTS * 3);
    const col = new Float32Array(count * VERTS * 3);
    const idx = [];
    for (let i = 0; i < count; i++) {
      for (let v = 0; v < VERTS; v++) {
        const c = BASE_COLORS[v];
        const o = (i * VERTS + v) * 3;
        col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2];
      }
      for (const k of TRIS) idx.push(i * VERTS + k);
    }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);

    this.material = new THREE.ShaderMaterial({
      uniforms: { ...shared(...SKY_UNIFORMS) },
      vertexShader: /* glsl */`
        attribute vec3 color;
        varying vec3 vColor;
        varying float vDist;
        uniform vec3 uCamPos;
        void main() {
          vColor = color;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vDist = distance(w.xyz, uCamPos);
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec3 vColor;
        varying float vDist;
        uniform vec3 uSunColor;
        uniform vec3 uAmbSky;
        uniform vec3 uSkyHorizon;
        void main() {
          vec3 lit = vColor * (uSunColor * 0.28 + uAmbSky * 0.85 + 0.12);
          float fog = 1.0 - exp(-vDist * 0.00018);
          gl_FragColor = vec4(mix(lit, uSkyHorizon, clamp(fog, 0.0, 0.85)), 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 320;
    this.update(0);
  }

  update(t) {
    const pos = this.posAttr.array;
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      const ang = b.phase + t * b.speed;
      const rad = b.r + b.rOff + Math.sin(t * 0.21 + i) * 24;
      const x = b.cx + Math.cos(ang) * rad;
      const z = b.cz + Math.sin(ang) * rad;
      const y = b.y + b.yOff + Math.sin(t * 0.37 + i * 1.4) * 14;
      // tangent direction along orbit
      const dx = -Math.sin(ang) * b.speed;
      const dz = Math.cos(ang) * b.speed;
      const yaw = Math.atan2(dx, dz);
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const glide = Math.max(0, Math.sin(t * 0.65 + i * 2.1));
      const flap = 0.55 * Math.sin(t * b.flapRate + b.flapPh) * glide + 0.08;
      const s = b.scale;
      const pts = [
        [0, 0.05, 1.35],           // 0 long neck/head forward (+z local)
        [-0.22, 0.0, 0.28],        // 1 left shoulder
        [0.22, 0.0, 0.28],         // 2 right shoulder
        [-0.95, flap * 0.55, 0.15],// 3 left mid wing
        [-0.65, flap * 0.28, -0.58],// 4 left trailing
        [-1.95, flap * 1.15, -0.35],// 5 left wingtip
        [0.95, flap * 0.55, 0.15], // 6 right mid wing
        [0.65, flap * 0.28, -0.58],// 7 right trailing
        [1.95, flap * 1.15, -0.35],// 8 right wingtip
        [0, -0.04, -0.95],         // 9 tail
      ];
      for (let k = 0; k < VERTS; k++) {
        const px = pts[k][0] * s, py = pts[k][1] * s, pz = pts[k][2] * s;
        const o = (i * VERTS + k) * 3;
        pos[o] = x + co * px + si * pz;
        pos[o + 1] = y + py;
        pos[o + 2] = z - si * px + co * pz;
      }
    }
    this.posAttr.needsUpdate = true;
  }
}
