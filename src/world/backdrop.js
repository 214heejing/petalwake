// Distant painted shan-shui (山水) mountain ring wrapping the 10 km island horizon.
// Three soft, layered silhouettes of rolling peaks with smooth directional lighting and rising sea mist,
// dynamically tinted by the active time-of-day sky palette at near-zero per-frame cost.
import * as THREE from 'three';
import { shared } from '../core/ctx.js';
import { NOISE, ATMOSPHERE } from '../shaders/common.js';
import { SKY_UNIFORMS } from './sky.js';

export class Backdrop {
  constructor() {
    const geo = new THREE.CylinderGeometry(24000, 24000, 14000, 192, 1, true);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS),
      },
      vertexShader: /* glsl */`
        uniform vec3 uCamPos;
        varying vec3 vDir;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vDir = w.xyz - uCamPos;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec3 vDir;
        ${NOISE}
        ${ATMOSPHERE}

        // Smooth organic ridge profile (no sharp abs-noise kinks that cause banding)
        float smoothPeak(vec2 p, float freq, float seed) {
          float n = fbm4(p * freq + seed);
          return smoothstep(0.18, 0.92, n);
        }

        float rangeProfile(float a, float seed) {
          vec2 p = vec2(cos(a), sin(a));
          float macro = smoothPeak(p, 2.2, seed);
          float mid = smoothPeak(p, 4.8, seed + 13.7);
          float fine = fbm3(p * 11.0 + seed * 1.7);
          // Graceful sweeping Chinese shan-shui silhouette with occasional tall peaks
          float peaks = pow(max(macro, 0.0), 1.65) * 0.68 + pow(max(mid, 0.0), 1.4) * 0.24 + fine * 0.08;
          return peaks;
        }

        vec3 shadeLayer(float el, float h, float sl, float sunDot, float sunAlong, vec3 baseShade, vec3 baseLit, float snowStart, float mistBase, vec3 hz) {
          // Ultra-soft painterly ink-wash shading (wide smoothstep, gentle slope term)
          float faceLight = 0.5 + (-sl * sunAlong * 0.55) + (sunDot - 0.5) * 0.50;
          faceLight = smoothstep(0.02, 0.98, faceLight);
          vec3 body = mix(baseShade, baseLit, faceLight);

          // Subtle horizontal ink/mist strata along the flanks (adds painterly depth without vertical stripes)
          float band = 0.5 + 0.5 * sin(el * 190.0 + sl * 6.0);
          body *= mix(0.94, 1.04, band * 0.6);

          // Soft snowcaps on the highest ridges
          if (snowStart < 1.0) {
            float snow = smoothstep(h * snowStart, h * (snowStart + 0.16), el) * smoothstep(0.25, 0.85, faceLight + 0.35);
            vec3 snowCol = mix(vec3(0.76, 0.84, 0.94), uSunColor * 0.36 + hz * 0.64, 0.48);
            body = mix(body, snowCol, snow * 0.65);
          }

          // Rising sea mist wrapping the base softly into the horizon
          float lowMist = smoothstep(h * 0.72, 0.0, el);
          float mistAmt = saturate(mistBase + pow(lowMist, 1.45) * (1.0 - mistBase) * 0.92);
          return mix(body, hz, mistAmt);
        }

        void main() {
          vec3 d = normalize(vDir);
          float az = atan(d.z, d.x);
          float el = d.y;
          if (el < -0.01 || el > 0.24) discard;

          float hFar  = 0.018 + rangeProfile(az, 11.7) * 0.135;
          float hMid  = 0.010 + rangeProfile(az, 31.3) * 0.095;
          float hNear = 0.004 + rangeProfile(az, 57.9) * 0.064;

          float eps = 0.045;
          float sunLen = max(length(uSunDir.xz), 1e-4);
          vec2 sunXZ = uSunDir.xz / sunLen;
          vec2 viewXZ = vec2(d.x, d.z);
          float viewLen = max(length(viewXZ), 1e-4);
          viewXZ /= viewLen;
          vec2 tanXZ = vec2(-viewXZ.y, viewXZ.x);

          float sunDot = saturate(dot(viewXZ, sunXZ) * 0.5 + 0.5);
          float sunAlong = dot(tanXZ, sunXZ); // smooth -1..1 tangent component (no sign flip!)

          vec3 hz = mix(uSkyHorizon, skyBase(normalize(vec3(d.x, 0.025, d.z))), 0.35);

          vec3 col = vec3(0.0);
          float alpha = 0.0;

          if (el < hFar + 0.004) {
            float sl = (rangeProfile(az + eps, 11.7) - rangeProfile(az - eps, 11.7)) / (2.0 * eps);
            vec3 shade = mix(uSkyMid, uAmbSky, 0.55) * 0.78;
            vec3 lit = mix(uSkyMid, uSunHalo, 0.38) * 0.96;
            vec3 c = shadeLayer(el, hFar, sl, sunDot, sunAlong, shade, lit, 0.68, 0.52, hz);
            float a = smoothstep(hFar + 0.002, hFar - 0.003, el);
            col = c;
            alpha = a;
          }

          if (el < hMid + 0.004) {
            float sl = (rangeProfile(az + eps, 31.3) - rangeProfile(az - eps, 31.3)) / (2.0 * eps);
            vec3 shade = vec3(0.11, 0.22, 0.33) * (uAmbSky * 1.45 + 0.32);
            vec3 lit = vec3(0.18, 0.34, 0.40) * (uSunColor * 0.32 + uAmbSky * 0.78);
            vec3 c = shadeLayer(el, hMid, sl, sunDot, sunAlong, shade, lit, 1.2, 0.34, hz);
            float a = smoothstep(hMid + 0.002, hMid - 0.0025, el);
            col = mix(col, c, a);
            alpha = max(alpha, a);
          }

          if (el < hNear + 0.004) {
            float sl = (rangeProfile(az + eps, 57.9) - rangeProfile(az - eps, 57.9)) / (2.0 * eps);
            vec3 shade = vec3(0.09, 0.19, 0.26) * (uAmbSky * 1.38 + 0.26);
            vec3 lit = vec3(0.16, 0.32, 0.30) * (uSunColor * 0.30 + uAmbSky * 0.68);
            vec3 c = shadeLayer(el, hNear, sl, sunDot, sunAlong, shade, lit, 1.2, 0.24, hz);
            float a = smoothstep(hNear + 0.002, hNear - 0.002, el);
            col = mix(col, c, a);
            alpha = max(alpha, a);
          }

          // Dissolve base smoothly into the sea/horizon line
          float seam = smoothstep(-0.004, 0.022, el);
          float outA = alpha * seam;
          if (outA < 0.01) discard;
          gl_FragColor = vec4(mix(hz, col, outA), outA);
        }
      `,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = 2200;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -900;
  }

  update(camera) {
    this.mesh.position.x = camera.position.x;
    this.mesh.position.z = camera.position.z;
  }
}
