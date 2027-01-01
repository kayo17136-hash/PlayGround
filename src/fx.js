import * as THREE from '../vendor/three.module.js';
import { makeGlowTexture } from './city_map.js';
import { clamp, rand, TAU, makeCanvas } from './utils.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

function makeSmokeTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  // Soft irregular puff: several overlapping radial blobs so the sprite reads
  // as volumetric smoke instead of a hard circular dot.
  const blobs = [
    [64, 64, 58, 0.62], [46, 52, 34, 0.3], [82, 48, 30, 0.26],
    [58, 86, 30, 0.24], [88, 78, 24, 0.2], [34, 76, 22, 0.18],
  ];
  for (const [x, y, r, a] of blobs) {
    const grd = g.createRadialGradient(x, y, 2, x, y, r);
    grd.addColorStop(0, `rgba(255,255,255,${a})`);
    grd.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

function makeScorchTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(8,7,6,0.94)');
  grd.addColorStop(0.35, 'rgba(16,13,11,0.78)');
  grd.addColorStop(0.7, 'rgba(28,22,18,0.38)');
  grd.addColorStop(1, 'rgba(30,24,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // Rough spoke scorch marks radiating outwards.
  g.strokeStyle = 'rgba(10,8,7,0.45)';
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * TAU + (i % 3) * 0.21;
    const r0 = 18 + (i % 4) * 5, r1 = 42 + (i % 5) * 7;
    g.lineWidth = 2 + (i % 3);
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    g.lineTo(64 + Math.cos(a + 0.08) * r1, 64 + Math.sin(a + 0.08) * r1);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.glowTex = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    this.blackHoles = [];
    this.shakeAmp = 0; this.shakeTime = 0; this.shakeDur = 0.01;

    // Particle budget: ambient work/traffic effects draw from 40 pooled
    // particles. Catastrophes and powers temporarily unlock 120, always from
    // fixed pools, and the whole budget scales down automatically when FPS
    // drops below 30.
    this.particleCapIdle = 40;
    this.particleCapEvent = 120;
    this.particleCap = this.particleCapIdle;
    this.activeParticles = 0;
    this.eventTimer = 0;
    this.eventKind = null;
    this.eventActive = false;
    this.fps = 60;
    this.effectScale = 1;
    this.lowFps = false;
    this.qualityLevel = 2;

    this._initRings();
    this._initSparks();
    this._initDust();
    this._initBolts();
    this._initHazard();
    this._initSmokeSprites();
    this._initFlashes();
    this._initShockwaves();
    this._initFakeLights();
    this._initGroundMarks();
    this._initMushrooms();
    this._initCracks();
  }

  currentParticleCap() {
    const base = this.eventTimer > 0 ? this.particleCapEvent : this.particleCapIdle;
    return Math.max(8, Math.round(base * this.effectScale));
  }

  canEmit(n = 1) {
    return this.activeParticles + n <= this.currentParticleCap();
  }

  _claimSlot(p) {
    if (!p.active) this.activeParticles++;
    p.active = true;
  }

  _scaledCount(count, max = 40) {
    return Math.min(max, Math.round(count * this.effectScale));
  }

  // Events bracket charge, launch, impact and residue phases so the 120
  // particle budget is only unlocked while a catastrophe/power is active.
  beginEvent(kind = 'event', duration = 1) {
    this.eventKind = kind;
    this.eventTimer = Math.max(this.eventTimer, Math.max(0.05, duration));
    this.eventActive = true;
    this.particleCap = this.currentParticleCap();
  }

  updatePerformance(fps) {
    if (!isFinite(fps) || fps <= 0) return;
    this.fps = fps;
    let scale = 1, level = 2;
    if (fps < 20) { scale = 0.45; level = 0; }
    else if (fps < 30) { scale = 0.68; level = 1; }
    this.effectScale = scale;
    this.lowFps = level < 2;
    this.qualityLevel = level;
    this.particleCap = this.currentParticleCap();
  }

  _initRings() {
    const count = 36;
    const geo = new THREE.RingGeometry(0.82, 1.0, 48).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false,
    });
    this.ringMesh = new THREE.InstancedMesh(geo, mat, count);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.renderOrder = 4;
    this.rings = [];
    for (let i = 0; i < count; i++) {
      this.rings.push({ active: false, pos: new THREE.Vector3(), t: 0, dur: 0.5, r0: 0.5, r1: 3, color: new THREE.Color(), delay: 0, y: 0.16, widthBase: 1 });
      this.ringMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.ringMesh.setColorAt(i, _c.set(0xffffff));
    }
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.ringMesh);
    this._ringCursor = 0;
  }

  spawnRing(x, y, z, opts = {}) {
    const r = this.rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % this.rings.length;
    r.active = true; r.pos.set(x, y, z); r.t = 0;
    r.dur = opts.dur ?? 0.55; r.r0 = opts.r0 ?? 0.4; r.r1 = opts.r1 ?? 4;
    r.delay = opts.delay ?? 0; r.color.set(opts.color ?? 0xffffff); r.y = opts.y ?? 0.16;
    r.widthBase = opts.width ?? 1;
    return r;
  }

  _initSparks() {
    // Fixed pool shared by event bursts; ambient cap is enforced globally.
    this.sparkMax = 48;
    const pos = new Float32Array(this.sparkMax * 3), col = new Float32Array(this.sparkMax * 3);
    for (let i = 0; i < this.sparkMax; i++) pos[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 0.55, map: this.glowTex, vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false, alphaTest: 0.01,
    });
    this.sparkPoints = new THREE.Points(geo, mat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.renderOrder = 5;
    this.scene.add(this.sparkPoints);
    this.sparks = [];
    for (let i = 0; i < this.sparkMax; i++) this.sparks.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), max: 1, life: 0, color: new THREE.Color(), drag: 1.6, grav: 8, size: 1 });
    this._sparkCursor = 0;
  }

  burst(x, y, z, color = 0xffffff, count = 16, speed = 9, opts = {}) {
    const up = opts.up ?? 3, life = opts.life ?? 0.55, grav = opts.grav ?? 12, drag = opts.drag ?? 1.2;
    const c = _c.set(color);
    const capLeft = Math.max(0, this.currentParticleCap() - this.activeParticles);
    const n = Math.min(this._scaledCount(count, 48), capLeft);
    for (let k = 0; k < n; k++) {
      const s = this.sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % this.sparkMax;
      this._claimSlot(s); s.life = 0; s.max = life * (0.65 + Math.random() * 0.7);
      s.pos.set(x, y, z);
      const a = Math.random() * TAU, el = Math.random() * 1.4 - 0.2, sp = speed * (0.35 + Math.random() * 0.8);
      s.vel.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp + up, Math.sin(a) * Math.cos(el) * sp);
      s.color.copy(_c2.set(opts.color2 || color)).lerp(c, Math.random());
      s.grav = grav; s.drag = drag; s.size = 1;
    }
  }

  _initDust() {
    // Fixed pool shared by event dust/smoke plumes.
    this.dustMax = 48;
    const pos = new Float32Array(this.dustMax * 3), col = new Float32Array(this.dustMax * 3);
    for (let i = 0; i < this.dustMax; i++) pos[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 2.4, map: this.glowTex, vertexColors: true, transparent: true, opacity: 0.42,
      depthWrite: false, sizeAttenuation: true, toneMapped: false, alphaTest: 0.01,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.dustPoints.renderOrder = 3;
    this.scene.add(this.dustPoints);
    this.dust = [];
    for (let i = 0; i < this.dustMax; i++) this.dust.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), max: 1, life: 0, color: new THREE.Color(), grow: 1 });
    this._dustCursor = 0;
  }

  dustPuff(x, y, z, count = 8, opts = {}) {
    const color = opts.color ?? 0xcfc6b8;
    const capLeft = Math.max(0, this.currentParticleCap() - this.activeParticles);
    const n = Math.min(this._scaledCount(count, 48), capLeft);
    for (let k = 0; k < n; k++) {
      const s = this.dust[this._dustCursor];
      this._dustCursor = (this._dustCursor + 1) % this.dustMax;
      this._claimSlot(s); s.life = 0; s.max = (opts.life ?? 1.5) * (0.6 + Math.random() * 0.8);
      const rad = opts.radius ?? 1.2, a = Math.random() * TAU;
      s.pos.set(x + Math.cos(a) * rad * Math.random(), y + Math.random() * 0.5, z + Math.sin(a) * rad * Math.random());
      const sp = (opts.speed ?? 2.2) * (0.2 + Math.random() * 0.8);
      s.vel.set(Math.cos(a) * sp, (opts.up ?? 1.4) * (0.4 + Math.random() * 0.8), Math.sin(a) * sp);
      s.color.set(color).multiplyScalar(0.75 + Math.random() * 0.35);
      s.grow = opts.grow ?? 1.8;
    }
  }

  // ------------------------------------------------------------ hazard particles
  // Shared 40-particle pool for all staged disaster, work and reconstruction
  // effects (steam, water jets, foam, embers, smoke, sparks).
  _initHazard() {
    this.hazardMax = 60;
    const pos = new Float32Array(this.hazardMax * 3), col = new Float32Array(this.hazardMax * 3);
    for (let i = 0; i < this.hazardMax; i++) pos[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 0.62, map: this.glowTex, vertexColors: true, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false, alphaTest: 0.01,
    });
    this.hazardPoints = new THREE.Points(geo, mat);
    this.hazardPoints.frustumCulled = false;
    this.hazardPoints.renderOrder = 5;
    this.scene.add(this.hazardPoints);
    this.hazards = [];
    for (let i = 0; i < this.hazardMax; i++) {
      this.hazards.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), max: 1, life: 0, color: new THREE.Color(), grav: 0, drag: 1, fade: 1 });
    }
    this._hazardCursor = 0;
  }

  emitParticle(x, y, z, vx, vy, vz, opts = {}) {
    if (this.activeParticles >= this.currentParticleCap()) return null;
    const p = this.hazards[this._hazardCursor];
    this._hazardCursor = (this._hazardCursor + 1) % this.hazardMax;
    this._claimSlot(p); p.life = 0; p.max = (opts.life ?? 0.8) * (0.7 + Math.random() * 0.6);
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.color.set(opts.color ?? 0xffffff).multiplyScalar(opts.bright ?? 1.05);
    p.grav = opts.grav ?? 0;
    p.drag = opts.drag ?? 1.4;
    p.fade = opts.fade ?? 1;
    return p;
  }

  _spreadEmit(count, x, y, z, baseVx, baseVy, baseVz, spread, opts) {
    const capLeft = Math.max(0, this.currentParticleCap() - this.activeParticles);
    const n = Math.min(this._scaledCount(count, this.hazardMax), capLeft);
    for (let i = 0; i < n; i++) {
      const jx = (Math.random() - 0.5) * spread, jy = (Math.random() - 0.5) * spread, jz = (Math.random() - 0.5) * spread;
      this.emitParticle(
        x + jx * 0.35, y + Math.abs(jy) * 0.15, z + jz * 0.35,
        baseVx + jx, baseVy + jy, baseVz + jz,
        opts,
      );
    }
  }

  steam(x, y, z, count = 2) {
    this._spreadEmit(count, x, y, z, 0, 1.5, 0, 0.55, { color: 0xeaf7ff, life: 1.1, grav: -0.55, drag: 1.6, bright: 0.9 });
  }

  waterJet(x, y, z, dx, dy, dz, count = 2, spread = 1.0) {
    const n = Math.min(this._scaledCount(count, 12), Math.max(0, this.currentParticleCap() - this.activeParticles));
    for (let i = 0; i < n; i++) {
      const sp = 10 + Math.random() * 4;
      const j = (Math.random() - 0.5) * spread;
      this.emitParticle(
        x + (Math.random() - 0.5) * 0.15, y + (Math.random() - 0.5) * 0.12, z + (Math.random() - 0.5) * 0.15,
        dx * sp + j * 0.8, dy * sp + 1.6 + Math.random() * 1.2, dz * sp + j * 0.8,
        { color: Math.random() < 0.35 ? 0xffffff : 0x75d6ff, life: 0.75, grav: 9.5, drag: 0.15, bright: 1.15 },
      );
    }
  }

  foam(x, y, z, count = 3, opts = {}) {
    const n = Math.min(this._scaledCount(count, 12), Math.max(0, this.currentParticleCap() - this.activeParticles));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = (opts.speed ?? 1.8) * (0.4 + Math.random());
      this.emitParticle(
        x + (Math.random() - 0.5) * (opts.spread ?? 2.0), y + Math.random() * 0.5, z + (Math.random() - 0.5) * (opts.spread ?? 2.0),
        (opts.vx ?? 0) + Math.cos(a) * sp, 1.0 + Math.random() * 1.8, (opts.vz ?? 0) + Math.sin(a) * sp,
        { color: Math.random() < 0.4 ? 0xffffff : 0x9fe6ff, life: 1.0, grav: 2.2, drag: 1.1, bright: 1.0 },
      );
    }
  }

  ember(x, y, z, count = 2) {
    this._spreadEmit(count, x, y, z, 0, 1.7, 0, 1.4, { color: 0xff8a3d, life: 1.0, grav: -0.4, drag: 1.0 });
  }

  smoke(x, y, z, count = 2, opts = {}) {
    this.smokeSprite(x, y, z, count, opts);
  }

  // Bright buoyant flames, distinct from drifting dark smoke.
  fire(x, y, z, count = 2, opts = {}) {
    const spread = opts.spread ?? 0.45, speed = opts.speed ?? 1.1;
    const palette = opts.colors ?? [0xffd166, 0xff9a3d, 0xff5a2a];
    for (let i = 0; i < this._scaledCount(count, 8); i++) {
      if (!this.canEmit()) return;
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * spread;
      const life = (opts.life ?? 0.7) * (0.65 + Math.random() * 0.7);
      this.emitParticle(
        x + Math.cos(a) * r, y + Math.random() * 0.2, z + Math.sin(a) * r,
        (Math.random() - 0.5) * speed + (opts.vx ?? 0), 1.6 + Math.random() * (opts.up ?? 2.6), (Math.random() - 0.5) * speed + (opts.vz ?? 0),
        { color: palette[(Math.random() * palette.length) | 0], life, grav: -1.4, drag: 0.55, bright: 1.35, fade: 0.85 },
      );
    }
  }

  sparkPuff(x, y, z, count = 4, color = 0xffd166) {
    const n = Math.min(this._scaledCount(count, 12), Math.max(0, this.currentParticleCap() - this.activeParticles));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = 2 + Math.random() * 3.5;
      this.emitParticle(x, y, z, Math.cos(a) * sp, 1.5 + Math.random() * 2.5, Math.sin(a) * sp, {
        color, life: 0.45, grav: 7, drag: 0.8, bright: 1.3,
      });
    }
  }

  tear(x, y, z) {
    this.emitParticle(x, y, z, (Math.random() - 0.5) * 0.25, -0.6, (Math.random() - 0.5) * 0.25, {
      color: 0x8fd6ff, life: 0.65, grav: 5, drag: 0.3, bright: 0.95,
    });
  }

  // ---------------------------------------------------- volumetric smoke pool
  _initSmokeSprites() {
    this.smokeMax = 72;
    const N = this.smokeMax;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    const size = new Float32Array(N), alpha = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3 + 1] = -999; alpha[i] = 0; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: makeSmokeTexture() } },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 aColor;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * (360.0 / max(0.4, -mv.z)), 1.0, 280.0);
        }`,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          float a = t.a * vAlpha;
          if (a < 0.008) discard;
          gl_FragColor = vec4(vColor, a);
        }`,
      transparent: true, depthWrite: false, depthTest: true,
    });
    this.smokePoints = new THREE.Points(geo, mat);
    this.smokePoints.frustumCulled = false;
    this.smokePoints.renderOrder = 3;
    this.scene.add(this.smokePoints);
    this.smokeSprites = [];
    for (let i = 0; i < N; i++) {
      this.smokeSprites.push({
        active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, max: 1,
        size0: 1, size1: 3, color0: new THREE.Color(), color1: new THREE.Color(),
        alpha: 0.6, drag: 1, rise: 1.5, turb: 0.4, phase: Math.random() * TAU,
      });
    }
    this._smokeCursor = 0;
  }

  _emitSmoke(x, y, z, opts = {}) {
    if (!this.canEmit()) return null;
    const s = this.smokeSprites[this._smokeCursor];
    this._smokeCursor = (this._smokeCursor + 1) % this.smokeMax;
    this._claimSlot(s);
    s.life = 0;
    s.max = (opts.life ?? 2.4) * (0.72 + Math.random() * 0.55);
    s.pos.set(x, y, z);
    const sp = (opts.speed ?? 0.55) * (0.25 + Math.random() * 0.85);
    const a = opts.dir != null ? opts.dir + (Math.random() - 0.5) * (opts.spreadAngle ?? TAU) : Math.random() * TAU;
    s.vel.set(
      (opts.vx ?? 0) + Math.cos(a) * sp,
      (opts.up ?? 1.5) * (0.55 + Math.random() * 0.8) + (opts.vy ?? 0),
      (opts.vz ?? 0) + Math.sin(a) * sp,
    );
    s.size0 = (opts.size0 ?? 1.35) * (0.75 + Math.random() * 0.5);
    s.size1 = (opts.size1 ?? 4.2) * (0.75 + Math.random() * 0.55);
    s.alpha = (opts.alpha ?? 0.62) * (0.8 + Math.random() * 0.4);
    s.drag = opts.drag ?? 0.85;
    s.rise = opts.rise ?? 1.35;
    s.turb = opts.turb ?? 0.35;
    const base = opts.color ?? 0x6b645e;
    const tail = opts.color2 ?? base;
    s.color0.set(base);
    s.color1.set(tail);
    return s;
  }

  // Volumetric smoke sprites that rise, expand and dissipate. Used for blast
  // residue, burning structures, tornado debris and tsunami spray.
  smokeSprite(x, y, z, count = 2, opts = {}) {
    const n = this._scaledCount(count, 12);
    for (let i = 0; i < n; i++) {
      if (!this.canEmit()) return;
      const rad = (opts.radius ?? 0.7) * Math.sqrt(Math.random());
      const a = Math.random() * TAU;
      this._emitSmoke(
        x + Math.cos(a) * rad, y + Math.random() * 0.25, z + Math.sin(a) * rad,
        {
          ...opts,
          speed: opts.speed ?? 0.55,
          size0: (opts.size0 ?? 1.35) * (0.7 + Math.random() * 0.6),
          size1: (opts.size1 ?? 4.2) * (0.7 + Math.random() * 0.6),
        },
      );
    }
  }

  // Instantaneous blast column: bright core, rolling smoke puffs and sparks.
  smokeColumn(x, y, z, opts = {}) {
    const height = opts.height ?? 5;
    const puffs = opts.puffs ?? 6;
    const color = opts.color ?? 0x5b5550;
    for (let i = 0; i < puffs; i++) {
      if (!this.canEmit()) break;
      const t = i / Math.max(1, puffs - 1);
      this._emitSmoke(x + rand(-0.6, 0.6), y + t * height * 0.35, z + rand(-0.6, 0.6), {
        life: (opts.life ?? 3.0) * (0.7 + Math.random() * 0.5),
        up: 1.4 + t * 1.8, rise: 1.4, size0: 1.6 + t * 1.2, size1: 4.5 + t * 2.5,
        alpha: 0.62 * (1 - t * 0.35), color, color2: opts.color2 ?? 0x3c3835,
        speed: 0.7, turb: 0.5, radius: 0.8,
      });
    }
  }

  // ------------------------------------------------------- shockwave & light
  _initShockwaves() {
    this.shockwaves = [];
    const geo = new THREE.SphereGeometry(1, 16, 9);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 5;
      this.scene.add(mesh);
      this.shockwaves.push({ mesh, mat, active: false, t: 0, dur: 0.55, r0: 0.4, r1: 8, squash: 0.62, color: new THREE.Color(), peak: 0.5 });
    }
  }

  spawnShockwave(x, y, z, radius = 6, opts = {}) {
    const sw = this.shockwaves.find(v => !v.active) || this.shockwaves[0];
    sw.active = true; sw.t = 0;
    sw.dur = opts.dur ?? 0.55;
    sw.r0 = opts.r0 ?? 0.35;
    sw.r1 = opts.r1 ?? radius;
    sw.squash = opts.squash ?? 0.62;
    sw.peak = opts.opacity ?? 0.5;
    sw.color.set(opts.color ?? 0xffffff);
    sw.mat.color.copy(sw.color);
    sw.mesh.position.set(x, y + (opts.yOff ?? 0.1), z);
    sw.mesh.scale.setScalar(sw.r0);
    sw.mesh.visible = true;
    return sw;
  }

  _initFakeLights() {
    this.pointLights = [];
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 26, 1.6);
      light.position.set(0, -999, 0);
      this.scene.add(light);
      this.pointLights.push({ light, active: false, t: 0, dur: 0.4, peak: 0, radius: 24 });
    }
    this.glowPool = [];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTex, color: 0xffffff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false; sprite.renderOrder = 6;
      this.scene.add(sprite);
      this.glowPool.push({ sprite, mat, active: false, t: 0, dur: 0.4, peak: 0.65, max: 10, grow: 1.6 });
    }
  }

  // Pooled fake light: one short-lived PointLight plus additive glow sprites so
  // impacts visibly illuminate nearby walls and ground without paying for
  // permanent lighting.
  spawnFakeLight(x, y, z, color = 0xffb066, opts = {}) {
    const dur = opts.dur ?? 0.45;
    const lightSlot = this.pointLights.find(v => !v.active) || this.pointLights[0];
    lightSlot.active = true; lightSlot.t = 0; lightSlot.dur = dur;
    lightSlot.peak = opts.intensity ?? 12;
    lightSlot.radius = opts.radius ?? 24;
    lightSlot.light.color.set(color);
    lightSlot.light.distance = lightSlot.radius;
    lightSlot.light.intensity = lightSlot.peak;
    lightSlot.light.position.set(x, y + 0.6, z);

    const count = this.effectScale < 0.7 ? 1 : (opts.glows ?? 2);
    for (let i = 0; i < count; i++) {
      const g = this.glowPool.find(v => !v.active) || this.glowPool[0];
      g.active = true; g.t = 0; g.dur = dur * (1 + i * 0.35);
      g.peak = (i === 0 ? 0.8 : 0.45) * (opts.glow ?? 1);
      g.max = (opts.radius ?? 8) * (i === 0 ? 0.75 : 1.25);
      g.grow = 1.9;
      g.mat.color.set(color);
      g.sprite.position.set(x, y + (i === 0 ? 0.5 : 0.2), z);
      g.sprite.scale.setScalar(g.max * 0.3);
      g.sprite.visible = true;
    }
  }

  _initGroundMarks() {
    this.groundMarkMax = 32;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: makeScorchTexture(), transparent: true, opacity: 0.86, depthWrite: false,
      color: 0xffffff, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.groundMarkMesh = new THREE.InstancedMesh(geo, mat, this.groundMarkMax);
    this.groundMarkMesh.frustumCulled = false;
    this.groundMarkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.groundMarkMesh.renderOrder = 1;
    this.groundMarks = [];
    for (let i = 0; i < this.groundMarkMax; i++) {
      this.groundMarks.push({ active: false, t: 0, life: 12, x: 0, y: 0, z: 0, size: 4, rot: 0, color: new THREE.Color(0xffffff) });
      this.groundMarkMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.groundMarkMesh.setColorAt(i, _c.set(0xffffff));
    }
    this.scene.add(this.groundMarkMesh);
    this._groundMarkCursor = 0;
  }

  spawnGroundMark(x, y, z, radius = 4, opts = {}) {
    const g = this.groundMarks[this._groundMarkCursor];
    this._groundMarkCursor = (this._groundMarkCursor + 1) % this.groundMarkMax;
    g.active = true; g.t = 0;
    g.life = opts.life ?? 14;
    g.x = x; g.y = y + 0.045; g.z = z;
    g.size = radius * (opts.scale ?? 1.15);
    g.rot = opts.rot ?? Math.random() * TAU;
    g.color.set(opts.color ?? 0xffffff);
    const idx = this.groundMarks.indexOf(g);
    this.groundMarkMesh.setColorAt(idx, g.color);
    if (this.groundMarkMesh.instanceColor) this.groundMarkMesh.instanceColor.needsUpdate = true;
    return g;
  }

  _initFlashes() {
    this.flashes = [];
    const geo = new THREE.SphereGeometry(1, 14, 10);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false, fog: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 6;
      this.scene.add(mesh);
      this.flashes.push({ mesh, mat, active: false, t: 0, dur: 0.3, max: 5, color: new THREE.Color(0xffffff) });
    }
  }

  spawnFlash(x, y, z, color = 0xffffff, radius = 6, dur = 0.32) {
    const f = this.flashes.find(v => !v.active) || this.flashes[0];
    f.active = true; f.t = 0; f.dur = dur; f.max = radius;
    f.color.set(color); f.mat.color.set(color); f.mat.opacity = 0.95;
    f.mesh.position.set(x, y, z);
    f.mesh.scale.setScalar(radius * 0.3);
    f.mesh.visible = true;
    return f;
  }

  _initMushrooms() {
    this.mushrooms = [];
    const stemGeo = new THREE.CylinderGeometry(0.34, 0.62, 1, 10, 1, true);
    const capGeo = new THREE.SphereGeometry(1, 12, 8);
    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      const stemMat = new THREE.MeshBasicMaterial({ color: 0xc7b199, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const capMat = new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const capMat2 = new THREE.MeshBasicMaterial({ color: 0xffe07a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
      const stem = new THREE.Mesh(stemGeo, stemMat);
      const cap = new THREE.Mesh(capGeo, capMat);
      const cap2 = new THREE.Mesh(capGeo, capMat2);
      group.add(stem, cap, cap2);
      group.visible = false;
      this.scene.add(group);
      this.mushrooms.push({ group, stem, cap, cap2, stemMat, capMat, capMat2, active: false, t: 0, dur: 2.6, height: 10, radius: 5 });
    }
  }

  spawnMushroom(x, y, z, color = 0xff8a3d, opts = {}) {
    const m = this.mushrooms.find(v => !v.active) || this.mushrooms[0];
    m.active = true; m.t = 0; m.dur = opts.dur ?? 2.6; m.height = opts.height ?? 11; m.radius = opts.radius ?? 5.5;
    m.group.position.set(x, y, z);
    m.group.visible = true;
    m.stemMat.color.set(opts.stemColor ?? 0xb9a48f);
    m.capMat.color.set(color);
    m.capMat2.color.set(opts.coreColor ?? 0xffe07a);
    m.stem.scale.set(0.7, 1, 0.7); m.stem.position.y = 0.5;
    m.cap.scale.setScalar(0.3); m.cap.position.y = 1;
    m.cap2.scale.setScalar(0.2); m.cap2.position.y = 1;
    return m;
  }

  _initCracks() {
    this.crackMax = 40;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false });
    this.crackMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.04, 1), mat, this.crackMax);
    this.crackMesh.frustumCulled = false;
    this.crackMesh.renderOrder = 2;
    this.cracks = [];
    for (let i = 0; i < this.crackMax; i++) {
      this.cracks.push({ active: false, life: 0, max: 1, x: 0, y: 0, z: 0, yaw: 0, len: 2, wid: 0.16, color: new THREE.Color(0x16161f) });
      this.crackMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.crackMesh.setColorAt(i, _c.set(0x16161f));
    }
    this.crackMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.crackMesh);
    this._crackCursor = 0;
  }

  spawnCrack(x, y, z, yaw = 0, len = 3.2, wid = 0.18, life = 9) {
    const c = this.cracks[this._crackCursor];
    this._crackCursor = (this._crackCursor + 1) % this.crackMax;
    c.active = true; c.life = 0; c.max = life;
    c.x = x; c.y = y + 0.035; c.z = z; c.yaw = yaw; c.len = len; c.wid = wid;
    c.color.setHex(0x14141d);
    return c;
  }

  // Short-lived jagged lightning arcs (for the speedster).
  _initBolts() {
    this.boltMax = 10;
    this.bolts = [];
    const mat = new THREE.LineBasicMaterial({ color: 0x7ef3ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    for (let i = 0; i < this.boltMax; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const line = new THREE.Line(geo, mat.clone());
      line.frustumCulled = false; line.visible = false; line.renderOrder = 5;
      this.scene.add(line);
      this.bolts.push({ line, life: 0, max: 0.25, color: new THREE.Color(0x7ef3ff) });
    }
    this._boltCursor = 0;
  }

  bolt(x1, y1, z1, x2, y2, z2, opts = {}) {
    const b = this.bolts[this._boltCursor];
    this._boltCursor = (this._boltCursor + 1) % this.bolts.length;
    const arr = b.line.geometry.attributes.position.array;
    const segs = 11;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const jag = i === 0 || i === segs ? 0 : 0.45 * (Math.random() - 0.5) * (opts.jag ?? 1);
      arr[i * 3] = x1 + (x2 - x1) * t + jag * (Math.random() - 0.5);
      arr[i * 3 + 1] = y1 + (y2 - y1) * t + jag * Math.random();
      arr[i * 3 + 2] = z1 + (z2 - z1) * t + jag * (Math.random() - 0.5);
    }
    b.line.geometry.attributes.position.needsUpdate = true;
    b.life = 0; b.max = opts.life ?? 0.22;
    b.line.visible = true;
    b.line.material.color.set(opts.color ?? 0x7ef3ff);
    b.line.material.opacity = 0.95;
    if (opts.width) { /* line width unsupported in most WebGL */ }
  }

  spawnBlackHole(opts = {}) {
    const radius = opts.radius ?? 11, duration = opts.duration ?? 7.5;
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x04010c }));
    core.renderOrder = 2; group.add(core);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.055, 8, 48), new THREE.MeshBasicMaterial({ color: opts.color ?? 0xb57bff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    rim.rotation.x = Math.PI * 0.46; group.add(rim);
    const rim2 = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.035, 8, 48), new THREE.MeshBasicMaterial({ color: 0x6fd6ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    rim2.rotation.x = Math.PI * 0.56; rim2.rotation.y = 0.5; group.add(rim2);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: opts.color ?? 0xb57bff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    halo.scale.set(5.2, 5.2, 1); group.add(halo);
    const diskGeo = new THREE.RingGeometry(1.25, 2.15, 48, 1);
    // radial gradient for the accretion disk using vertex colors
    const pos = diskGeo.attributes.position; const colors = new Float32Array(pos.count * 3);
    const cc = new THREE.Color(opts.color ?? 0xb57bff), inner = new THREE.Color(0xffd9ff), dark = new THREE.Color(0x24003d);
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i), pos.getY(i));
      const t = clamp((d - 1.25) / 0.9, 0, 1);
      _c.copy(inner).lerp(cc, Math.min(1, t * 2.2)).lerp(dark, clamp((t - 0.35) / 0.65, 0, 1));
      colors[i * 3] = _c.r; colors[i * 3 + 1] = _c.g; colors[i * 3 + 2] = _c.b;
    }
    diskGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const disk = new THREE.Mesh(diskGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    disk.rotation.x = -Math.PI / 2 + 0.28; disk.rotation.z = 0.2; group.add(disk);
    this.scene.add(group);
    const bh = {
      x: opts.x ?? 0, z: opts.z ?? 0, radius, duration, age: 0, dead: false, power: opts.power ?? 1,
      tick: 0, coreRadius: opts.coreRadius ?? Math.min(3.4, radius * 0.27), group, core, rim, rim2, halo, disk,
      tickDamage: opts.tickDamage ?? null, owner: opts.owner ?? 'tool', color: opts.color ?? '#b57bff',
    };
    this.blackHoles.push(bh);
    return bh;
  }

  shake(amp, dur = 0.45) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeDur = Math.max(dur, 0.01);
    this.shakeTime = this.shakeDur;
  }

  getShakeOffset(out) {
    if (this.shakeTime <= 0) return out.set(0, 0, 0);
    const k = this.shakeTime / this.shakeDur;
    const a = this.shakeAmp * k * k;
    const t = performance.now() * 0.001;
    return out.set(Math.sin(t * 71) * a, Math.sin(t * 93 + 1.3) * a, Math.sin(t * 57 + 2.1) * a);
  }

  clearTransient() {
    for (const bh of this.blackHoles) { this.scene.remove(bh.group); bh.dead = true; }
    this.blackHoles.length = 0;
    // Reset every pooled visual completely, not just its active flag, so no
    // stale ring/sprite/particle stays frozen on screen after rebuilding.
    for (const r of this.rings) r.active = false;
    for (let i = 0; i < this.rings.length; i++) this.ringMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    this.ringMesh.instanceMatrix.needsUpdate = true;
    for (const s of this.sparks) s.active = false;
    for (const d of this.dust) d.active = false;
    for (const h of this.hazards) h.active = false;
    for (const sm of this.smokeSprites) sm.active = false;
    for (const sw of this.shockwaves) { sw.active = false; sw.mesh.visible = false; }
    for (const l of this.pointLights) { l.active = false; l.light.intensity = 0; l.light.position.set(0, -999, 0); }
    for (const g of this.glowPool) { g.active = false; g.sprite.visible = false; }
    for (let i = 0; i < this.groundMarks.length; i++) {
      this.groundMarks[i].active = false;
      this.groundMarkMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }
    this.groundMarkMesh.instanceMatrix.needsUpdate = true;
    const clearPoints = (points) => {
      const pos = points.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.array[i * 3 + 1] = -999;
      pos.needsUpdate = true;
    };
    clearPoints(this.sparkPoints);
    clearPoints(this.dustPoints);
    clearPoints(this.hazardPoints);
    this._sparksWereActive = false;
    this._dustWereActive = false;
    this._hazWereActive = false;
    if (this.smokePoints) {
      const a = this.smokePoints.geometry.attributes;
      for (let i = 0; i < this.smokeSprites.length; i++) { a.position.array[i * 3 + 1] = -999; a.aAlpha.array[i] = 0; }
      a.position.needsUpdate = true; a.aAlpha.needsUpdate = true;
    }
    this._smokeWereActive = false;
    for (const b of this.bolts) { b.life = 0; b.line.visible = false; }
    for (const f of this.flashes) { f.active = false; f.mesh.visible = false; }
    for (const m of this.mushrooms) { m.active = false; m.group.visible = false; }
    for (let i = 0; i < this.cracks.length; i++) {
      this.cracks[i].active = false;
      this.crackMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }
    this.crackMesh.instanceMatrix.needsUpdate = true;
    this.shakeTime = 0;
    this.shakeAmp = 0;
    this.eventTimer = 0; this.eventActive = false; this.eventKind = null;
    this.activeParticles = 0;
    this.particleCap = this.currentParticleCap();
  }

  update(dt, time) {
    if (this.eventTimer > 0) {
      this.eventTimer -= dt;
      if (this.eventTimer <= 0) {
        this.eventTimer = 0;
        this.eventActive = false;
        this.eventKind = null;
      }
    }
    // rings
    let ringsDirty = false;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      ringsDirty = true;
      if (r.delay > 0) { r.delay -= dt; _m.makeScale(0, 0, 0); this.ringMesh.setMatrixAt(i, _m); continue; }
      r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) { r.active = false; _m.makeScale(0, 0, 0); this.ringMesh.setMatrixAt(i, _m); continue; }
      const e = 1 - Math.pow(1 - u, 3);
      const rad = r.r0 + (r.r1 - r.r0) * e;
      const fade = Math.pow(1 - u, 1.4);
      _p.set(r.pos.x, r.y, r.pos.z);
      _s.set(rad, 1, rad);
      _m.compose(_p, _q.identity(), _s);
      this.ringMesh.setMatrixAt(i, _m);
      _c.copy(r.color).multiplyScalar(fade);
      this.ringMesh.setColorAt(i, _c);
    }
    if (ringsDirty) {
      this.ringMesh.instanceMatrix.needsUpdate = true;
      if (this.ringMesh.instanceColor) this.ringMesh.instanceColor.needsUpdate = true;
    }
    // sparks
    const sp = this.sparkPoints.geometry.attributes;
    let anySpark = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      anySpark = true;
      s.life += dt;
      if (s.life >= s.max) { s.active = false; sp.position.array[i * 3 + 1] = -999; continue; }
      s.vel.y -= s.grav * dt;
      s.vel.multiplyScalar(Math.exp(-s.drag * dt));
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.05) { s.pos.y = 0.05; s.vel.y = Math.abs(s.vel.y) * 0.35; }
      sp.position.array[i * 3] = s.pos.x; sp.position.array[i * 3 + 1] = s.pos.y; sp.position.array[i * 3 + 2] = s.pos.z;
      const f = 1 - s.life / s.max;
      _c.copy(s.color).multiplyScalar(f * 1.4);
      sp.color.array[i * 3] = _c.r; sp.color.array[i * 3 + 1] = _c.g; sp.color.array[i * 3 + 2] = _c.b;
    }
    if (anySpark || this._sparksWereActive) {
      sp.position.needsUpdate = true; sp.color.needsUpdate = true;
    }
    this._sparksWereActive = anySpark;
    // dust
    const du = this.dustPoints.geometry.attributes;
    let anyDust = false;
    for (let i = 0; i < this.dust.length; i++) {
      const d = this.dust[i];
      if (!d.active) continue;
      anyDust = true;
      d.life += dt;
      if (d.life >= d.max) { d.active = false; du.position.array[i * 3 + 1] = -999; continue; }
      d.vel.y += 0.6 * dt;
      d.vel.x *= Math.exp(-1.2 * dt); d.vel.z *= Math.exp(-1.2 * dt);
      d.pos.addScaledVector(d.vel, dt);
      du.position.array[i * 3] = d.pos.x; du.position.array[i * 3 + 1] = d.pos.y; du.position.array[i * 3 + 2] = d.pos.z;
      const f = 1 - d.life / d.max;
      const a = Math.sin(Math.min(1, (d.life / d.max) * 4) * Math.PI / 2) * f;
      _c.copy(d.color).multiplyScalar(a);
      du.color.array[i * 3] = _c.r; du.color.array[i * 3 + 1] = _c.g; du.color.array[i * 3 + 2] = _c.b;
    }
    if (anyDust || this._dustWereActive) { du.position.needsUpdate = true; du.color.needsUpdate = true; }
    this._dustWereActive = anyDust;
    // hazard particles
    const ha = this.hazardPoints.geometry.attributes;
    let anyHaz = false;
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (!h.active) continue;
      anyHaz = true;
      h.life += dt;
      if (h.life >= h.max) { h.active = false; ha.position.array[i * 3 + 1] = -999; continue; }
      h.vel.y -= h.grav * dt;
      h.vel.multiplyScalar(Math.exp(-h.drag * dt));
      h.pos.addScaledVector(h.vel, dt);
      ha.position.array[i * 3] = h.pos.x; ha.position.array[i * 3 + 1] = h.pos.y; ha.position.array[i * 3 + 2] = h.pos.z;
      const f = 1 - h.life / h.max;
      _c.copy(h.color).multiplyScalar(f * h.fade);
      ha.color.array[i * 3] = _c.r; ha.color.array[i * 3 + 1] = _c.g; ha.color.array[i * 3 + 2] = _c.b;
    }
    if (anyHaz || this._hazWereActive) { ha.position.needsUpdate = true; ha.color.needsUpdate = true; }
    this._hazWereActive = anyHaz;
    // volumetric smoke sprites (rising, expanding, dissipating)
    {
      const sa = this.smokePoints.geometry.attributes;
      let anySmoke = false;
      for (let i = 0; i < this.smokeSprites.length; i++) {
        const sm = this.smokeSprites[i];
        if (!sm.active) continue;
        anySmoke = true;
        sm.life += dt;
        if (sm.life >= sm.max) {
          sm.active = false;
          sa.position.array[i * 3 + 1] = -999;
          sa.aAlpha.array[i] = 0;
          continue;
        }
        const t = sm.life / sm.max;
        sm.vel.y += sm.rise * dt;
        const dragK = Math.exp(-sm.drag * dt);
        sm.vel.x *= dragK; sm.vel.z *= dragK;
        sm.pos.x += (sm.vel.x + Math.sin(sm.life * 1.7 + sm.phase) * sm.turb) * dt;
        sm.pos.y += sm.vel.y * dt;
        sm.pos.z += (sm.vel.z + Math.cos(sm.life * 1.3 + sm.phase * 1.7) * sm.turb) * dt;
        const e = 1 - Math.pow(1 - t, 2);
        const size = sm.size0 + (sm.size1 - sm.size0) * e;
        const fadeIn = Math.min(1, t * 6.5);
        const fadeOut = Math.pow(1 - t, 1.35);
        _c.copy(sm.color0).lerp(sm.color1, t);
        sa.position.array[i * 3] = sm.pos.x;
        sa.position.array[i * 3 + 1] = sm.pos.y;
        sa.position.array[i * 3 + 2] = sm.pos.z;
        sa.aColor.array[i * 3] = _c.r;
        sa.aColor.array[i * 3 + 1] = _c.g;
        sa.aColor.array[i * 3 + 2] = _c.b;
        sa.aSize.array[i] = size;
        sa.aAlpha.array[i] = sm.alpha * fadeIn * fadeOut;
      }
      if (anySmoke || this._smokeWereActive) {
        sa.position.needsUpdate = true; sa.aColor.needsUpdate = true;
        sa.aSize.needsUpdate = true; sa.aAlpha.needsUpdate = true;
      }
      this._smokeWereActive = anySmoke;
    }
    // shockwaves (expanding additive shells)
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.t += dt;
      const u = sw.t / sw.dur;
      if (u >= 1) { sw.active = false; sw.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - u, 2.4);
      const rad = sw.r0 + (sw.r1 - sw.r0) * e;
      sw.mesh.scale.set(rad, rad * sw.squash, rad);
      sw.mat.opacity = Math.pow(1 - u, 1.6) * sw.peak * (this.effectScale < 0.7 ? 0.65 : 1);
    }
    // fake lights (short-lived point lights + additive glow sprites)
    for (const l of this.pointLights) {
      if (!l.active) continue;
      l.t += dt;
      const u = l.t / l.dur;
      if (u >= 1) { l.active = false; l.light.intensity = 0; l.light.position.set(0, -999, 0); continue; }
      l.light.intensity = l.peak * Math.pow(1 - u, 2);
    }
    for (const g of this.glowPool) {
      if (!g.active) continue;
      g.t += dt;
      const u = g.t / g.dur;
      if (u >= 1) { g.active = false; g.sprite.visible = false; continue; }
      const e = 1 - Math.pow(1 - u, 2);
      g.sprite.scale.setScalar(g.max * (0.35 + 0.85 * e));
      g.mat.opacity = g.peak * Math.pow(1 - u, 1.6);
    }
    // lingering ground scorch marks
    {
      let gmDirty = false;
      for (let i = 0; i < this.groundMarks.length; i++) {
        const g = this.groundMarks[i];
        if (!g.active) continue;
        gmDirty = true;
        g.t += dt;
        if (g.t >= g.life) {
          g.active = false;
          this.groundMarkMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
          continue;
        }
        const fade = g.t > g.life - 1.4 ? clamp((g.life - g.t) / 1.4, 0, 1) : 1;
        const intro = Math.min(1, g.t / 0.16);
        const size = g.size * (0.55 + 0.45 * intro) * fade;
        _p.set(g.x, g.y, g.z);
        _q.setFromAxisAngle(_s.set(0, 1, 0), g.rot);
        _s.set(size, 1, size);
        _m.compose(_p, _q, _s);
        this.groundMarkMesh.setMatrixAt(i, _m);
      }
      if (gmDirty) this.groundMarkMesh.instanceMatrix.needsUpdate = true;
    }
    // flashes
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      const u = f.t / f.dur;
      if (u >= 1) { f.active = false; f.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - u, 3);
      f.mesh.scale.setScalar(f.max * (0.25 + 0.85 * e));
      f.mat.opacity = 0.95 * Math.pow(1 - u, 1.6);
    }
    // mushroom clouds
    for (const m of this.mushrooms) {
      if (!m.active) continue;
      m.t += dt;
      const u = m.t / m.dur;
      if (u >= 1) { m.active = false; m.group.visible = false; continue; }
      const rise = 1 - Math.pow(1 - Math.min(1, u * 2.1), 3);
      const grow = 1 - Math.pow(1 - Math.min(1, u * 2.6), 3);
      const hgt = m.height * rise;
      m.stem.scale.set(0.9 + grow * 0.5, Math.max(0.2, hgt), 0.9 + grow * 0.5);
      m.stem.position.y = Math.max(0.2, hgt) * 0.5;
      const capR = m.radius * (0.35 + 0.85 * grow);
      m.cap.scale.set(capR, capR * 0.62, capR);
      m.cap.position.y = hgt + capR * 0.35;
      m.cap2.scale.setScalar(capR * 0.48);
      m.cap2.position.y = hgt + capR * 0.18;
      const fade = Math.pow(clamp(1 - (u - 0.45) / 0.55, 0, 1), 1.3);
      m.stemMat.opacity = 0.62 * fade;
      m.capMat.opacity = 0.86 * fade;
      m.capMat2.opacity = 0.5 * fade;
    }
    // cracks
    let cracksDirty = false;
    for (let i = 0; i < this.cracks.length; i++) {
      const c = this.cracks[i];
      if (!c.active) continue;
      cracksDirty = true;
      c.life += dt;
      if (c.life >= c.max) {
        c.active = false;
        this.crackMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
        continue;
      }
      const fade = clamp((c.max - c.life) / 1.6, 0, 1);
      _p.set(c.x, c.y, c.z);
      _q.setFromAxisAngle(_s.set(0, 1, 0), c.yaw);
      _m.compose(_p, _q, _s.set(c.len, 1, c.wid));
      this.crackMesh.setMatrixAt(i, _m);
      _c.copy(c.color).multiplyScalar(0.35 + 0.65 * fade);
      this.crackMesh.setColorAt(i, _c);
    }
    if (cracksDirty) {
      this.crackMesh.instanceMatrix.needsUpdate = true;
      if (this.crackMesh.instanceColor) this.crackMesh.instanceColor.needsUpdate = true;
    }
    // bolts
    for (const b of this.bolts) {
      if (b.life <= 0 && !b.line.visible) continue;
      b.life += dt;
      if (b.life >= b.max) { b.line.visible = false; continue; }
      b.line.material.opacity = 0.95 * (1 - b.life / b.max);
    }
    // black holes visuals (gameplay handled by abilities module)
    for (const bh of this.blackHoles) {
      bh.age += dt;
      if (bh.dead) continue;
      const appear = clamp(bh.age / 0.55, 0, 1);
      const vanish = clamp((bh.duration - bh.age) / 0.6, 0, 1);
      const sc = Math.min(appear, vanish);
      const grow = 0.15 + 0.85 * (1 - Math.pow(1 - appear, 3));
      const cr = bh.coreRadius * grow * (0.85 + 0.15 * Math.sin(bh.age * 7)) * (vanish > 0 ? 0.5 + vanish * 0.5 : 1);
      bh.core.scale.setScalar(Math.max(0.01, cr));
      bh.rim.scale.setScalar(Math.max(0.01, cr * 1.12));
      bh.rim2.scale.setScalar(Math.max(0.01, cr * 1.45));
      bh.rim.rotation.z += dt * 4.2; bh.rim2.rotation.z -= dt * 2.8; bh.rim2.rotation.y += dt * 1.8;
      bh.disk.rotation.z += dt * 1.4;
      bh.halo.scale.setScalar(Math.max(0.01, cr * 9.0));
      bh.halo.material.opacity = 0.45 * sc;
      bh.group.position.set(bh.x, bh.y ?? 3.2, bh.z);
      bh.group.visible = sc > 0.02;
    }
    this.blackHoles = this.blackHoles.filter(bh => {
      if (!bh.dead && bh.age >= bh.duration) { bh.dead = true; this.scene.remove(bh.group); return false; }
      return true;
    });
    // Recompute the pooled particle load for the next frame's budget check.
    let activeCount = 0;
    for (const a of this.sparks) if (a.active) activeCount++;
    for (const a of this.dust) if (a.active) activeCount++;
    for (const a of this.hazards) if (a.active) activeCount++;
    for (const a of this.smokeSprites) if (a.active) activeCount++;
    this.activeParticles = activeCount;
    this.particleCap = this.currentParticleCap();
    // camera shake decay
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      if (this.shakeTime <= 0) { this.shakeTime = 0; this.shakeAmp = 0; }
    }
  }
}
