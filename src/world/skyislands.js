// Floating sky islands (Phase 2A):
// - Reuses the ground terrain's 1024px PBR texture array (cliff, rock, scree, ground, flagstone)
//   with triplanar stratified rock shading on steep sides/undersides and stochastic meadow + blossom
//   shading on plateau tops, so floating islands match the ground islands seamlessly.
// - Broad tray-style immortal mountains (青云仙山, 飞霞仙山) with leveled palace reserve terraces,
//   large reflective emerald sky lakes, and roaring ballistic waterfalls pouring straight into the
//   ground plunge pools (青云灵潭, 飞霞潭).
// - Avatar-style hanging karst spires (问剑孤峰, 蓬莱浮峰, 望海灵峰, 青云伴峰) with lush trees,
//   swaying grass/flower tufts, hanging leafy vines, hexagonal Chinese viewing pavilions, slender
//   sky waterfalls, and soft drifting cloud wisps underneath.
// - Provides true 3D suspended collision (topAt / collide) so players can skim/land on top OR fly
//   cleanly underneath every floating island and right through the sky waterfalls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shared } from '../core/ctx.js';
import { NOISE, NOISE_TEX, ATMOSPHERE, CLOUD_SHADOW, MEADOW, SHADOW } from '../shaders/common.js';
import { SKY_UNIFORMS, CLOUD_LOOKUP } from './sky.js';
import { makeWaveNormalTexture } from './water.js';

