import * as THREE from '../vendor/three.module.js';
import { makeGlowTexture } from './city_map.js';
import { clamp, rand, TAU } from './utils.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.glowTex = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    this.blackHoles = [];
    this.shakeAmp = 0; this.shakeTime = 0; this.shakeDur = 0.01;
    this._initRings();
    this._initSparks();
    this._initDust();
    this._initBolts();
  }

  _initRings() {
    const count = 26;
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
    this.sparkMax = 300;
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
    for (let k = 0; k < count; k++) {
      const s = this.sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % this.sparkMax;
      s.active = true; s.life = 0; s.max = life * (0.65 + Math.random() * 0.7);
      s.pos.set(x, y, z);
      const a = Math.random() * TAU, el = Math.random() * 1.4 - 0.2, sp = speed * (0.35 + Math.random() * 0.8);
      s.vel.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp + up, Math.sin(a) * Math.cos(el) * sp);
      s.color.copy(_c2.set(opts.color2 || color)).lerp(c, Math.random());
      s.grav = grav; s.drag = drag; s.size = 1;
    }
  }

  _initDust() {
    this.dustMax = 140;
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
    for (let k = 0; k < count; k++) {
      const s = this.dust[this._dustCursor];
      this._dustCursor = (this._dustCursor + 1) % this.dustMax;
      s.active = true; s.life = 0; s.max = (opts.life ?? 1.5) * (0.6 + Math.random() * 0.8);
      const rad = opts.radius ?? 1.2, a = Math.random() * TAU;
      s.pos.set(x + Math.cos(a) * rad * Math.random(), y + Math.random() * 0.5, z + Math.sin(a) * rad * Math.random());
      const sp = (opts.speed ?? 2.2) * (0.2 + Math.random() * 0.8);
      s.vel.set(Math.cos(a) * sp, (opts.up ?? 1.4) * (0.4 + Math.random() * 0.8), Math.sin(a) * sp);
      s.color.set(color).multiplyScalar(0.75 + Math.random() * 0.35);
      s.grow = opts.grow ?? 1.8;
    }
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
    for (const r of this.rings) r.active = false;
    for (const s of this.sparks) s.active = false;
    for (const d of this.dust) d.active = false;
    for (const b of this.bolts) { b.life = 0; b.line.visible = false; }
    this.shakeTime = 0;
  }

  update(dt, time) {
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
      const w = 0.2 + 0.8 * (1 - u);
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
    // camera shake decay
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      if (this.shakeTime <= 0) { this.shakeTime = 0; this.shakeAmp = 0; }
    }
  }
}