const SPR_PUFF = 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class SkyIslands {
  static async load(renderer, terrain, sky, base = './assets/skyislands') {
    const manifest = await fetch(`${base}/manifest.json`).then((r) => r.json());
    const loader = new GLTFLoader();
    const [pavGltf, islandGltfs] = await Promise.all([
      loader.loadAsync(`${base}/${manifest.pavilion}`),
      Promise.all(manifest.islands.map((isl) => loader.loadAsync(`${base}/${isl.file}`))),
    ]);
    return new SkyIslands(terrain, sky, manifest, pavGltf, islandGltfs);
  }

  constructor(terrain, sky, manifest, pavGltf, islandGltfs) {
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.islands = [];
    this.pads = [];
    this.falls = [];
    this.near = 0;

    // 1. Ground-grade triplanar cliff + meadow + flagstone shader (shares terrain.mats!)
    this.rockMat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uStrokesTex', 'uShadowTex', 'uShadowMat', 'uShadowOn'),
        uMatC: { value: terrain.mats.color },
        uMatN: { value: terrain.mats.normal },
        uMean: { value: terrain.mats.mean },
      },
      vertexShader: ISLAND_VERT,
      fragmentShader: ISLAND_FRAG,
    });

    // 2. Hexagonal Chinese viewing pavilion shader (world-lit + warm lantern glow)
    let pavGeo = null;
    pavGltf.scene.traverse((o) => { if (o.isMesh && !pavGeo) pavGeo = o.geometry; });
    this.pavMat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uShadowTex', 'uShadowMat', 'uShadowOn'),
      },
      vertexShader: PAV_VERT,
      fragmentShader: PAV_FRAG,
      side: THREE.DoubleSide,
    });

    // 3. Sky lake reflective emerald water shader
    const ripple = makeWaveNormalTexture();
    this.lakeMat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uShadowTex', 'uShadowMat', 'uShadowOn'),
        uRipple: { value: ripple },
        uCloudTex: sky.cloudTex,
        uCloudOn: sky.cloudOn,
      },
      vertexShader: SKY_LAKE_VERT,
      fragmentShader: SKY_LAKE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // 4. High-altitude sky-to-ground waterfall shader
    this.fallMat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex'),
      },
      vertexShader: SKY_FALL_VERT,
      fragmentShader: SKY_FALL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const allTrees = [];
    const allGrass = [];
    const allVines = [];
    const allWisps = [];
    const allPavs = [];

    manifest.islands.forEach((meta, idx) => {
      const gltf = islandGltfs[idx];
      let meshGeo = null;
      gltf.scene.traverse((o) => { if (o.isMesh && !meshGeo) meshGeo = o.geometry; });
      if (meshGeo) {
        const mesh = new THREE.Mesh(meshGeo, this.rockMat);
        mesh.position.fromArray(meta.pos);
        mesh.renderOrder = 260;
        this.group.add(mesh);
      }

      // Sky lake disc inside carved basin
      if (meta.lake) {
        const lk = meta.lake;
        const lg = new THREE.CircleGeometry(1.0, 56);
        lg.rotateX(-Math.PI / 2);
        const lm = new THREE.Mesh(lg, this.lakeMat);
        lm.position.set(lk.x, lk.y, lk.z);
        lm.scale.set(lk.rx * 1.06, 1, lk.rz * 1.06);
        lm.renderOrder = 265;
        this.group.add(lm);
      }

      // Sky-to-ground ballistic waterfall
      if (meta.waterfall) {
        this._buildWaterfall(meta.waterfall, terrain);
      }

      // Scenic landing pads (quiet sightseeing landings)
      for (const p of meta.pads || []) {
        this.pads.push({
          id: p.id,
          name: p.name,
          spot: '',
          town: meta.name,
          townId: meta.id,
          pos: new THREE.Vector3().fromArray(p.pos),
          radius: p.radius,
          yaw: p.yaw,
          approach: p.approach,
          ground: false,
          isSky: true,
        });
      }

      for (const pv of meta.pavilions || []) allPavs.push(pv);
      for (const tr of meta.trees || []) allTrees.push(tr);
      for (const gr of meta.grassSpots || []) allGrass.push(gr);
      for (const vn of meta.vines || []) allVines.push(vn);

      // Soft drifting cloud wisps hugging the tapered underside of each floating island
      const wispCount = meta.kind === 'grand_sect' ? 20 : meta.kind === 'broad_tray' ? 14 : 7;
      for (let i = 0; i < wispCount; i++) {
        const a = (i / wispCount) * Math.PI * 2 + idx * 0.9;
        const rad = Math.max(meta.rx, meta.rz) * (0.45 + 0.62 * Math.random());
        const yOff = -meta.depth * (0.18 + 0.55 * Math.random());
        allWisps.push({
          x: meta.pos[0] + Math.cos(a) * rad,
          y: meta.pos[1] + yOff,
          z: meta.pos[2] + Math.sin(a) * rad,
          scale: (meta.kind === 'grand_sect' ? 78 : meta.kind === 'broad_tray' ? 58 : 34) * (0.75 + 0.65 * Math.random()),
          phase: Math.random() * Math.PI * 2,
        });
      }

      this.islands.push({
        ...meta,
        cx: meta.pos[0],
        cy: meta.pos[1],
        cz: meta.pos[2],
        boundR: Math.max(meta.rx, meta.rz) * 1.18,
      });
    });

    // Pavilions
    if (pavGeo && allPavs.length) {
      const pm = new THREE.InstancedMesh(pavGeo, this.pavMat, allPavs.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
      allPavs.forEach((pv, i) => {
        q.setFromAxisAngle(up, pv.yaw);
        m4.compose(p.set(pv.pos[0], pv.pos[1], pv.pos[2]), q, s.setScalar(pv.scale));
        pm.setMatrixAt(i, m4);
      });
      pm.instanceMatrix.needsUpdate = true;
      pm.frustumCulled = false;
      pm.renderOrder = 275;
      this.group.add(pm);
    }

    // Expose floating-island tree placements so PaintedTrees renders all ground + sky trees together
    this.treePlacements = allTrees;

    // Dense swaying grass & peach/pear/lilac/gold wildflower tufts on island tops
    this._buildGrass(allGrass);

    // Avatar-style hanging leafy vines draping off cliffs
    this._buildVines(allVines);

    // Drifting underside cloud wisps
    this._buildWisps(allWisps);

    this.acc = new Float32Array(Math.max(2, this.falls.length * 2));
  }

  _buildGrass(spots) {
    if (!spots.length) return;
    // 3-blade curved arched painterly clump (each blade 2 segments, radiating outward)
    const pos = [], uv = [], binfo = [], idx = [];
    const blades = 3;
    for (let b = 0; b < blades; b++) {
      const a = (b / blades) * Math.PI * 2 + 0.35;
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = -sa, sz = ca;
      const h = 1.48 + (b === 1 ? 0.34 : b === 2 ? -0.14 : 0.08);
      const arch = 0.56 + (b % 2) * 0.16;
      const base = pos.length / 3;
      const segs = 2;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const w = (1.0 - Math.pow(t, 1.55)) * 0.28 + 0.04;
        const out = arch * t * t;
        const ox = ca * out, oz = sa * out, oy = h * t * (1.0 - 0.14 * t);
        pos.push(ox - sx * w, oy, oz - sz * w, ox + sx * w, oy, oz + sz * w);
        uv.push(0, t, 1, t);
        binfo.push(b / blades, t, b / blades, t);
      }
      for (let i = 0; i < segs; i++) {
        const k = base + i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute('aBlade', new THREE.BufferAttribute(new Float32Array(binfo), 2));
    g.setIndex(idx);

    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared(...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uStrokesTex', 'uWind') },
      vertexShader: /* glsl */`
        attribute vec2 aBlade; // blade phase, t
        uniform float uTime;
        uniform vec3 uCamPos;
        uniform vec4 uWind;
        uniform sampler2D uNoiseTex;
        uniform sampler2D uStrokesTex;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vHue;
        varying float vTone;
        varying float vGust;
        void main() {
          vUv = uv;
          vec4 w0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float dist = distance(w0.xyz, uCamPos);
          float fade = smoothstep(580.0, 320.0, dist);
          if (fade <= 0.01) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vHue = fract(sin(dot(w0.xz, vec2(12.9898, 78.233))) * 43758.5453);
          float dab = (textureLod(uStrokesTex, w0.xz / 10.0, 0.0).r - 0.5) * 0.6 + (textureLod(uStrokesTex, w0.xz.yx / 32.0 + 0.37, 0.0).r - 0.5) * 0.8;
          vec2 wd = uWind.xy;
          vec2 wa = vec2(dot(w0.xz, wd), dot(w0.xz, vec2(-wd.y, wd.x)));
          float gust = smoothstep(0.28, 0.80, textureLod(uNoiseTex, vec2(wa.x - uTime * 12.0, wa.y * 0.42) / 256.0 * 0.62, 0.0).r);
          vGust = gust;
          vTone = 0.55 + dab * 0.65 + (aBlade.x - 0.5) * 0.14 + (uv.y - 0.5) * 0.16 + 0.12 * gust;
          vec3 p = position * fade;
          float t = uv.y;
          float sway = (0.14 + 0.46 * gust + 0.12 * sin(uTime * 2.1 + w0.x * 0.14 + w0.z * 0.11 + aBlade.x * 6.28)) * t * t;
          p.x += wd.x * sway;
          p.z += wd.y * sway;
          vec4 w = instanceMatrix * vec4(p, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vHue;
        varying float vTone;
        varying float vGust;
        ${NOISE}
        ${ATMOSPHERE}
        ${MEADOW}
        void main() {
          vec3 gBase = meadowGreen(vTone - 0.18) * 0.72;
          vec3 gTip = meadowGreen(vTone + 0.12) * 1.18;
          vec3 blossom;
          float bSel = fract(vHue * 11.7);
          if (bSel < 0.36) blossom = vec3(0.96, 0.56, 0.72);      // peach pink
          else if (bSel < 0.62) blossom = vec3(0.98, 0.96, 0.90); // pear white
          else if (bSel < 0.82) blossom = vec3(0.76, 0.58, 0.94); // lilac
          else blossom = vec3(0.99, 0.82, 0.22);                  // golden wildflower
          vec3 tip = vHue > 0.62 ? mix(gTip, blossom, smoothstep(0.45, 0.95, vUv.y)) : gTip;
          vec3 alb = mix(gBase, tip, smoothstep(0.08, 0.92, vUv.y));
          vec3 V = normalize(uCamPos - vWorld);
          float back = pow(saturate(dot(V, -uSunDir) * 0.5 + 0.5), 3.0);
          vec3 lit = alb * (uSunColor * (0.34 + 0.16 * vGust) + uAmbSky * 0.76 + uAmbGround * 0.38);
          lit += alb * vec3(1.0, 1.16, 0.36) * uSunColor * back * 0.24 * vUv.y;
          gl_FragColor = vec4(applyAtmosphere(lit, vWorld), 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.InstancedMesh(g, mat, spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    spots.forEach(([x, y, z], i) => {
      q.setFromAxisAngle(up, (i * 2.3999) % (Math.PI * 2));
      const sc = 0.88 + (i % 5) * 0.24;
      m4.compose(p.set(x, y - 0.14, z), q, s.set(sc, sc * 0.95, sc));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 268;
    this.group.add(mesh);
  }

  _buildVines(list) {
    if (!list.length) return;
    // Hanging leafy ribbon tapered toward bottom tip
    const segs = 6;
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; // 0 top anchor -> 1 bottom tip
      const w = 1.0 - 0.72 * t;
      pos.push(-w, -t, 0, w, -t, 0);
      uv.push(0, t, 1, t);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);

    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared(...SKY_UNIFORMS, 'uTime') },
      vertexShader: /* glsl */`
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vSeed;
        void main() {
          vUv = uv;
          vec4 w0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vSeed = fract(sin(dot(w0.xz, vec2(17.13, 91.7))) * 43758.5);
          vec3 p = position;
          float t = uv.y;
          p.x += sin(uTime * 0.9 + vSeed * 6.28 + t * 2.4) * 0.65 * t * t;
          p.z += cos(uTime * 0.7 + vSeed * 9.1 + t * 2.0) * 0.45 * t * t;
          vec4 w = instanceMatrix * vec4(p, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vSeed;
        ${NOISE}
        ${ATMOSPHERE}
        void main() {
          // broken leafy strand silhouette
          float edge = abs(vUv.x - 0.5) * 2.0;
          float wave = 0.55 + 0.45 * sin(vUv.y * 34.0 + vSeed * 20.0);
          float hole = sin(vUv.y * 19.0 + vUv.x * 11.0 + vSeed * 13.0);
          float alpha = smoothstep(0.95, 0.35, edge / max(wave, 0.35)) * step(-0.35, hole);
          alpha *= smoothstep(1.0, 0.85, vUv.y);
          if (alpha < 0.25) discard;
          vec3 leaf = mix(vec3(0.06, 0.16, 0.05), vec3(0.14, 0.30, 0.09), 0.5 + 0.5 * hole);
          vec3 lit = leaf * (uSunColor * 0.28 + uAmbSky * 0.62 + uAmbGround * 0.25);
          gl_FragColor = vec4(applyAtmosphere(lit, vWorld), 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.InstancedMesh(g, mat, list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    list.forEach(([x, y, z, len, rad], i) => {
      q.setFromAxisAngle(up, (i * 1.71) % (Math.PI * 2));
      m4.compose(p.set(x, y, z), q, s.set(rad, len, rad));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 269;
    this.group.add(mesh);
  }

  _buildWisps(wisps) {
    if (!wisps.length) return;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared(...SKY_UNIFORMS, 'uTime') },
      vertexShader: /* glsl */`
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vPh;
        void main() {
          vUv = uv;
          vec4 w0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vPh = fract(sin(dot(w0.xz, vec2(12.3, 45.7))) * 43758.5);
          vec4 w = instanceMatrix * vec4(position, 1.0);
          w.x += sin(uTime * 0.08 + vPh * 6.28) * 18.0;
          w.z += cos(uTime * 0.07 + vPh * 6.28) * 14.0;
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        uniform vec3 uCloudLit;
        uniform vec3 uCloudShade;
        varying vec2 vUv;
        varying vec3 vWorld;
        varying float vPh;
        ${NOISE}
        ${ATMOSPHERE}
        void main() {
          vec2 c = vUv * 2.0 - 1.0;
          float r = length(c);
          if (r >= 1.0) discard;
          float n = fbm3(c * 2.4 + vPh * 10.0);
          float alpha = pow(1.0 - r * r, 1.8) * smoothstep(0.24, 0.78, n) * 0.42;
          if (alpha < 0.01) discard;
          vec3 cloudCol = mix(uCloudShade, uCloudLit, 0.65);
          gl_FragColor = vec4(applyAtmosphere(cloudCol, vWorld), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.InstancedMesh(g, mat, wisps.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    wisps.forEach((w, i) => {
      m4.compose(p.set(w.x, w.y, w.z), q, s.set(w.scale * 1.4, 1, w.scale));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 250;
    this.group.add(mesh);
  }

  _buildWaterfall(wf, terrain) {
    const top = new THREE.Vector3().fromArray(wf.top);
    const dir = new THREE.Vector2(wf.dir[0], wf.dir[1]).normalize();
    const V0 = wf.v0 || 4.0, G = 9.8;
    let T = 0;
    for (let t = 0; t < 15; t += 0.04) {
      const x = top.x + dir.x * V0 * t;
      const z = top.z + dir.y * V0 * t;
      const y = top.y - 0.5 * G * t * t;
      T = t;
      if (t > 0.5 && y < Math.max(terrain.heightAt(x, z), 0) - 1.5) break;
    }
    const dropH = 0.5 * G * T * T;
    const base = new THREE.Vector3(top.x + dir.x * V0 * T, Math.max(top.y - dropH, 0), top.z + dir.y * V0 * T);
    const fall = { top, dir, V0, T, width: wf.width, base, height: dropH, major: !!wf.major };
    this.falls.push(fall);

    const FR = wf.major ? 60 : 38;
    const FA = wf.major ? 9 : 6;
    const layers = wf.major ? 4 : 2;
    const fpos = [], fa = [], fidx = [];
    for (let L = 0; L < layers; L++) {
      const off = (L - (layers - 1) * 0.5) * (wf.major ? 1.8 : 0.9);
      const wk = wf.major ? (L === 1 || L === 2 ? 1.0 : 0.80) : (L === 0 ? 1.0 : 0.72);
      const base0 = fpos.length / 3;
      for (let i = 0; i <= FR; i++) {
        const t = Math.pow(i / FR, 0.82) * T;
        const k = t / Math.max(T, 0.01);
        const cx = top.x + dir.x * (V0 * t + off);
        const cz = top.z + dir.y * (V0 * t + off);
        const cy = top.y - 0.5 * G * t * t;
        const hw = (wf.width * 0.5) * wk * (1.0 + (wf.major ? 1.35 : 1.05) * k);
        for (let j = 0; j < FA; j++) {
          const u = (j / (FA - 1)) * 2 - 1;
          const bow = (1 - u * u) * (wf.major ? 3.2 : 1.2) * k;
          fpos.push(cx - dir.y * u * hw + dir.x * bow, cy, cz + dir.x * u * hw + dir.y * bow);
          fa.push(u, t, k, L * 5.73 + (wf.major ? 0.0 : 3.1));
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
    fm.renderOrder = 278;
    this.group.add(fm);
  }

  // ------------------------------------------------------------------ 3D suspended collision
  _sampleGrid(isl, x, z) {
    const g = isl.grid, N = g.n;
    const fx = ((x - isl.cx) / g.spanX * 0.5 + 0.5) * (N - 1);
    const fz = ((z - isl.cz) / g.spanZ * 0.5 + 0.5) * (N - 1);
    if (fx < 0 || fx >= N - 1 || fz < 0 || fz >= N - 1) return null;
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const i = iz * N + ix;
    const t00 = g.top[i], t10 = g.top[i + 1], t01 = g.top[i + N], t11 = g.top[i + N + 1];
    if (t00 < -5000 || t10 < -5000 || t01 < -5000 || t11 < -5000) return null;
    const topY = (t00 + (t10 - t00) * tx) * (1 - tz) + (t01 + (t11 - t01) * tx) * tz;
    const b00 = g.bot[i], b10 = g.bot[i + 1], b01 = g.bot[i + N], b11 = g.bot[i + N + 1];
    const botY = (b00 + (b10 - b00) * tx) * (1 - tz) + (b01 + (b11 - b01) * tx) * tz;
    if (isl.lake) {
      const ld = Math.hypot((x - isl.lake.x) / isl.lake.rx, (z - isl.lake.z) / isl.lake.rz);
      if (ld < 1.0 && isl.lake.y > topY) return { topY: isl.lake.y, botY };
    }
    return { topY, botY };
  }

  /** Returns top deck / sky-lake Y at (x, z) ONLY if the flyer at height `y` is above/near the deck. */
  topAt(x, z, y) {
    let best = -1e9;
    for (const isl of this.islands) {
      const dx = x - isl.cx, dz = z - isl.cz;
      if (dx * dx + dz * dz > isl.boundR * isl.boundR) continue;
      const s = this._sampleGrid(isl, x, z);
      if (!s) continue;
      if (y >= s.topY - 8.0 && s.topY > best) best = s.topY;
    }
    return best;
  }

  /** Push flyer cleanly out of any floating island's 3D rock underside or cliff wall. */
  collide(pos, radius, out) {
    let hit = false;
    for (const isl of this.islands) {
      const dx = pos.x - isl.cx, dz = pos.z - isl.cz;
      if (dx * dx + dz * dz > (isl.boundR + radius) ** 2) continue;
      const s = this._sampleGrid(isl, pos.x, pos.z);
      if (!s) continue;
      if (pos.y < s.botY - radius || pos.y > s.topY - 0.8) continue;
      // Push downward if closer to the tapered underside, otherwise push radially outward
      const dBot = pos.y - (s.botY - radius);
      const dTop = s.topY - pos.y;
      if (dBot < 12.0 && dBot < dTop) {
        pos.y = s.botY - radius;
        out.set(0, -1, 0);
      } else {
        const l = Math.hypot(dx, dz) || 1;
        pos.x += (dx / l) * 1.8;
        pos.z += (dz / l) * 1.8;
        out.set(dx / l, 0, dz / l);
      }
      hit = true;
    }
    return hit;
  }

  /** Poetic floating island name when flying near or over it. */
  nameAt(x, z, y) {
    for (const isl of this.islands) {
      const d = Math.hypot(x - isl.cx, z - isl.cz);
      if (d < isl.boundR + 95 && y > isl.cy - isl.depth - 30 && y < isl.cy + 140) return isl.name;
    }
    return '';
  }

  /** Billowing plunge-pool mist clouds & mid-air spray peeling off every sky waterfall. */
  update(dt, time, sprites, camPos, sun) {
    let near = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const spawn = (idx, rate) => { this.acc[idx] += rate * dt; const n = this.acc[idx] | 0; this.acc[idx] -= n; return n; };

    for (let k = 0; k < this.falls.length; k++) {
      const f = this.falls[k];
      const d = camPos.distanceTo(f.base);
      near = Math.max(near, Math.max(0, 1 - d / (f.major ? 900 : 480)));
      if (d > (f.major ? 2600 : 1200)) continue;

      const baseRate = f.major ? 30 : 8;
      for (let i = spawn(k * 2, baseRate); i > 0; i--) {
        const a = Math.random() * 6.283;
        const r = Math.random() * f.width * (f.major ? 1.4 : 1.0);
        sprites.spawn(
          f.base.x + Math.cos(a) * r,
          f.base.y + rnd(1.0, f.major ? 10.0 : 4.0),
          f.base.z + Math.sin(a) * r,
          Math.cos(a) * rnd(2, f.major ? 9 : 4) + f.dir.x * 2,
          rnd(2.0, f.major ? 11.0 : 5.0),
          Math.sin(a) * rnd(2, f.major ? 9 : 4) + f.dir.y * 2,
          {
            type: SPR_PUFF,
            r: 0.85 * sun[0], g: 0.91 * sun[1], b: 0.97 * sun[2],
            alpha: rnd(0.08, f.major ? 0.22 : 0.14),
            size: rnd(f.major ? 8 : 3, f.major ? 18 : 6),
            grow: rnd(f.major ? 24 : 9, f.major ? 44 : 16),
            life: rnd(4.5, 8.5), drag: 0.88, grav: -0.35, add: 0.16,
          },
        );
      }

      const sheetRate = f.major ? 16 : 4;
      for (let i = spawn(k * 2 + 1, sheetRate); i > 0; i--) {
        const t = rnd(0.18, 0.95) * f.T, u = rnd(-0.85, 0.85);
        const x = f.top.x + f.dir.x * f.V0 * t - f.dir.y * u * f.width * 0.5;
        const z = f.top.z + f.dir.y * f.V0 * t + f.dir.x * u * f.width * 0.5;
        const y = f.top.y - 4.9 * t * t;
        sprites.spawn(x, y, z, f.dir.x * 4 + rnd(-2, 2), -9.8 * t * 0.28, f.dir.y * 4 + rnd(-2, 2), {
          type: SPR_PUFF,
          r: 0.88 * sun[0], g: 0.93 * sun[1], b: 0.98 * sun[2],
          alpha: rnd(0.07, 0.16),
          size: rnd(f.major ? 4 : 1.5, f.major ? 9 : 3.5),
          grow: rnd(10, 22), life: rnd(2.2, 4.2), drag: 1.15, grav: 1.1, add: 0.14,
        });
      }
    }
    this.near = near;
  }
}

// =========================================================================================
// Ground-grade PBR Floating Rock, Stratified Cliff, Meadow & Flagstone Shader
const ISLAND_VERT = /* glsl */`
precision highp float;
attribute vec4 color;   // r=ao, g=flagstone plaza, b=wetness, a=grass cover
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vCol;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vCol = color;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const ISLAND_FRAG = /* glsl */`
precision highp float;
precision highp sampler2DArray;
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vCol;
uniform float uTime;
uniform sampler2DArray uMatC;
uniform sampler2DArray uMatN;
uniform sampler2D uStrokesTex;
uniform vec3 uMean[8];
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_SHADOW}
${MEADOW}
${SHADOW}

const float L_CLIFF = 0.0, L_ROCK = 1.0, L_GROUND = 3.0, L_FLAG = 7.0;

struct Mat { vec3 c; float h; vec2 n; float r; };
Mat samp(float layer, vec2 uv, vec2 dx, vec2 dy) {
  vec4 c = textureGrad(uMatC, vec3(uv, layer), dx, dy);
  vec4 n = textureGrad(uMatN, vec3(uv, layer), dx, dy);
  Mat m; m.c = c.rgb; m.h = c.a; m.n = n.xy * 2.0 - 1.0; m.r = n.b; return m;
}
Mat sampS(float layer, vec2 uv, vec2 dx, vec2 dy) {
  vec2 st = uv * 2.5;
  vec2 sk = vec2(st.x - 0.57735027 * st.y, 1.15470054 * st.y);
  vec2 id = floor(sk), f = sk - id;
  float z = 1.0 - f.x - f.y;
  float s = step(0.0, -z), s2 = 2.0 * s - 1.0;
  vec3 w = vec3(-z * s2, s - f.y * s2, s - f.x * s2);
  vec2 k = vec2(layer * 17.3, layer * 5.1);
  Mat a = samp(layer, uv + hash22(id + vec2(s, s) + k), dx, dy);
  Mat b = samp(layer, uv + hash22(id + vec2(s, 1.0 - s) + k), dx, dy);
  Mat c = samp(layer, uv + hash22(id + vec2(1.0 - s, s) + k), dx, dy);
  w *= w; w *= w;
  vec3 hh = vec3(a.h, b.h, c.h);
  w *= 0.06 + hh * hh * hh;
  w /= (w.x + w.y + w.z);
  Mat m;
  m.c = a.c * w.x + b.c * w.y + c.c * w.z;
  m.h = dot(hh, w);
  m.n = a.n * w.x + b.n * w.y + c.n * w.z;
  m.r = a.r * w.x + b.r * w.y + c.r * w.z;
  return m;
}
vec4 ntexA(vec2 p) {
  vec4 a = ntex(p), b = ntex(mat2(0.7986, -0.6018, 0.6018, 0.7986) * p * 0.7317 + 31.7);
  return clamp(0.5 + (a * 0.62 + b * 0.38 - 0.5) * 1.37, 0.0, 1.0);
}

void main() {
  vec3 P = vWorld;
  vec3 N = normalize(vN);
  vec3 dPx = dFdx(P), dPy = dFdy(P);
  vec3 V = normalize(uCamPos - P);
  float dist = length(uCamPos - P);

  vec4 nzA = ntexA(P.xz * 1.8);
  vec4 nzB = ntexA(P.xz * 8.5);
  float ao = clamp(vCol.r, 0.25, 1.0);
  float plazaW = smoothstep(0.32, 0.75, vCol.g);
  float wetW = smoothstep(0.18, 0.75, vCol.b);
  float topMask = smoothstep(0.56, 0.80, N.y) * smoothstep(0.08, 0.55, vCol.a + plazaW + wetW);

  // ---- triplanar carved granite & weathered cliff stone (uses real 1024px PBR normals + stone albedo!)
  vec3 b = pow(abs(N), vec3(4.5)); b /= max(b.x + b.y + b.z, 1e-4);
  vec2 uvx = vec2(P.z, P.y) / 11.0;
  vec2 uvz = vec2(P.x, P.y) / 11.0;
  vec2 dxx = vec2(dPx.z, dPx.y) / 11.0, dyx = vec2(dPy.z, dPy.y) / 11.0;
  vec2 dxz = vec2(dPx.x, dPx.y) / 11.0, dyz = vec2(dPy.x, dPy.y) / 11.0;
  // Blend two scales of L_ROCK so stone crags stay crisp close-up AND from 1 km away
  Mat rx1 = sampS(L_ROCK, uvx, dxx, dyx);
  Mat rz1 = sampS(L_ROCK, uvz, dxz, dyz);
  Mat rx2 = sampS(L_ROCK, uvx * 0.34 + 0.27, dxx * 0.34, dyx * 0.34);
  Mat rz2 = sampS(L_ROCK, uvz * 0.34 + 0.27, dxz * 0.34, dyz * 0.34);
  Mat ry = sampS(L_ROCK, P.xz / 10.0, dPx.xz / 10.0, dPy.xz / 10.0);
  // Subtle L_CLIFF grain (25%) for natural craggy fissures without horizontal zebra stripes
  Mat cx = sampS(L_CLIFF, uvx * 0.9 + 0.13, dxx * 0.9, dyx * 0.9);
  Mat cz = sampS(L_CLIFF, uvz * 0.9 + 0.13, dxz * 0.9, dyz * 0.9);
  float farK = smoothstep(140.0, 720.0, dist);
  float wsum = max(b.x + b.z, 1e-4);
  vec3 r1C = (rx1.c * b.x + rz1.c * b.z) / wsum;
  vec3 r2C = (rx2.c * b.x + rz2.c * b.z) / wsum;
  float r1H = (rx1.h * b.x + rz1.h * b.z) / wsum;
  float r2H = (rx2.h * b.x + rz2.h * b.z) / wsum;
  vec3 stoneC = mix(r1C, r2C, 0.32 + 0.32 * farK);
  float stoneH = mix(r1H, r2H, 0.32 + 0.32 * farK);
  vec3 cliffGrain = (cx.c * b.x + cz.c * b.z) / wsum;
  float cliffH = (cx.h * b.x + cz.h * b.z) / wsum;

  // Natural weathered grey-brown granite stone (desaturated warm/cool mineral variation, NO blue/green tint wash!)
  float stoneLum = dot(stoneC, vec3(0.299, 0.587, 0.114));
  vec3 baseStone = mix(vec3(stoneLum), stoneC, 0.45);
  vec3 blotch = ntexA(P.xz * 0.65 + P.y * 0.28).rgb;
  vec3 warmGranite = vec3(0.96, 0.91, 0.83);
  vec3 coolGranite = vec3(0.76, 0.77, 0.79);
  vec3 wallC = baseStone * mix(coolGranite, warmGranite, smoothstep(0.28, 0.76, blotch.r)) * 0.98;
  // Blend subtle dark weathered shale grain into cracks and crevices
  float fissure = smoothstep(0.55, 0.22, cliffH * 0.6 + stoneH * 0.4);
  wallC = mix(wallC, cliffGrain * vec3(1.15, 1.12, 1.06), 0.22 + 0.22 * fissure);
  // Crisp rust/lichen weathering patches & crevice height bevel
  wallC *= mix(vec3(0.78, 0.79, 0.81), vec3(1.14, 1.06, 0.95), smoothstep(0.32, 0.78, blotch.g));
  wallC *= 0.68 + 0.56 * stoneH;
  // Subtle mineral dust/scree on flatter ledges facing upward near the rim (keep moss strictly at top edge!)
  float side = saturate((b.x + b.z) * 1.25);
  vec3 underC = ry.c * mix(coolGranite, warmGranite, 0.42) * 0.90;
  vec3 rockC = mix(underC, wallC, side);
  // Restrict moss ONLY to the upper shoulder collar right under the meadow rim
  float rimMoss = smoothstep(0.38, 0.72, N.y) * smoothstep(0.32, 0.72, nzB.r * 0.55 + nzA.b * 0.45) * smoothstep(0.05, 0.45, vCol.a + 0.25);
  rockC = mix(rockC, meadowGreen(0.40 + 0.30 * nzB.g) * 0.78, rimMoss * 0.75);
  float rockH = mix(ry.h, stoneH, side);
  float rockR = 0.86;

  // Apply real whiteout triplanar normal mapping so fractured rock facets catch crisp directional light!
  vec2 wnx = mix(rx1.n * 1.45, cx.n * 1.35, 0.25);
  vec2 wnz = mix(rz1.n * 1.45, cz.n * 1.35, 0.25);
  vec3 rnx = vec3(0.0, wnx.y, wnx.x);
  vec3 rnz = vec3(wnz.x, wnz.y, 0.0);
  vec3 rny = vec3(ry.n.x, 0.0, ry.n.y) * 1.1;
  vec3 rockN = normalize(N + (rnx * b.x + rnz * b.z + rny * b.y) * (1.0 - farK * 0.45));

  // wet darkened rock inside sky lakes & spillway channels
  rockC *= mix(1.0, 0.48, wetW);
  rockR = mix(rockR, 0.18, wetW);

  // ---- top meadow (painted-valley-sunset brushwork + Xianxia blossom wash)
  Mat mg = samp(L_GROUND, P.xz / 2.6, dPx.xz / 2.6, dPy.xz / 2.6);
  Mat mg2 = sampS(L_GROUND, P.xz / 10.2 + 0.29, dPx.xz / 10.2, dPy.xz / 10.2);
  vec3 tint = meadowTint(P.xz, wetW);
  float br = (texture(uStrokesTex, P.xz / 10.0).r - 0.5) * 0.6 + (texture(uStrokesTex, P.xz.yx / 34.0 + 0.37).r - 0.5) * 0.85;
  vec3 paintedTop = meadowGreen(clamp(0.56 + br * 0.70, 0.0, 1.0)) * 1.15;
  vec3 gDetail = mix(mg.c / uMean[3], mg2.c / uMean[3], 0.45);
  float nearK = 1.0 - smoothstep(80.0, 260.0, dist);
  vec3 meadowC = mix(mix(tint * 1.24, paintedTop, 0.58), paintedTop * 0.78 * gDetail, nearK * 0.72 + 0.22);
  float petalWash = smoothstep(0.42, 0.78, nzA.b * 0.65 + nzB.a * 0.35) * (1.0 - wetW) * 0.54;
  vec3 petalTint = mix(vec3(0.95, 0.74, 0.82), vec3(0.98, 0.92, 0.74), smoothstep(0.35, 0.75, nzA.r));
  meadowC = mix(meadowC, petalTint, petalWash);

  // ---- flagstone reserved palace terrace
  Mat mf = sampS(L_FLAG, P.xz / 4.2, dPx.xz / 4.2, dPy.xz / 4.2);
  vec3 flagC = mf.c * vec3(1.06, 1.02, 0.96);

  float grassAmt = topMask * (1.0 - wetW);
  float plazaAmt = plazaW * smoothstep(0.55, 0.80, N.y);
  vec3 col = mix(rockC, meadowC, grassAmt);
  col = mix(col, flagC, plazaAmt);
  vec3 Nlit = normalize(mix(rockN, N, max(grassAmt, plazaAmt) * 0.75));
  float rough = mix(rockR, 0.88, grassAmt);
  rough = mix(rough, 0.72, plazaAmt);

  // ---- crisp directional stone lighting + neutral crevice AO & gentle bounce (no pastel cyan wash!)
  float cs = cloudShadow(P.xz, uTime);
  float sh = cs * riderShadow(P);
  float ndl = dot(Nlit, uSunDir);
  float softRock = max(grassAmt, 0.16);
  float dif = saturate((ndl + 0.36 * softRock) / (1.0 + 0.36 * softRock));
  float cav = mix(0.48 + 0.52 * rockH, 1.0, max(grassAmt, plazaAmt));
  float aoSoft = mix(0.46, 1.0, ao);
  // Neutral stone-friendly ambient so backlit mountain ridges remain clearly rocky, never cyan
  float skyLuma = dot(uAmbSky, vec3(0.299, 0.587, 0.114));
  vec3 ambCool = mix(vec3(skyLuma), uAmbSky, 0.42);
  vec3 amb = mix(uAmbGround * 1.18 + vec3(0.08, 0.08, 0.085), ambCool * 1.05, Nlit.y * 0.5 + 0.5) * aoSoft * cav;
  // Subtle warm-neutral cloud underside fill so inverted peaks show sculpted 3D granite facets
  float under = smoothstep(0.18, -0.82, N.y);
  vec3 hzNeutral = mix(vec3(dot(uSkyHorizon, vec3(0.299, 0.587, 0.114))), uSkyHorizon, 0.35);
  amb += hzNeutral * 0.22 * under * aoSoft * cav;
  // Very restrained rim light to separate ridges from sky without turning stone blue
  float rim = pow(1.0 - saturate(dot(Nlit, V)), 3.5) * 0.10;
  vec3 lit = col * (uSunColor * 0.96 * dif * sh + amb) + hzNeutral * rim * col * 0.65;

  // subtle rock sheen / wet stone specular
  vec3 H = normalize(uSunDir + V);
  float spec = pow(saturate(dot(Nlit, H)), mix(14.0, 96.0, 1.0 - rough)) * (0.04 + 0.26 * wetW);
  lit += uSunColor * spec * sh * saturate(ndl);

  gl_FragColor = vec4(applyAtmosphere(lit, P), 1.0);
}
`;

// =========================================================================================
const PAV_VERT = /* glsl */`
precision highp float;
attribute vec4 color;
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vCol;
void main() {
  vec4 w = instanceMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(instanceMatrix) * normal);
  vCol = color;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const PAV_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vCol;
uniform float uTime;
${NOISE}
${ATMOSPHERE}
${CLOUD_SHADOW}
${SHADOW}
void main() {
  vec3 N = normalize(vN);
  float sh = cloudShadow(vWorld.xz, uTime) * riderShadow(vWorld);
  float ndl = saturate(dot(N, uSunDir) * 0.85 + 0.15);
  vec3 amb = mix(uAmbGround * 1.15, uAmbSky, N.y * 0.5 + 0.5);
  vec3 col = vCol.rgb * (uSunColor * 0.92 * ndl * sh + amb * 0.95);
  // warm palace lantern glow (alpha channel)
  float glow = smoothstep(0.5, 1.0, vCol.a);
  col += vec3(1.8, 0.92, 0.36) * glow * (1.1 + 0.15 * sin(uTime * 2.8));
  gl_FragColor = vec4(applyAtmosphere(col, vWorld), 1.0);
}
`;

// =========================================================================================
const SKY_LAKE_VERT = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = vec2(position.x, position.z);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const SKY_LAKE_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec2 vLocal;
uniform float uTime;
uniform sampler2D uRipple;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
${CLOUD_LOOKUP}
void main() {
  float r = length(vLocal);
  if (r > 1.0) discard;
  vec3 V = normalize(uCamPos - vWorld);
  float dist = distance(vWorld, uCamPos);
  vec2 r1 = texture(uRipple, vWorld.xz / 14.0 + vec2(uTime * 0.022, -uTime * 0.015)).xy - 0.5;
  vec2 r2 = texture(uRipple, vWorld.xz.yx / 5.5 + vec2(-uTime * 0.03, uTime * 0.024)).xy - 0.5;
  vec2 rip = (r1 + r2 * 0.6) * 0.08 * smoothstep(1.0, 0.72, r) / (1.0 + dist * 0.006);
  vec3 N = normalize(vec3(rip.x, 1.0, rip.y));
  vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02; R = normalize(R);
  vec3 sky = skyBase(normalize(R + vec3(0.0, 0.22, 0.0)));
  vec4 cl = sampleClouds(R);
  sky = sky * (1.0 - cl.a) + cl.rgb;
  vec3 lightIn = uSunColor * 0.30 + uAmbSky * 0.68;
  vec3 bed = mix(vec3(0.03, 0.16, 0.19), vec3(0.11, 0.32, 0.26), smoothstep(0.0, 0.88, r)) * lightIn;
  float fres = 0.08 + 0.92 * pow(1.0 - saturate(dot(N, V)), 4.5);
  vec3 col = mix(bed, sky, clamp(fres * 1.06 + 0.14, 0.0, 0.90));
  vec3 H = normalize(uSunDir + V);
  col += uSunColor * pow(saturate(dot(N, H)), 380.0) * 1.9;
  // aerated white foam rushing toward southern spillway (+z)
  float froth = smoothstep(0.60, 0.95, vLocal.y) * smoothstep(0.45, 0.15, abs(vLocal.x));
  float streak = ntex(vec2(vWorld.x * 1.6, vWorld.z * 0.9 - uTime * 10.0)).r;
  col = mix(col, vec3(0.92, 0.96, 1.0) * lightIn, froth * smoothstep(0.35, 0.78, streak) * 0.78);
  float alpha = smoothstep(1.0, 0.82, r);
  gl_FragColor = vec4(applyAtmosphere(col, vWorld), alpha);
}
`;

// =========================================================================================
const SKY_FALL_VERT = /* glsl */`
precision highp float;
attribute vec4 aFall;   // across, fall time, fraction, layer seed
varying vec4 vFall;
varying vec3 vWorld;
void main() {
  vFall = aFall;
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;

const SKY_FALL_FRAG = /* glsl */`
precision highp float;
varying vec4 vFall;
varying vec3 vWorld;
uniform float uTime;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
void main() {
  float u = vFall.x, t = vFall.y, k = clamp(vFall.z, 0.0, 1.0), seed = vFall.w;
  float a = (t - uTime) * 0.62;
  float strands = ntex(vec2((u + seed) * 52.0, a * 256.0 * 0.095)).r * 0.55 + ntex(vec2((u + seed) * 130.0 + 7.0, a * 256.0 * 0.19)).g * 0.45;
  float clumps = ntex(vec2((u + seed) * 16.0 + 3.0, a * 256.0 * 0.04)).b;
  float body = mix(0.98, 0.72, smoothstep(0.06, 0.82, k));
  float cut = mix(-0.08, 0.36, smoothstep(0.0, 0.9, k)) - (clumps - 0.5) * 0.34;
  float alpha = smoothstep(cut, cut + 0.24, strands) * body + (1.0 - smoothstep(0.0, 0.08, k)) * 0.92;
  alpha *= pow(max(1.0 - u * u, 0.0), mix(0.32, 0.85, k));
  alpha *= 1.0 - smoothstep(0.88, 1.0, k) * 0.45;
  if (alpha < 0.03) discard;
  vec3 white = vec3(0.92, 0.96, 1.0) * (uSunColor * 0.32 + uAmbSky * 0.78);
  vec3 glass = vec3(0.24, 0.62, 0.60) * (uSunColor * 0.22 + uAmbSky * 0.64);
  vec3 col = mix(glass, white, smoothstep(0.0, 0.12, k) * (0.55 + 0.45 * strands));
  gl_FragColor = vec4(applyAtmosphere(col, vWorld), clamp(alpha, 0.0, 1.0));
}
`;
