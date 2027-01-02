import * as THREE from '../vendor/three.module.js';
import { WORLD, HERO_DEFS, TOOL_DEFS, ABILITIES } from './config.js';
import { clamp, damp, dampAngle, rand, TAU } from './utils.js';
import { createHeroModel } from './heroes.js';
import { Reconstruction } from './reconstruction.js';

const _ndc = new THREE.Vector2();
const _pt = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _pos = { x: 0, z: 0 };
const _fwd = new THREE.Vector3();

const TOOL_COOLDOWNS = {
  bomb: 0.42,
  blackhole: 1.3,
  meteor: 1.3,
  tornado: 1.8,
  tsunami: 2.8,
  quake: 1.5,
};

const HERO_SPEED = { civil: 4.7, speedster: 7.3, void: 4.9, curse: 5.3, giant: 4.3 };
const HERO_RADIUS = { civil: 0.34, speedster: 0.34, void: 0.36, curse: 0.36, giant: 0.72 };

function easeOut(u) { return 1 - Math.pow(1 - clamp(u, 0, 1), 3); }

export class Gameplay {
  constructor(scene, camera, renderer, city, crowd, fx, rig) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.city = city;
    this.crowd = crowd;
    this.fx = fx;
    this.rig = rig;

    this.time = 0;
    this.hour = 9.5;
    this.hero = null;
    this.selectedNpc = null;
    this.tool = null;
    this.toolReadyAt = {};
    this.terrainDrag = null;
    this.terrainPending = 0;

    this.heroModels = {};
    this.heroLastPos = {};
    this.heroCooldowns = {};

    this.bombs = [];
    this.meteors = [];
    this.orbs = [];
    this.tornadoes = [];
    this.tsunamis = [];
    this.aftermaths = [];
    this.domains = [];
    this.slashes = [];
    this.quake = null;
    this._hazardList = [];

    this.onHeroChange = null;
    this.onToolChange = null;
    this.onInspect = null;
    this.onToast = null;

    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ray = new THREE.Raycaster();

    this._initVisuals();
    this._initHeroShadow();
    // Staged reconstruction (independent from the instant rebuild tool).
    this.recon = new Reconstruction(this);
    // Settled rubble kicks up a small puff of concrete dust.
    this.city.onDebrisLand = (x, y, z, size) => {
      if (!this.fx.canEmit()) return;
      this.fx.dustPuff(x, y, z, 2, {
        radius: 0.7 * size, life: 0.65, speed: 1.7, up: 0.8, color: 0xcbc2b3,
      });
    };
  }

  toast(msg) {
    if (this.onToast) this.onToast(msg);
  }

  // --------------------------------------------------------------- shared art
  _initVisuals() {
    this.bombGeo = new THREE.SphereGeometry(0.42, 10, 8);
    this.bombMat = new THREE.MeshLambertMaterial({ color: 0x232733 });
    this.bombCapMat = new THREE.MeshLambertMaterial({ color: 0xff8a3d });

    this.meteorGeo = new THREE.IcosahedronGeometry(0.95, 1);
    this.meteorMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, toneMapped: false, fog: false });

    this.orbGeo = new THREE.SphereGeometry(0.26, 10, 8);
    this.orbMat = new THREE.MeshBasicMaterial({ color: 0xb388ff, toneMapped: false, fog: false });

    this.tornadoGeoOuter = new THREE.CylinderGeometry(5.4, 1.5, 27, 20, 5, true);
    this.tornadoGeoInner = new THREE.CylinderGeometry(3.2, 0.8, 21, 16, 4, true);

    this.slashGeo = new THREE.RingGeometry(1.7, 4.6, 22, 1, -Math.PI / 2 - 0.82, 1.64).rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
      });
      const mesh = new THREE.Mesh(this.slashGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      this.scene.add(mesh);
      this.slashes.push({ mesh, active: false, t: 0, dur: 0.25, yaw: 0, scale0: 0.75 });
    }
  }

  _initHeroShadow() {
    const geo = new THREE.CircleGeometry(0.62, 20).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0x060b18, transparent: true, opacity: 0.28, depthWrite: false });
    this.heroShadow = new THREE.Mesh(geo, mat);
    this.heroShadow.visible = false;
    this.heroShadow.renderOrder = 1;
    this.scene.add(this.heroShadow);
  }

  halo(color, scale) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.fx.glowTex, color, transparent: true, opacity: 0.86,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    }));
    sprite.scale.set(scale, scale, 1);
    return sprite;
  }

  // ---------------------------------------------------------------- selection
  pickRandomVisibleNpc() {
    const pool = [];
    for (const n of this.crowd.npcs) {
      if (n.mode === 'walk' || n.mode === 'leisure_idle') pool.push(n);
    }
    if (!pool.length) {
      for (const n of this.crowd.npcs) {
        if (n.mode !== 'home' && n.mode !== 'ragdoll' && n.mode !== 'work' && !n.controlled) pool.push(n);
      }
    }
    return pool.length ? pool[(Math.random() * pool.length) | 0] : null;
  }

  pickNpcAt(clientX, clientY) {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    let best = null, bestD = window.innerWidth < 640 ? 48 : 40;
    for (const npc of this.crowd.npcs) {
      if (npc.mode === 'home' || npc.controlled) continue;
      const c = this.crowd.chestWorld(npc);
      _v3.set(c.x, c.y, c.z).project(this.camera);
      if (_v3.z < -1 || _v3.z > 1) continue;
      const sx = (_v3.x * 0.5 + 0.5) * w;
      const sy = (-_v3.y * 0.5 + 0.5) * h;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) { bestD = d; best = npc; }
    }
    return best;
  }

  // Project a screen point onto the terrain or the first building volume the
  // ray enters. Buildings are traced as rotated boxes so tapping a facade or
  // roof in aerial views hits what the player actually sees.
  groundPointAt(clientX, clientY, includeBuildings = true) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    _ndc.set(nx, ny);
    this.ray.setFromCamera(_ndc, this.camera);
    const ray = this.ray.ray;
    if (Math.abs(ray.direction.y) < 1e-4) return null;

    // Ground / shaped terrain, refined by a couple of fixed-point steps.
    let gy = 0, gx = 0, gz = 0, gt = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = (gy - ray.origin.y) / ray.direction.y;
      if (t < 0 || t > 320) { gt = Infinity; break; }
      gx = clamp(ray.origin.x + ray.direction.x * t, -67.6, 67.6);
      gz = clamp(ray.origin.z + ray.direction.z * t, -67.6, 67.6);
      gt = t;
      const ny2 = this.city.heightAt(gx, gz);
      if (Math.abs(ny2 - gy) < 0.015) { gy = ny2; break; }
      gy = ny2;
    }
    let best = isFinite(gt) ? { x: gx, z: gz, y: gy, t: gt, building: null } : null;

    if (includeBuildings) {
      const ox = ray.origin.x, oy = ray.origin.y, oz = ray.origin.z;
      const dx = ray.direction.x, dy = ray.direction.y, dz = ray.direction.z;
      for (const b of this.city.buildings) {
        if (!b.active) continue;
        const bx = ox - b.x, bz = oz - b.z;
        const lox = bx * b.cos - bz * b.sin;
        const loz = bx * b.sin + bz * b.cos;
        const ldx = dx * b.cos - dz * b.sin;
        const ldz = dx * b.sin + dz * b.cos;
        const half = b.size / 2 + 0.15;
        const top = b.H + 1.0;
        let tmin = -Infinity, tmax = Infinity, nxAxis = 0, nyAxis = 0, nzAxis = 0;
        // X slab
        if (Math.abs(ldx) < 1e-6) { if (lox < -half || lox > half) continue; }
        else {
          let t1 = (-half - lox) / ldx, t2 = (half - lox) / ldx;
          let sign = -1;
          if (t1 > t2) { const s = t1; t1 = t2; t2 = s; sign = 1; }
          if (t1 > tmin) { tmin = t1; nxAxis = sign; nyAxis = 0; nzAxis = 0; }
          if (t2 < tmax) tmax = t2;
        }
        // Y slab
        if (Math.abs(dy) < 1e-6) { if (oy < 0 || oy > top) continue; }
        else {
          let t1 = (0 - oy) / dy, t2 = (top - oy) / dy;
          let sign = -1;
          if (t1 > t2) { const s = t1; t1 = t2; t2 = s; sign = 1; }
          if (t1 > tmin) { tmin = t1; nxAxis = 0; nyAxis = sign; nzAxis = 0; }
          if (t2 < tmax) tmax = t2;
        }
        // Z slab
        if (Math.abs(ldz) < 1e-6) { if (loz < -half || loz > half) continue; }
        else {
          let t1 = (-half - loz) / ldz, t2 = (half - loz) / ldz;
          let sign = -1;
          if (t1 > t2) { const s = t1; t1 = t2; t2 = s; sign = 1; }
          if (t1 > tmin) { tmin = t1; nxAxis = 0; nyAxis = 0; nzAxis = sign; }
          if (t2 < tmax) tmax = t2;
        }
        if (tmax < Math.max(tmin, 0) || tmin <= 0) continue; // behind or camera inside the volume
        if (tmin > 320) continue;
        if (tmin < (best ? best.t : Infinity)) {
          const hx = ox + dx * tmin, hy = oy + dy * tmin, hz = oz + dz * tmin;
          // Nudge slightly inside for consistent hits on the facade/roof.
          best = { x: clamp(hx, -67.6, 67.6), z: clamp(hz, -67.6, 67.6), y: clamp(hy, 0.2, top), t: tmin, building: b };
        }
      }
    }
    return best ? { x: best.x, z: best.z, y: best.y, building: best.building } : null;
  }

  handleTap(clientX, clientY) {
    if (this.tool && this.tool !== 'terrain') {
      const p = this.groundPointAt(clientX, clientY, true);
      if (!p) return false;
      if ((this.toolReadyAt[this.tool] || 0) > this.time) {
        this.toast('Ferramenta recarregando…');
        return true;
      }
      this.useToolAt(this.tool, p.x, p.z, p.y);
      this.toolReadyAt[this.tool] = this.time + (TOOL_COOLDOWNS[this.tool] || 0.5);
      return true;
    }
    if (this.tool === 'terrain') {
      // Terrain is shaped by dragging; a tap can still inspect a citizen.
    }
    const npc = this.pickNpcAt(clientX, clientY);
    if (npc) {
      this.selectedNpc = npc;
      this.crowd.setHighlight(npc.index);
      if (this.onInspect) this.onInspect(npc);
      return true;
    }
    this.selectedNpc = null;
    this.crowd.setHighlight(null);
    if (this.onInspect) this.onInspect(null);
    return false;
  }

  selectNpc(npc) {
    if (!npc) { this.clearSelection(); return; }
    this.selectedNpc = npc;
    this.crowd.setHighlight(npc.mode === 'home' || npc.controlled ? null : npc.index);
    if (this.onInspect) this.onInspect(npc);
  }

  clearSelection() {
    this.selectedNpc = null;
    this.crowd.setHighlight(null);
    if (this.onInspect) this.onInspect(null);
  }

  // Take direct control of a specific resident (used by the info card and roster).
  possessNpc(npcId) {
    const npc = this.crowd.npcs[npcId];
    if (!npc) return false;
    if (this.hero) this.exitHero(false);
    this.selectedNpc = npc;
    this.crowd.setHighlight(null);
    this.setHero('civil', npc);
    return !!(this.hero && this.hero.kind === 'civil' && this.hero.npc === npc);
  }

  // --------------------------------------------------------------- hero state
  getHeroModel(kind, npc) {
    let model = this.heroModels[kind];
    if (!model) {
      model = createHeroModel(kind, npc);
      this.scene.add(model.root);
      this.heroModels[kind] = model;
    }
    if (kind === 'civil' && npc) model.setCivilColors(npc);
    return model;
  }

  spawnPointFromView() {
    this.camera.getWorldDirection(_fwd);
    const o = this.camera.position;
    let t = 14;
    if (_fwd.y < -0.04) t = (0.12 - o.y) / _fwd.y;
    if (!isFinite(t) || t < 0 || t > 130) t = 14;
    const px = clamp(o.x + _fwd.x * t, -62, 62);
    const pz = clamp(o.z + _fwd.z * t, -62, 62);
    const nid = this.city.nav.nearest(px, pz);
    const n = this.city.nav.nodes[nid] || { x: 10.4, z: 0 };
    return { x: n.x, z: n.z, yaw: this.rig.yaw + Math.PI };
  }

  setHero(kind, forcedNpc = null) {
    if (kind === 'camera') { this.exitHero(true); return; }
    if (!HERO_DEFS[kind]) return;
    if (this.hero && this.hero.kind === kind && !forcedNpc) return;

    let candidate = null;
    if (kind === 'civil') {
      candidate = forcedNpc || this.selectedNpc;
      if (!candidate) candidate = this.pickRandomVisibleNpc();
      if (!candidate) { this.toast('Nenhum civil disponível agora'); return; }
    }

    const prevCam = this.hero ? { yaw: this.hero.camYaw, pitch: this.hero.camPitch, dist: this.hero.camDist } : null;
    if (this.hero) this.exitHero(false);

    let npc = null, x, z, y, yaw;
    if (kind === 'civil') {
      const info = this.crowd.possess(candidate.index);
      if (!info) return;
      npc = info.npc;
      x = info.x; z = info.z; yaw = info.yaw;
      y = this.surfaceAt(x, z, info.y).y;
      this.crowd.setHighlight(null);
      this.selectedNpc = null;
      if (this.onInspect) this.onInspect(null);
    } else {
      const last = this.heroLastPos[kind];
      if (last) {
        x = last.x; z = last.z; yaw = last.yaw;
        y = this.surfaceAt(x, z, last.y).y;
      } else {
        const sp = this.spawnPointFromView();
        x = sp.x; z = sp.z; yaw = sp.yaw;
        y = this.surfaceAt(x, z, 0.35).y;
      }
    }

    const model = this.getHeroModel(kind, npc);
    model.root.visible = true;
    const scale = kind === 'giant' ? WORLD.giantScale : 1;
    if (kind === 'giant') model.root.scale.setScalar(scale);
    if (!this.heroCooldowns[kind]) this.heroCooldowns[kind] = [0, 0];

    this.hero = {
      kind, npc, model, x, z, y, yaw, scale,
      radius: HERO_RADIUS[kind] ?? 0.36,
      speed: HERO_SPEED[kind] ?? 4.7,
      camYaw: prevCam ? prevCam.yaw : this.rig.yaw,
      camPitch: prevCam ? prevCam.pitch : -0.26,
      camDist: prevCam ? clamp(prevCam.dist, 3.2 * scale, 18 * scale) : (kind === 'giant' ? 10.8 : 6.6),
      phase: rand(0, TAU), moveAmt: 0, vy: 0, attackT: 0,
      dashT: 0, dashX: 0, dashZ: 1, hyperT: 0, trailT: 0,
    };
    this.heroShadow.visible = true;
    this.heroShadow.scale.set(scale, 1, scale);
    this._updateHeroVisual(0);
    this._updateHeroCamera();
    if (this.onHeroChange) this.onHeroChange(kind);
  }

  exitHero(resetCamera = true) {
    if (!this.hero) return;
    const h = this.hero;
    if (h.npc) this.crowd.releaseNpc(h.npc.index, h.x, h.z, h.yaw);
    this.heroLastPos[h.kind] = { x: h.x, z: h.z, y: h.y, yaw: h.yaw };
    h.model.root.visible = false;
    this.heroShadow.visible = false;
    if (resetCamera) {
      this._updateHeroCamera();
      this.rig.pos.copy(this.camera.position);
      this.rig.yaw = h.camYaw;
      this.rig.pitch = clamp(h.camPitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
      this.rig.clampFloor();
      this.rig.applyCamera();
    }
    this.hero = null;
    if (this.onHeroChange) this.onHeroChange('camera');
  }

  rotateCamera(dx, dy) {
    if (this.hero) {
      this.hero.camYaw -= dx * 0.003;
      this.hero.camPitch = clamp(this.hero.camPitch - dy * 0.003, -1.2, 0.32);
    } else {
      this.rig.rotateBy(dx, dy);
    }
  }

  zoomBy(amount) {
    if (this.hero) {
      const s = this.hero.scale;
      this.hero.camDist = clamp(this.hero.camDist - amount * 0.7, 3.2 * s, 18 * s);
    } else {
      this.rig.dollyBy(amount);
    }
  }

  // Returns the walkable surface at a point: stairs override slabs so the
  // character follows the ramp continuously; otherwise building floors or
  // the shaped terrain are used.
  surfaceAt(x, z, refY = 0) {
    const stair = this.city.stairSurfaceAt(x, z, refY);
    if (stair) return { y: stair.y, kind: 'stair' };
    let best = this.city.heightAt(x, z);
    let kind = 'ground';
    for (const b of this.city.buildings) {
      if (!b.active) continue;
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) > b.size || Math.abs(dz) > b.size) continue;
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      const lim = b.size / 2 - b.t - 0.12;
      if (Math.abs(lx) > lim || Math.abs(lz) > lim) continue;
      for (let k = 1; k < b.floors; k++) {
        const fy = b.levels[k];
        if (fy <= refY + 0.55 && fy > best) { best = fy; kind = 'floor'; }
      }
      if (0.16 <= refY + 0.55 && 0.16 > best) { best = 0.16; kind = 'floor'; }
      break;
    }
    return { y: best, kind };
  }

  // ------------------------------------------------------------------- tools
  setTool(id) {
    this.tool = id || null;
    if (this.tool !== 'terrain') this._endTerrainDrag();
    if (this.onToolChange) this.onToolChange(this.tool);
  }

  selectTool(id) {
    const def = TOOL_DEFS.find(t => t.id === id);
    if (!def) return;
    if (id === 'rebuild') { this.rebuildAll(); return; }
    if (def.instant) {
      if ((this.toolReadyAt[id] || 0) > this.time) { this.toast('Aguarde a recarga'); return; }
      this.toolReadyAt[id] = this.time + (TOOL_COOLDOWNS[id] || 1);
      if (id === 'quake') this._startQuake();
      return;
    }
    if (this.tool === id) { this.setTool(null); return; }
    this.setTool(id);
  }

  useToolAt(id, x, z, y = null) {
    if (id === 'bomb') this._spawnBomb(x, z, y);
    else if (id === 'blackhole') this._spawnBlackHole(x, z, 11, 7.5, '#b388ff');
    else if (id === 'meteor') this._spawnMeteor(x, z, y);
    else if (id === 'tornado') this._spawnTornado(x, z);
    else if (id === 'tsunami') this._spawnTsunami(x, z);
  }

  rebuildAll() {
    for (const b of this.bombs) this.scene.remove(b.group);
    for (const m of this.meteors) this.scene.remove(m.group);
    for (const o of this.orbs) this.scene.remove(o.group);
    for (const t of this.tornadoes) {
      this.scene.remove(t.group);
      t.matOuter?.dispose();
      t.matInner?.dispose();
    }
    for (const w of this.tsunamis) this._disposeTsunami(w);
    this.bombs.length = 0;
    this.meteors.length = 0;
    this.orbs.length = 0;
    this.tornadoes.length = 0;
    this.tsunamis.length = 0;
    this.aftermaths.length = 0;
    this.domains.length = 0;
    this.quake = null;
    this._hazardList.length = 0;
    if (this.crowd) this.crowd.setHazards([]);
    this.terrainPending = 0;
    this._endTerrainDrag();
    for (const s of this.slashes) { s.active = false; s.mesh.visible = false; }
    if (this.recon) this.recon.cancelAll();
    this.fx.clearTransient();
    this.city.rebuild();
    this.crowd.onRebuild();
    this.setTool(null);
    this.toast('Cidade reconstruída!');
  }

  _spawnBomb(x, z, hitY = null) {
    const groundY = this.city.heightAt(x, z);
    const targetY = hitY != null ? hitY : groundY;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(this.bombGeo, this.bombMat));
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.18), this.bombCapMat);
    cap.position.y = 0.46;
    group.add(cap);
    const halo = this.halo(0xff7a3d, 1.7);
    group.add(halo);
    this.scene.add(group);

    const cam = this.camera.position;
    const dist = Math.hypot(cam.x - x, cam.y - targetY, cam.z - z);
    let from;
    if (this.hero && dist < 36) from = { x: this.hero.x, y: this.hero.y + 1.4, z: this.hero.z };
    else if (dist < 34) from = { x: cam.x, y: cam.y - 0.8, z: cam.z };
    else from = { x, y: targetY + 17, z };
    const flight = clamp(Math.hypot(from.x - x, from.y - targetY, from.z - z) / 20, 0.55, 1.0);
    group.position.set(from.x, from.y, from.z);
    this.bombs.push({
      group, halo, cap, t: 0, dur: flight, phase: 'warning', phaseT: 0, phaseDur: flight,
      x, z, groundY, toY: targetY + 0.35, warnT: 0,
      from, arc: 3.2 + Math.random() * 1.4, spin: 5 + Math.random() * 4,
    });
    this.fx.beginEvent('bomb', flight + 8.5);
    this.fx.spawnRing(x, groundY + 0.12, z, { r0: 1.6, r1: 0.45, dur: 0.55, color: 0xff8a3d });
    this.fx.spawnFakeLight(from.x, from.y, from.z, 0xff8a3d, { dur: 0.35, intensity: 4, radius: 12, glows: 1 });
    this.crowd.areaMoodEvent(x, z, 10, { delta: -3, reason: 'Bomba lançada por perto', tag: 'fear', tagDur: 8 });
  }

  _spawnBlackHole(x, z, radius, duration, color) {
    const bh = this.fx.spawnBlackHole({
      x: clamp(x, -66, 66), z: clamp(z, -66, 66), y: 3.2,
      radius, duration, color, power: 1, owner: 'tool',
    });
    bh._gtick = 0.15;
    bh._fxT = 0.05;
    this.fx.beginEvent('blackhole', duration + 1.4);
    this.fx.spawnRing(bh.x, 0.2, bh.z, { r0: 0.5, r1: radius, dur: 0.8, color: 0xb388ff });
    this.fx.spawnRing(bh.x, 0.2, bh.z, { r0: 0.2, r1: radius * 0.7, dur: 0.9, color: 0x6fd6ff, delay: 0.12 });
    this.fx.spawnShockwave(bh.x, 2.4, bh.z, radius, { dur: 0.9, color: 0xb388ff, opacity: 0.34, squash: 0.85 });
    this.fx.spawnFakeLight(bh.x, 3.4, bh.z, 0xb388ff, { dur: duration, intensity: 7, radius: radius * 2.2, glows: 2 });
    this.fx.spawnGroundMark(bh.x, this.city.heightAt(bh.x, bh.z), bh.z, radius * 0.88, { life: duration + 6, color: 0x8a6bd8 });
    this.fx.shake(0.35, 0.55);
    return bh;
  }

  _spawnMeteor(x, z, hitY = null) {
    const groundY = this.city.heightAt(x, z);
    const targetY = hitY != null ? hitY : groundY;
    const group = new THREE.Group();
    const rock = new THREE.Mesh(this.meteorGeo, this.meteorMat);
    rock.scale.set(1.15, 0.95, 1.1);
    group.add(rock);
    group.add(this.halo(0xff7a2a, 8.5));
    const from = { x: x + 30, y: 60, z: z + 22 };
    group.position.set(from.x, from.y, from.z);
    this.scene.add(group);
    this.meteors.push({
      group, x, z, groundY, from, toY: targetY + 0.6, t: 0, dur: 1.45,
      phase: 'warning', phaseT: 0, phaseDur: 1.45, trailT: 0, warnNext: 0, spin: rand(1.5, 3),
    });
    this.fx.beginEvent('meteor', 1.45 + 10.5);
    this.fx.spawnRing(x, groundY + 0.12, z, { r0: 4.8, r1: 0.7, dur: 1.35, color: 0xff5d3a });
    this.fx.spawnFakeLight(from.x, from.y, from.z, 0xff7a2a, { dur: 0.8, intensity: 6, radius: 26, glows: 1 });
    this.fx.spawnGroundMark(x, groundY, z, 2.8, { life: 1.5, color: 0xff7a4a, scale: 0.85 });
    this.crowd.areaMoodEvent(x, z, 20, { delta: -7, reason: 'Meteoro se aproximando', tag: 'fear', tagDur: 14 });
    this.toast('Alerta! Meteoro a caminho!');
  }

  _spawnTornado(x, z) {
    const group = new THREE.Group();
    const matOuter = new THREE.MeshBasicMaterial({
      color: 0xbdefff, transparent: true, opacity: 0.2, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    const matInner = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.12, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    const outer = new THREE.Mesh(this.tornadoGeoOuter, matOuter);
    outer.position.y = 13.5;
    const inner = new THREE.Mesh(this.tornadoGeoInner, matInner);
    inner.position.y = 10.5;
    group.add(outer, inner);
    const gx = clamp(x, -60, 60), gz = clamp(z, -60, 60);
    const toward = Math.atan2(-gx || 1, -gz || 1);
    const heading = toward + rand(-0.6, 0.6);
    const gy = this.city.heightAt(gx, gz);
    group.position.set(gx, gy, gz);
    group.scale.setScalar(0.22);
    matOuter.opacity = 0;
    matInner.opacity = 0;
    this.scene.add(group);
    this.tornadoes.push({
      group, outer, inner, matOuter, matInner,
      x: gx, z: gz, heading, speed: 2.7,
      phase: 'warning', phaseT: 0, phaseDur: 2.0, peakDur: 8.6, afterDur: 3.2,
      t: 0, nextDamage: 0.1, nextRing: 0, nextSpin: 0, nextFx: 0.1, nextMood: 0,
    });
    this.fx.beginEvent('tornado', 2.0 + 8.6 + 3.2 + 2.0);
    this.fx.spawnRing(gx, gy + 0.2, gz, { r0: 0.8, r1: 7, dur: 0.7, color: 0x8fd6e8 });
    this.fx.spawnShockwave(gx, gy + 1.4, gz, 7, { dur: 0.7, color: 0x8fd6e8, opacity: 0.24, squash: 0.8 });
    this.fx.spawnGroundMark(gx, gy, gz, 4.4, { life: 14, color: 0x9db6c6, scale: 0.9 });
    this.crowd.areaMoodEvent(gx, gz, 26, { delta: -9, reason: 'Alerta de tornado', tag: 'fear', tagDur: 16 });
    this.toast('Alerta de tornado! Afaste-se da área!');
  }

  _startQuake() {
    this.quake = {
      phase: 'warning', phaseT: 0, t: 0, next: 0, nextCrack: 0,
      warningDur: 2.2, peakDur: 3.6, afterDur: 4.4,
    };
    this.fx.beginEvent('quake', 2.2 + 3.6 + 4.4 + 1.5);
    this.crowd.cityMoodEvent({ delta: -7, reason: 'Alerta de terremoto', tag: 'fear', tagDur: 16 });
    this.fx.shake(0.18, 0.5);
    this.fx.spawnShockwave(0, 0.4, 0, 24, { dur: 1.6, color: 0xf2b84b, opacity: 0.18, squash: 0.45 });
    this.toast('Alerta sísmico: terremoto a caminho!');
  }

  // Tsunami: a wall of water sweeps across the whole map from the edge
  // nearest to the tapped point. Warning (swell + sirens), peak (flood and
  // damage) and aftermath (receding water and puddles).
  _spawnTsunami(tx, tz) {
    const px = clamp(tx, -66, 66), pz = clamp(tz, -66, 66);
    const dS = 68 - pz, dN = pz + 68, dE = 68 - px, dW = px + 68;
    let dirX = 0, dirZ = -1;
    if (dN < dS && dN <= dE && dN <= dW) { dirX = 0; dirZ = 1; }
    else if (dE < dS && dE < dN && dE <= dW) { dirX = -1; dirZ = 0; }
    else if (dW < dS && dW < dN && dW < dE) { dirX = 1; dirZ = 0; }
    const originDist = 86, travel = 164;
    const originX = -dirX * originDist, originZ = -dirZ * originDist;

    const group = new THREE.Group();
    const width = 156;
    const matWall = new THREE.MeshLambertMaterial({ color: 0x2f8fd8, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const matCrest = new THREE.MeshLambertMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const matBase = new THREE.MeshLambertMaterial({ color: 0x3da3e6, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const wallGeo = new THREE.BoxGeometry(width, 4.2, 2.6);
    const crestGeo = new THREE.BoxGeometry(width, 0.85, 3.2);
    const sheetGeo = new THREE.BoxGeometry(width, 0.35, 13);
    const wall = new THREE.Mesh(wallGeo, matWall);
    wall.position.set(0, 2.1, 0);
    const crest = new THREE.Mesh(crestGeo, matCrest);
    crest.position.set(0, 4.55, 0.3);
    const sheet = new THREE.Mesh(sheetGeo, matBase);
    sheet.position.set(0, 0.2, -6.8);
    group.add(wall, crest, sheet);
    group.rotation.y = Math.atan2(dirX, dirZ);
    group.position.set(originX, 0, originZ);
    group.scale.set(1, 0.45, 1);
    this.scene.add(group);

    this.tsunamis.push({
      group, wall, crest, sheet, mats: [matWall, matCrest, matBase],
      geos: [wallGeo, crestGeo, sheetGeo],
      dirX, dirZ, originX, originZ, s: 0, travel, speed: 20,
      x: originX, z: originZ, frontX: originX, frontZ: originZ,
      targetX: px, targetZ: pz, width,
      phase: 'warning', phaseT: 0, phaseDur: 2.4,
      peakDur: travel / 20, afterDur: 6.0, t: 0,
      nextFx: 0, nextMood: 0, nextRing: 0, hitBuildings: new Set(),
    });
    this.fx.beginEvent('tsunami', 2.4 + travel / 20 + 6.6 + 1.5);
    this.crowd.cityMoodEvent({ delta: -8, reason: 'Alerta de tsunami', tag: 'fear', tagDur: 18 });
    this.fx.spawnRing(px, this.city.heightAt(px, pz) + 0.15, pz, { r0: 1.2, r1: 11, dur: 1.1, color: 0x4fb8ff });
    this.fx.spawnRing(px, this.city.heightAt(px, pz) + 0.15, pz, { r0: 0.6, r1: 6, dur: 0.9, color: 0xbfefff, delay: 0.2 });
    this.toast('Alerta de tsunami! A onda gigante está chegando!');
  }

  _disposeTsunami(w) {
    this.scene.remove(w.group);
    for (const g of w.geos) g.dispose();
    for (const m of w.mats) m.dispose();
  }

  _spawnImpactCracks(x, z, count = 5, rMin = 2, rMax = 5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, r = rand(rMin, rMax);
      const cx = clamp(x + Math.cos(a) * r, -67, 67);
      const cz = clamp(z + Math.sin(a) * r, -67, 67);
      const gy = this.city.heightAt(cx, cz) + 0.05;
      this.fx.spawnCrack(cx, gy, cz, Math.random() * TAU, rand(2.2, 4.8), rand(0.12, 0.24), 14 + Math.random() * 8);
    }
  }

  // --------------------------------------------------------------- abilities
  useAbility(idx) {
    const h = this.hero;
    if (!h) return false;
    const abilities = ABILITIES[h.kind];
    if (!abilities || !abilities[idx]) return false;
    const cds = this.heroCooldowns[h.kind] || (this.heroCooldowns[h.kind] = [0, 0]);
    if (cds[idx] > 0.001) return false;
    cds[idx] = abilities[idx].cd;
    h.attackT = 0.25;
    this.fx.beginEvent('ability', idx === 1 ? 2.6 : 1.0);

    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    const cy = h.y + h.model.chestY * h.scale;
    const sx = h.x + fx * 0.55, sz = h.z + fz * 0.55;

    if (h.kind === 'civil') {
      if (idx === 0) {
        this.crowd.coneBlast(h.x, h.z, h.yaw, 4.8, 0.95, { strength: 9.5, up: 4.4, recover: 3.8 });
        this.fx.spawnRing(h.x + fx * 1.8, h.y + 0.16, h.z + fz * 1.8, { r0: 0.3, r1: 3.4, dur: 0.36, color: 0xffd166 });
        this.fx.burst(h.x + fx * 1.9, cy, h.z + fz * 1.9, 0xffd166, 7, 5, { up: 1.5, life: 0.35 });
        this.fx.dustPuff(h.x + fx * 1.6, h.y + 0.15, h.z + fz * 1.6, 4, { radius: 1.4, life: 0.7, speed: 2.4, up: 1.2 });
        this.fx.shake(0.14, 0.2);
      } else {
        h.dashT = 0.32;
        h.dashX = fx; h.dashZ = fz; h.trailT = 0;
        this.fx.spawnRing(h.x, h.y + 0.16, h.z, { r0: 0.4, r1: 2.8, dur: 0.35, color: 0xffd166 });
      }
    } else if (h.kind === 'speedster') {
      if (idx === 0) {
        const fromX = h.x, fromZ = h.z;
        _pos.x = h.x + fx * 4.4; _pos.z = h.z + fz * 4.4;
        this.city.resolveCircle(_pos, h.radius);
        h.x = _pos.x; h.z = _pos.z;
        const y2 = h.y + h.model.chestY * h.scale;
        this.fx.bolt(fromX, cy, fromZ, h.x + fx * 0.6, y2, h.z + fz * 0.6, { life: 0.24, color: 0x7ef3ff });
        this.fx.bolt(fromX + rand(-1, 1), cy, fromZ + rand(-1, 1), h.x, y2, h.z, { life: 0.2, color: 0xffffff });
        this.fx.spawnRing(h.x, h.y + 0.16, h.z, { r0: 0.3, r1: 3.8, dur: 0.4, color: 0x35e7ff });
        this.fx.burst(h.x, y2, h.z, 0x7ef3ff, 14, 9, { up: 2, life: 0.4 });
        this.crowd.coneBlast(h.x, h.z, h.yaw, 6.4, 0.88, { strength: 15, up: 5.2, recover: 4.2 });
        this.city.damageArea(h.x + fx * 1.2, cy, h.z + fz * 1.2, 2.7, 0.92);
        this.fx.shake(0.24, 0.26);
      } else {
        h.hyperT = 4.4;
        h.trailT = 0;
        this.fx.spawnRing(h.x, h.y + 0.16, h.z, { r0: 0.5, r1: 4.2, dur: 0.5, color: 0x35e7ff });
        this.fx.burst(h.x, cy, h.z, 0x7ef3ff, 16, 8, { up: 2.5, life: 0.5 });
        this.fx.spawnFakeLight(h.x, cy, h.z, 0x35e7ff, { dur: 0.5, intensity: 12, radius: 22, glows: 2 });
        this.fx.spawnShockwave(h.x, h.y + 0.8, h.z, 6.5, { dur: 0.5, color: 0x35e7ff, opacity: 0.3, squash: 0.65 });
        this.fx.spawnGroundMark(h.x, h.y, h.z, 4.2, { life: 10, color: 0x9fe6ff, scale: 0.85 });
      }
    } else if (h.kind === 'void') {
      if (idx === 0) {
        this._spawnOrb(h.x + fx * 1.0, cy, h.z + fz * 1.0, fx * 19, 0.6, fz * 19);
      } else {
        const tx = clamp(h.x + fx * 8.5, -64, 64);
        const tz = clamp(h.z + fz * 8.5, -64, 64);
        this._spawnBlackHole(tx, tz, 9.5, 5.6, '#b388ff');
      }
    } else if (h.kind === 'curse') {
      if (idx === 0) {
        this._spawnSlash(h.x + fx * 0.8, cy, h.z + fz * 0.8, h.yaw, 0xff3b5c, 0.75);
        this._spawnSlash(h.x + fx * 0.8, cy + 0.25, h.z + fz * 0.8, h.yaw + 0.35, 0xff8fa5, 0.55);
        this.crowd.coneBlast(h.x, h.z, h.yaw, 6.0, 0.95, { strength: 14, up: 5.6, recover: 4.2 });
        this.city.damageArea(h.x + fx * 2.6, cy, h.z + fz * 2.6, 3.9, 0.94, { collapseAt: 0.24 });
        this.fx.burst(h.x + fx * 2.6, cy, h.z + fz * 2.6, 0xff4d6d, 10, 8, { up: 2, life: 0.35, color2: 0xffd6e2 });
        this.fx.spawnFakeLight(h.x + fx * 2.4, cy, h.z + fz * 2.4, 0xff4d6d, { dur: 0.36, intensity: 8, radius: 14, glows: 2 });
        this.fx.spawnShockwave(h.x + fx * 2.2, h.y + 0.6, h.z + fz * 2.2, 4.2, { dur: 0.36, color: 0xff4d6d, opacity: 0.3, squash: 0.6 });
        this.fx.spawnGroundMark(h.x + fx * 2.2, h.y, h.z + fz * 2.2, 2.8, { life: 10, color: 0xffb8c8, scale: 0.8 });
        this.fx.shake(0.28, 0.28);
      } else {
        this.domains.push({
          x: h.x, z: h.z, y: h.y + 1.2 * h.scale, t: 0, dur: 2.3, next: 0, pulse: 0,
        });
        this.fx.shake(0.45, 2.0);
        this.fx.spawnRing(h.x, h.y + 0.2, h.z, { r0: 0.6, r1: 7.6, dur: 0.75, color: 0xff4d6d });
        this.fx.spawnRing(h.x, h.y + 0.2, h.z, { r0: 5.5, r1: 0.6, dur: 0.8, color: 0xff9ab0, delay: 0.1 });
        this.toast('Domínio da Maldição!');
      }
    } else if (h.kind === 'giant') {
      if (idx === 0) {
        this._spawnSlash(h.x + fx * 1.0, cy, h.z + fz * 1.0, h.yaw, 0xffb454, 1.15);
        this.crowd.coneBlast(h.x, h.z, h.yaw, 6.4, 1.0, { strength: 19, up: 10, recover: 4.6 });
        this.city.damageArea(h.x + fx * 3.4, cy, h.z + fz * 3.4, 4.2, 1.0);
        this.fx.spawnFlash(h.x + fx * 2.9, cy, h.z + fz * 2.9, 0xffd08a, 5.2, 0.26);
        this.fx.spawnRing(h.x + fx * 2.8, h.y + 0.18, h.z + fz * 2.8, { r0: 0.5, r1: 4.6, dur: 0.45, color: 0xffb454 });
        this.fx.burst(h.x + fx * 3, cy, h.z + fz * 3, 0xffb454, 16, 11, { up: 4, life: 0.45, trail: 0.07 });
        this.fx.dustPuff(h.x + fx * 3, h.y + 0.2, h.z + fz * 3, 8, { radius: 2.4, life: 1.1, speed: 4, up: 2 });
        this.fx.spawnFakeLight(h.x + fx * 3, cy, h.z + fz * 3, 0xffb454, { dur: 0.45, intensity: 12, radius: 20, glows: 2 });
        this.fx.spawnShockwave(h.x + fx * 2.8, h.y + 0.8, h.z + fz * 2.8, 5.2, { dur: 0.42, color: 0xffb454, opacity: 0.32, squash: 0.6 });
        this.fx.spawnGroundMark(h.x + fx * 2.8, h.y, h.z + fz * 2.8, 3.6, { life: 12, color: 0xffd6a8, scale: 0.9 });
        this.fx.fire(h.x + fx * 2.6, h.y + 0.3, h.z + fz * 2.6, 4, { spread: 1.2, speed: 1.8, life: 0.6, up: 2.5 });
        this.fx.smokeSprite(h.x + fx * 2.4, h.y + 0.6, h.z + fz * 2.4, 3, { life: 2.2, color: 0x8b7f72, color2: 0x554d45, size0: 1.4, size1: 4.0, alpha: 0.4, up: 1.8, speed: 1.4 });
        this.fx.shake(0.55, 0.45);
      } else {
        this.crowd.radialBlast(h.x, h.z, 12, { strength: 14, up: 9, recover: 4.8 });
        // Two overlapping shock spheres (ground + upper storeys) so a close
        // slam flattens whole houses instead of only carving the bottom wall.
        this.city.damageArea(h.x, h.y + 1.5, h.z, 7.8, 0.99, { collapseAt: 0.24 });
        this.city.damageArea(h.x, h.y + 4.6, h.z, 7.0, 0.98, { collapseAt: 0.24 });
        for (let k = 0; k < 3; k++) {
          this.fx.spawnRing(h.x, h.y + 0.18, h.z, { r0: 0.6, r1: 11.5, dur: 0.65, color: k === 1 ? 0xffd27a : 0xffb454, delay: k * 0.08 });
        }
        this.fx.smokeBurst(h.x, h.y + 0.15, h.z, {
          radius: 4.4, height: 2.2, scale: 1.18, color: 0x948a7d, color2: 0x242220,
          size0: 0.85, size1: 5.3, alpha: 0.6, duration: 4, rise: 1.25, speed: 2.2,
        });
        this.fx.spawnFlash(h.x, h.y + 1.5, h.z, 0xffc878, 8, 0.3);
        this.fx.spawnFakeLight(h.x, h.y + 2.2, h.z, 0xffb454, { dur: 0.8, intensity: 20, radius: 34, glows: 3 });
        this.fx.spawnShockwave(h.x, h.y + 1.4, h.z, 14, { dur: 0.75, color: 0xffb454, opacity: 0.4, squash: 0.55 });
        this.fx.spawnGroundMark(h.x, h.y, h.z, 10.5, { life: 18, color: 0xffd6a8, scale: 1.05 });
        this.fx.burst(h.x, h.y + 0.4, h.z, 0xffb454, 16, 13, { up: 5, life: 0.5, trail: 0.07 });
        this.fx.fire(h.x, h.y + 0.3, h.z, 12, { spread: 4.2, speed: 2.8, life: 1.0, up: 4.5, colors: [0xffe08a, 0xffb454, 0xff7a2a] });
        this.fx.dustPuff(h.x, h.y + 0.2, h.z, 18, { radius: 4.5, life: 1.8, speed: 6, up: 3 });
        this.fx.smokeColumn(h.x, h.y + 0.2, h.z, { height: 10, puffs: 3, color: 0x6b625a, color2: 0x403a35, life: 3.4 });
        this.fx.tremor(h.x, h.y + 0.1, h.z, { amp: 0.9, dur: 0.7, ring: 10.5, r0: 1.5, ringDur: 0.95, color: 0xffb454, delay: 0.1 });
      }
    }
    return true;
  }

  getAbilityState(idx) {
    const h = this.hero;
    if (!h) return null;
    const def = ABILITIES[h.kind]?.[idx];
    if (!def) return null;
    const cds = this.heroCooldowns[h.kind] || [0, 0];
    return { def, remaining: Math.max(0, cds[idx] || 0), total: def.cd };
  }

  _spawnOrb(x, y, z, vx, vy, vz) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(this.orbGeo, this.orbMat));
    group.add(this.halo(0xb388ff, 2.4));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.035, 5, 16), this.orbMat);
    ring.rotation.x = 1.1;
    group.add(ring);
    group.position.set(x, y, z);
    this.scene.add(group);
    this.orbs.push({ group, ring, x, y, z, vx, vy, vz, t: 0, life: 1.35, trailT: 0 });
    this.fx.burst(x, y, z, 0xb388ff, 6, 4, { up: 1, life: 0.3 });
  }

  _orbExplode(o) {
    this.scene.remove(o.group);
    this.city.damageArea(o.x, o.y, o.z, 3.9, 0.86);
    this.crowd.radialBlast(o.x, o.z, 5.2, { strength: 9, up: 4.6, inward: true, recover: 4.5 });
    const gy = this.city.heightAt(o.x, o.z) + 0.16;
    this.fx.beginEvent('void-orb', 2.0);
    this.fx.spawnRing(o.x, gy, o.z, { r0: 4.4, r1: 0.4, dur: 0.5, color: 0xb388ff });
    this.fx.spawnRing(o.x, gy, o.z, { r0: 0.4, r1: 5.6, dur: 0.65, color: 0x6fd6ff, delay: 0.05 });
    this.fx.spawnShockwave(o.x, o.y, o.z, 4.8, { dur: 0.45, color: 0xb388ff, opacity: 0.36, squash: 0.72 });
    this.fx.spawnGroundMark(o.x, gy, o.z, 3.4, { life: 12, color: 0xa98cff });
    this.fx.spawnFakeLight(o.x, o.y, o.z, 0xb388ff, { dur: 0.5, intensity: 12, radius: 16, glows: 2 });
    this.fx.burst(o.x, o.y, o.z, 0xb388ff, 16, 9, { up: 2, life: 0.45, color2: 0x6fd6ff });
    this.fx.dustPuff(o.x, gy, o.z, 5, { radius: 2.2, life: 1.0, speed: 3, up: 1.5, color: 0xbfb0e8 });
    this.fx.smokeSprite(o.x, gy + 0.2, o.z, 4, { life: 2.0, color: 0x5a4c88, color2: 0x2a2444, size0: 1.2, size1: 3.2, alpha: 0.5, up: 1.2 });
    this.fx.shake(0.25, 0.3);
  }

  _spawnSlash(x, y, z, yaw, color, scale0 = 0.8) {
    let slot = this.slashes.find(s => !s.active) || this.slashes[0];
    slot.active = true; slot.t = 0; slot.dur = 0.26; slot.yaw = yaw; slot.scale0 = scale0;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y, z);
    slot.mesh.rotation.set(0, yaw, 0);
    slot.mesh.scale.setScalar(scale0);
    slot.mesh.material.color.set(color);
    slot.mesh.material.opacity = 0.95;
  }

  // ------------------------------------------------------------------ effects
  _explode(x, y, z, opts = {}) {
    const gy = this.city.heightAt(x, z) + 0.16;
    const nr = opts.npcRadius ?? 8.5;
    const br = opts.blockRadius ?? 5.9;
    const col = opts.color ?? 0xffb25e;
    const smokeScale = clamp(br / 6.2, 0.72, 1.55);
    this.city.damageArea(x, Math.max(y, gy + 0.6), z, br, opts.power ?? 0.96, { collapseAt: opts.collapseAt ?? 0.27 });
    this.crowd.radialBlast(x, z, nr, { strength: opts.strength ?? 12.5, up: opts.up ?? 6, recover: 4.6 });
    this.fx.beginEvent(opts.event ?? 'explosion', opts.eventDuration ?? 4.3);
    // Reserve the exact 60-sprite soft smoke burst first so it always fits the
    // particle budget; everything else draws from the remaining cap (<=120).
    this.fx.smokeBurst(x, gy, z, {
      radius: br * 0.72, height: 1.8, scale: smokeScale,
      color: opts.smokeStart ?? 0x93897d, color2: opts.smokeEnd ?? 0x242220,
      size0: 0.72, size1: 4.7, alpha: 0.58, duration: 4, rise: 1.15, speed: 1.85,
    });
    // 1. Flash + short-lived light bloom
    this.fx.spawnFlash(x, Math.max(y, gy + 0.8), z, opts.flashColor ?? 0xfff0cf, br * (opts.flashScale ?? 1.55), 0.3);
    this.fx.spawnFakeLight(x, gy + 1.4, z, col, { dur: 0.65, intensity: opts.lightIntensity ?? 18, radius: nr * 3.2, glows: 3 });
    // 2. Fire core
    this.fx.fire(x, gy + 0.5, z, opts.fireCount ?? 9, {
      spread: br * 0.34, speed: 2.2, life: 0.95, up: 4.0,
      colors: opts.fireColors ?? [0xffe08a, 0xff9a3d, 0xff5a2a],
    });
    // 3. Spark trails
    this.fx.burst(x, y + 0.5, z, col, opts.sparks ?? 26, opts.sparkSpeed ?? 14, {
      up: 4, life: 0.75, color2: 0xff5a2a, trail: 0.075,
    });
    // 4. Ground shockwave rings + additive shell
    this.fx.spawnRing(x, gy + 0.04, z, { r0: 0.5, r1: nr, dur: 0.58, color: col, width: 1.15 });
    this.fx.spawnRing(x, gy + 0.04, z, { r0: 0.3, r1: nr * 0.72, dur: 0.72, color: 0xffffff, delay: 0.06, width: 0.8 });
    this.fx.spawnShockwave(x, gy + 0.5, z, nr * (opts.shockScale ?? 1), { dur: 0.52, color: col, opacity: 0.34, squash: 0.5 });
    this.fx.spawnGroundMark(x, gy, z, br * (opts.markScale ?? 1.05), { life: 16, color: opts.markColor ?? 0xffffff });
    this._spawnImpactCracks(x, z, opts.cracks ?? 4, br * 0.35, br * 0.95);
    // 5. Low rolling dust
    this.fx.dustPuff(x, gy, z, opts.dustCount ?? 12, {
      radius: br * 0.9, life: 1.9, speed: 4.4, up: 2.1, color: opts.dustColor ?? 0xd2c7b8,
    });
    // Optional denser rising column using the regular pooled smoke.
    this.fx.smokeColumn(x, gy, z, {
      height: opts.smokeHeight ?? br * 1.5, puffs: opts.smokePuffs ?? 5,
      color: opts.smokeColor ?? 0x655e58, life: opts.smokeLife ?? 3.2,
    });
    // 6. Tremor
    this.fx.tremor(x, gy, z, {
      amp: opts.shake ?? 0.62, dur: opts.shakeDur ?? 0.55,
      ring: nr * 0.9, r0: 1.2, ringDur: 0.85, color: col, delay: 0.08,
    });
  }

  // ------------------------------------------------------------ terrain drag
  beginTerrainDrag(cx, cy) {
    if (this.tool !== 'terrain') return;
    const p = this.groundPointAt(cx, cy, false);
    this.terrainDrag = { x: p ? p.x : 0, z: p ? p.z : 0, lastTime: this.time };
    this.terrainPending = 0;
  }

  dragTerrain(cx, cy, dy) {
    if (!this.terrainDrag) return;
    const p = this.groundPointAt(cx, cy, false);
    if (p) { this.terrainDrag.x = p.x; this.terrainDrag.z = p.z; }
    this.terrainPending += -dy * 0.022;
  }

  _applyTerrainPending() {
    if (!this.terrainDrag) return false;
    if (Math.abs(this.terrainPending) < 0.004) { this.terrainPending = 0; return false; }
    const delta = clamp(this.terrainPending, -0.45, 0.45);
    this.terrainPending = 0;
    const x = this.terrainDrag.x, z = this.terrainDrag.z;
    if (!this.city.raiseTerrain(x, z, delta, 6.2)) return false;
    const y = this.city.heightAt(x, z) + 0.15;
    this.fx.dustPuff(x, y, z, 3, { radius: 2.4, life: 0.8, speed: 1.8, up: 0.8, color: 0xd8c9ae });
    this.fx.spawnRing(x, y, z, { r0: 1.2, r1: 5.8, dur: 0.45, color: delta > 0 ? 0x8fd18a : 0xd8a86b });
    return true;
  }

  _endTerrainDrag() {
    // Flush the last accumulated drag delta so a short/fast stroke is not lost.
    if (this.terrainDrag) this._applyTerrainPending();
    this.terrainDrag = null;
    this.terrainPending = 0;
  }

  _updateTerrain() {
    if (!this.terrainDrag) return;
    if (this.time - this.terrainDrag.lastTime < 0.045) return;
    if (!this._applyTerrainPending()) return;
    this.terrainDrag.lastTime = this.time;
  }

  // ------------------------------------------------------------------ update
  update(dt, time, hour, joy, keys, gameHoursDelta = 0) {
    this.time = time;
    this.hour = hour;

    for (const k in this.heroCooldowns) {
      const c = this.heroCooldowns[k];
      if (c[0] > 0) c[0] = Math.max(0, c[0] - dt);
      if (c[1] > 0) c[1] = Math.max(0, c[1] - dt);
    }

    this._updateTerrain();
    this._updateBombs(dt);
    this._updateMeteors(dt);
    this._updateTsunamis(dt);
    this._updateOrbs(dt);
    this._updateBlackHoles(dt);
    this._updateTornadoes(dt);
    this._updateQuake(dt);
    this._updateDomains(dt);
    this._updateSlashes(dt);
    this._updateAftermaths(dt);

    if (this.hero) this._updateHero(dt, joy, keys);
    this._updateHeroShadow();

    this._syncHazards();
    this.crowd.update(dt, hour, time);
    this.city.updateDebris(dt);
    this.recon.update(dt, gameHoursDelta);
    this.fx.update(dt, time);
  }

  // Feed active dangers to the crowd so citizens flee and get afraid.
  _syncHazards() {
    const list = this._hazardList;
    list.length = 0;
    for (const t of this.tornadoes) {
      if (t.phase === 'warning') list.push({ x: t.x, z: t.z, r: 6 + (t.phaseT / t.phaseDur) * 4, kind: 'tornado_warn' });
      else if (t.phase === 'peak') list.push({ x: t.x, z: t.z, r: 8.5, kind: 'tornado' });
      else list.push({ x: t.x, z: t.z, r: 1 + 4 * (1 - clamp(t.phaseT / t.afterDur, 0, 1)), kind: 'tornado' });
    }
    for (const b of this.bombs) list.push({ x: b.x, z: b.z, r: 5.5, kind: 'bomb_warn' });
    for (const m of this.meteors) list.push({ x: m.x, z: m.z, r: 8, kind: 'meteor_warn' });
    for (const w of this.tsunamis) {
      if (w.phase === 'warning') list.push({ x: w.targetX, z: w.targetZ, r: 10, kind: 'tsunami_warn' });
      else if (w.phase === 'peak') list.push({ x: w.frontX, z: w.frontZ, r: 16, kind: 'tsunami' });
    }
    for (const a of this.aftermaths) {
      const fade = 1 - clamp(a.t / a.dur, 0, 1);
      list.push({ x: a.x, z: a.z, r: Math.max(1.5, a.radius * 0.85 * (0.55 + 0.45 * fade)), kind: 'aftermath' });
    }
    this.crowd.setHazards(list);
  }

  // Lingering aftermath for bombs, meteors, tornadoes and tsunamis:
  // smoke, embers, foam, puddles and settled dust near the impact.
  _updateAftermaths(dt) {
    const cam = this.camera.position;
    for (let i = this.aftermaths.length - 1; i >= 0; i--) {
      const a = this.aftermaths[i];
      a.t += dt;
      if (a.t >= a.dur) { this.aftermaths.splice(i, 1); continue; }
      if (Math.hypot(cam.x - a.x, cam.z - a.z) > 70) continue;
      a.nextFx -= dt;
      a.nextFire -= dt;
      if (a.nextFx > 0) continue;
      // Residue keeps the event particle budget open while smoke/fire linger.
      this.fx.beginEvent(a.kind, 0.45);
      const u = a.t / a.dur;
      const env = 1 - u * 0.8;
      if (a.kind === 'bomb' || a.kind === 'meteor') {
        a.nextFx = a.kind === 'meteor' ? 0.32 : 0.48;
        const ang = Math.random() * TAU, r = Math.sqrt(Math.random()) * a.radius * 0.85;
        const x = clamp(a.x + Math.cos(ang) * r, -67, 67), z = clamp(a.z + Math.sin(ang) * r, -67, 67);
        const gy = this.city.heightAt(x, z) + 0.3;
        this.fx.smoke(x, gy + 0.4, z, 1, {
          life: 2.6, color: a.kind === 'meteor' ? 0x68605a : 0x5a5552, color2: 0x383330,
          size0: 0.9, size1: 3.0, alpha: 0.5, up: 1.5, speed: 0.5,
        });
        if (Math.random() < 0.55 * env) this.fx.ember(x, gy, z, 1);
        if (Math.random() < 0.18 * env) this.fx.sparkPuff(x, gy, z, 1, 0xffb454);
        // Persistent fires and glowing embers near the cratered area.
        if (a.nextFire <= 0) {
          a.nextFire = 0.22 + Math.random() * 0.16;
          const fa = Math.random() * TAU, fr = Math.sqrt(Math.random()) * a.radius * 0.62;
          const fx = clamp(a.x + Math.cos(fa) * fr, -67, 67), fz = clamp(a.z + Math.sin(fa) * fr, -67, 67);
          const fy = this.city.heightAt(fx, fz) + 0.18;
          const envFire = env * (a.kind === 'meteor' ? 1 : 0.75);
          this.fx.fire(fx, fy, fz, Math.random() < envFire ? 2 : 1, {
            spread: 0.5, speed: 1.1, life: 0.65, up: 2.0,
            colors: a.kind === 'meteor' ? [0xffe08a, 0xff8a3d, 0xff4a1f] : [0xffd166, 0xff9a3d, 0xff6a2a],
          });
          if (Math.random() < 0.35 * envFire) this.fx.sparkPuff(fx, fy + 0.2, fz, 1, 0xffc46b);
          if (Math.random() < 0.12 * envFire) this.fx.spawnFakeLight(fx, fy + 0.8, fz, 0xff8a3d, { dur: 0.55, intensity: 6, radius: 12, glows: 1 });
        }
      } else if (a.kind === 'tsunami') {
        a.nextFx = 0.28;
        const ang = Math.random() * TAU, r = Math.sqrt(Math.random()) * a.radius;
        const x = clamp(a.x + Math.cos(ang) * r, -67, 67), z = clamp(a.z + Math.sin(ang) * r, -67, 67);
        const gy = this.city.heightAt(x, z) + 0.08;
        this.fx.foam(x, gy + 0.1, z, 2, { speed: 1.2, spread: 1.6 });
        if (Math.random() < 0.3) this.fx.smokeSprite(x, gy + 0.2, z, 1, { life: 1.8, color: 0xcfeaff, color2: 0x7fb8dd, size0: 1.0, size1: 2.8, alpha: 0.24, up: 0.5, speed: 0.5 });
        if (Math.random() < 0.4) this.fx.spawnRing(x, gy + 0.06, z, { r0: 0.5, r1: 2.6, dur: 1.2, color: 0x8fd6ff });
      } else if (a.kind === 'tornado') {
        a.nextFx = 0.35;
        const ang = Math.random() * TAU, r = Math.sqrt(Math.random()) * a.radius;
        const x = a.x + Math.cos(ang) * r, z = a.z + Math.sin(ang) * r;
        this.fx.dustPuff(x, this.city.heightAt(x, z) + 0.2, z, 2, { radius: 2.8, life: 1.2, speed: 2.4, up: 1.6, color: 0xccc4b8 });
        if (Math.random() < 0.4) this.fx.smokeSprite(x, this.city.heightAt(x, z) + 0.4, z, 1, { life: 1.9, color: 0x9b948e, color2: 0x615b56, size0: 1.0, size1: 3.0, alpha: 0.3, up: 1.2, speed: 1.0 });
      }
    }
  }

  _updateBombs(dt) {
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.t += dt;
      b.phaseT += dt;
      const u = clamp(b.t / b.dur, 0, 1);
      const e = u * u;
      const f = b.from;
      const x = f.x + (b.x - f.x) * u;
      const z = f.z + (b.z - f.z) * u;
      const y = f.y + (b.toY - f.y) * (0.35 * u + 0.65 * e) + Math.sin(Math.PI * u) * b.arc;
      b.group.position.set(x, y, z);
      b.group.rotation.x += dt * b.spin;
      b.group.rotation.y += dt * b.spin * 0.7;
      // Warning: blinking halo and pulsing target marker before impact.
      const blink = 0.75 + 0.25 * Math.sin(b.phaseT * 28);
      if (b.halo) b.halo.scale.setScalar(1.7 * blink);
      b.trailT = (b.trailT ?? 0) - dt;
      if (b.trailT <= 0) {
        b.trailT = 0.075;
        this.fx.burst(x, y, z, 0xffb066, 2, 1.4, { up: 0.4, grav: 1.2, life: 0.32, color2: 0xff5a3a });
        this.fx.smokeSprite(x, y, z, 1, { life: 0.9, color: 0x6b625d, color2: 0x3b3532, size0: 0.55, size1: 1.35, alpha: 0.34, up: 0.5, speed: 0.25 });
      }
      b.warnT -= dt;
      if (b.warnT <= 0) {
        b.warnT = 0.16;
        this.fx.spawnRing(b.x, b.groundY + 0.12, b.z, { r0: 0.35, r1: 1.45, dur: 0.42, color: 0xff5a3a, width: 0.6 });
        if (Math.random() < 0.5) this.fx.fire(b.x, b.groundY + 0.08, b.z, 1, { spread: 0.7, speed: 0.8, life: 0.34, up: 1.4 });
        if (Math.random() < 0.35) this.fx.dustPuff(b.x, b.groundY + 0.12, b.z, 1, { radius: 1.2, life: 0.7, speed: 1.8, up: 0.9, color: 0xffc6a0 });
      }
      if (u >= 1) {
        this.scene.remove(b.group);
        this.bombs.splice(i, 1);
        this._bombImpact(b);
      }
    }
  }

  _bombImpact(b) {
    const gy = this.city.heightAt(b.x, b.z) + 0.15;
    this.fx.beginEvent('bomb', 8.5);
    this._explode(b.x, b.toY, b.z, {
      color: 0xff9a3d, npcRadius: 8.4, blockRadius: 5.8, power: 0.96, strength: 12.5, up: 6,
      event: 'bomb', smokeHeight: 9, smokePuffs: 7, smokeColor: 0x55504c, fireCount: 8, markColor: 0xfff0dd,
    });
    this.fx.spawnFlash(b.x, Math.max(b.toY, gy + 0.6), b.z, 0xffd08a, 6.5, 0.3);
    this.fx.spawnMushroom(b.x, gy, b.z, 0xff9a3d, { dur: 1.8, height: 5.6, radius: 3.2, stemColor: 0xb9a48f, coreColor: 0xffe07a });
    this._spawnImpactCracks(b.x, b.z, 5, 2.0, 4.8);
    this.aftermaths.push({ kind: 'bomb', x: b.x, z: b.z, y: gy, t: 0, dur: 6.5, radius: 5.6, nextFx: 0.2, nextFire: 0.35 });
    this.crowd.areaMoodEvent(b.x, b.z, 18, { delta: -11, reason: 'Explosão de bomba', tag: 'fear', tagDur: 18 });
    this.toast('Bomba detonou!');
  }

  _updateMeteors(dt) {
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      m.phaseT += dt;
      const u = clamp(m.t / m.dur, 0, 1);
      const e = Math.pow(u, 1.55);
      const x = m.from.x + (m.x - m.from.x) * u;
      const z = m.from.z + (m.z - m.from.z) * u;
      const y = m.from.y + (m.toY - m.from.y) * e;
      m.group.position.set(x, y, z);
      m.group.rotation.x += dt * m.spin;
      m.group.rotation.z += dt * m.spin * 0.6;
      m.trailT -= dt;
      if (m.trailT <= 0) {
        m.trailT = 0.04;
        this.fx.burst(x, y, z, 0xff7a2a, 2, 2.5, { up: 0, grav: 0.5, life: 0.3, color2: 0xffe07a });
        this.fx.fire(x, y, z, 1, { spread: 0.35, speed: 1.0, life: 0.4, up: 0.4, colors: [0xffe07a, 0xff8a3d, 0xff4d2a] });
        this.fx.smokeSprite(x, y - 0.2, z, 1, { life: 1.4, color: 0x6a5d57, color2: 0x3b3431, size0: 0.8, size1: 2.2, alpha: 0.36, up: 0.5, speed: 0.4 });
      }
      // Warning: target reticle pulses while the meteor falls.
      m.warnNext -= dt;
      if (m.warnNext <= 0) {
        m.warnNext = 0.22;
        const p = clamp(m.phaseT / m.phaseDur, 0, 1);
        this.fx.spawnRing(m.x, m.groundY + 0.12, m.z, { r0: 1.2 + p * 2.2, r1: 0.5, dur: 0.5, color: 0xff5d3a, width: 1.2 });
      }
      if (u >= 1) {
        this.scene.remove(m.group);
        this.meteors.splice(i, 1);
        this._meteorImpact(m);
      }
    }
  }

  _meteorImpact(m) {
    const gy = this.city.heightAt(m.x, m.z) + 0.15;
    this.fx.beginEvent('meteor', 10.5);
    this._explode(m.x, m.toY, m.z, {
      color: 0xff6a2a, npcRadius: 12.5, blockRadius: 8.4, power: 1, strength: 16.5, up: 9.5,
      sparks: 36, sparkSpeed: 17, shake: 1.05, shakeDur: 0.8,
      event: 'meteor', smokeHeight: 14, smokePuffs: 9, smokeColor: 0x4e4743, fireCount: 12, markColor: 0xffe4cc,
      fireColors: [0xffe08a, 0xff8a3d, 0xff4a1f], markScale: 1.3, shockScale: 1.25,
    });
    this.city.raiseTerrain(m.x, m.z, -0.72, 5.4);
    this.fx.spawnFlash(m.x, gy + 1.2, m.z, 0xffb066, 10, 0.38);
    this.fx.spawnMushroom(m.x, gy, m.z, 0xff6a2a, { dur: 2.5, height: 9, radius: 5, stemColor: 0xb9a48f, coreColor: 0xffe07a });
    this.fx.fire(m.x, gy + 0.3, m.z, 10, { spread: 3.4, speed: 2.6, life: 1.2, up: 5.5 });
    this._spawnImpactCracks(m.x, m.z, 7, 2.4, 6.0);
    this.aftermaths.push({ kind: 'meteor', x: m.x, z: m.z, y: gy, t: 0, dur: 8.5, radius: 7.5, nextFx: 0.2, nextFire: 0.28 });
    this.crowd.areaMoodEvent(m.x, m.z, 26, { delta: -13, reason: 'Meteoro caiu perto', tag: 'fear', tagDur: 22 });
    this.toast('Impacto de meteoro!');
  }

  _updateOrbs(dt) {
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.t += dt;
      o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      o.group.position.set(o.x, o.y, o.z);
      o.ring.rotation.z += dt * 9;
      o.trailT -= dt;
      if (o.trailT <= 0) {
        o.trailT = 0.045;
        this.fx.burst(o.x, o.y, o.z, 0xb388ff, 2, 1.2, { up: 0, grav: 0.4, life: 0.32, color2: 0x6fd6ff });
      }
      const ground = this.city.heightAt(clamp(o.x, -69, 69), clamp(o.z, -69, 69)) + 0.22;
      if (o.t >= o.life || o.y <= ground || (o.t > 0.07 && this.city.insideWall(o.x, o.z, 0)) || Math.abs(o.x) > 68 || Math.abs(o.z) > 68) {
        this.orbs.splice(i, 1);
        this._orbExplode(o);
      }
    }
  }

  _updateBlackHoles(dt) {
    for (const bh of this.fx.blackHoles) {
      if (bh.dead) continue;
      const grow = clamp(bh.age / 0.55, 0, 1);
      const radius = bh.radius * (0.45 + 0.55 * grow);
      this.crowd.forceField(bh.x, bh.z, radius, dt, {
        strength: 20 * (0.55 + 0.45 * grow), swirl: 11, lift: 2.0, minRadius: 1.25,
        ragdollRadius: radius * 0.82, up: 3.2, keepAlive: true, recover: 5.5,
      });
      for (const d of this.city.debris) {
        if (!d.active) continue;
        const dx = bh.x - d.pos.x, dz = bh.z - d.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > radius || dist < 1e-3) continue;
        const nx = dx / dist, nz = dz / dist;
        d.grounded = false;
        d.vel.x += (nx * 34 - nz * 16) * dt;
        d.vel.z += (nz * 34 + nx * 16) * dt;
        d.vel.y += 3.5 * dt;
      }
      bh._gtick = (bh._gtick ?? 0.15) - dt;
      if (bh._gtick <= 0) {
        bh._gtick = 0.4;
        const dr = clamp(radius * 0.42, 2.2, 4.8);
        this.city.damageArea(bh.x, 2.4, bh.z, dr, 0.55);
        this.fx.spawnRing(bh.x, 0.18, bh.z, { r0: dr * 0.2, r1: radius * 0.85, dur: 0.65, color: 0xb388ff });
        this.fx.dustPuff(bh.x, 0.4, bh.z, 3, { radius: radius * 0.4, life: 1.1, speed: 3.5, up: 1.2, color: 0x9c8ed0 });
      }
      bh._fxT = (bh._fxT ?? 0.1) - dt;
      if (bh._fxT <= 0) {
        bh._fxT = 0.12;
        const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * radius * 0.72;
        const px = bh.x + Math.cos(a) * r, pz = bh.z + Math.sin(a) * r;
        const py = Math.max(0.3, this.city.heightAt(px, pz) + 0.3 + Math.random() * 1.8);
        this.fx.smokeSprite(px, py, pz, 1, { life: 1.5, color: 0x5f4f9c, color2: 0x241a48, size0: 0.9, size1: 2.8, alpha: 0.38, up: 0.7, speed: 0.5 });
        if (Math.random() < 0.4) this.fx.fire(px, py, pz, 1, { spread: 0.4, speed: 0.8, life: 0.55, up: 1.1, colors: [0xd9b8ff, 0xb388ff, 0x6fd6ff] });
        if (Math.random() < 0.35) this.fx.sparkPuff(px, py, pz, 1, 0xb388ff);
        if (Math.random() < 0.12) this.fx.shake(0.12, 0.25);
      }
      if (bh.age >= bh.duration && !bh._residueDone) {
        bh._residueDone = true;
        this.fx.spawnShockwave(bh.x, 2.5, bh.z, radius * 1.25, { dur: 0.8, color: 0xb388ff, opacity: 0.4, squash: 0.7 });
        this.fx.spawnFakeLight(bh.x, 3.2, bh.z, 0xc2a4ff, { dur: 0.7, intensity: 12, radius: radius * 2.5, glows: 3 });
        this.fx.dustPuff(bh.x, 0.5, bh.z, 8, { radius: radius * 0.6, life: 1.8, speed: 5, up: 2.4, color: 0x9b8dc4 });
        this.fx.smokeColumn(bh.x, 0.2, bh.z, { height: 7, puffs: 6, color: 0x514678, color2: 0x241d3d, life: 3.4 });
        this.fx.spawnGroundMark(bh.x, this.city.heightAt(bh.x, bh.z), bh.z, radius * 0.95, { life: 18, color: 0x8a6bd8, scale: 1.1 });
        this.fx.shake(0.55, 0.6);
      }
    }
  }

  _updateTornadoes(dt) {
    for (let i = this.tornadoes.length - 1; i >= 0; i--) {
      const t = this.tornadoes[i];
      t.t += dt;
      t.phaseT += dt;
      const gy = this.city.heightAt(t.x, t.z);

      if (t.phase === 'warning') {
        const u = clamp(t.phaseT / t.phaseDur, 0, 1);
        t.group.position.set(t.x, gy, t.z);
        t.group.scale.setScalar(0.22 + 0.78 * u);
        t.group.rotation.z = Math.sin(t.t * 3.1) * 0.035;
        t.outer.rotation.y += dt * 2.6;
        t.inner.rotation.y -= dt * 3.4;
        t.matOuter.opacity = 0.2 * u * (0.72 + 0.28 * Math.sin(t.t * 9));
        t.matInner.opacity = 0.12 * u;
        t.nextRing -= dt;
        if (t.nextRing <= 0) {
          t.nextRing = 0.32;
          this.fx.spawnRing(t.x, gy + 0.2, t.z, { r0: 0.6, r1: 4 + 6 * u, dur: 0.65, color: 0x8fd6e8 });
          this.fx.dustPuff(t.x, gy + 0.2, t.z, 2, { radius: 3.2, life: 1.1, speed: 3, up: 1.8, color: 0xcfc6b8 });
          const a = Math.random() * TAU, rr = 1.2 + Math.random() * 2.4;
          this.fx.smokeSprite(t.x + Math.cos(a) * rr, gy + 0.8 + Math.random() * 2.2, t.z + Math.sin(a) * rr, 1, {
            life: 1.8, color: 0x8b8580, color2: 0x5a5652, size0: 1.0, size1: 3.0, alpha: 0.34, up: 1.8, speed: 1.2,
          });
          if (Math.random() < 0.4) this.fx.sparkPuff(t.x + rand(-2, 2), gy + 1.5 + Math.random() * 2, t.z + rand(-2, 2), 1, 0xaee7ff);
          if (Math.random() < 0.25) this.fx.spawnFakeLight(t.x, gy + 2.5, t.z, 0x8fd6e8, { dur: 0.28, intensity: 5, radius: 14, glows: 1 });
        }
        if (t.phaseT >= t.phaseDur) {
          t.phase = 'peak'; t.phaseT = 0;
          t.nextDamage = 0.15; t.nextRing = 0; t.nextMood = 0;
          this.fx.spawnShockwave(t.x, gy + 1.8, t.z, 9, { dur: 0.7, color: 0x8fd6e8, opacity: 0.3, squash: 0.7 });
          this.fx.spawnFakeLight(t.x, gy + 4, t.z, 0x8fd6e8, { dur: 0.75, intensity: 10, radius: 22, glows: 2 });
          this.fx.spawnGroundMark(t.x, gy, t.z, 5.6, { life: 16, color: 0x9db6c6, scale: 0.92 });
          this.crowd.areaMoodEvent(t.x, t.z, 24, { delta: -10, reason: 'Tornado destruindo tudo', tag: 'fear', tagDur: 18 });
          this.toast('Tornado formado!');
        }
        continue;
      }

      if (t.phase === 'peak') {
        // Winding path: steer generally toward the centre with a wobble.
        t.heading += Math.sin(t.t * 1.7 + i * 2.1) * dt * 0.7;
        let nx = Math.sin(t.heading), nz = Math.cos(t.heading);
        if (Math.abs(t.x) > 52) nx = -Math.sign(t.x) * Math.abs(nx) - 0.4 * Math.sign(t.x);
        if (Math.abs(t.z) > 52) nz = -Math.sign(t.z) * Math.abs(nz) - 0.4 * Math.sign(t.z);
        const nl = Math.hypot(nx, nz) || 1;
        t.x = clamp(t.x + nx / nl * t.speed * dt, -56, 56);
        t.z = clamp(t.z + nz / nl * t.speed * dt, -56, 56);
        const gy2 = this.city.heightAt(t.x, t.z);
        t.group.position.set(t.x, gy2, t.z);
        t.group.scale.setScalar(1);
        t.group.rotation.z = Math.sin(t.t * 2.3) * 0.055;
        t.outer.rotation.y += dt * 6.5;
        t.inner.rotation.y -= dt * 8.5;
        // Fade out only during the last half second of peak.
        const fade = clamp((t.peakDur - t.phaseT) / 0.5, 0, 1);
        t.matOuter.opacity = (0.2 - 0.06 * (1 - fade)) * fade + 0.06 * (1 - fade) * 0.5;
        t.matInner.opacity = 0.12 * Math.max(0.45, fade);

        this.crowd.forceField(t.x, t.z, 7.8, dt, {
          strength: 12, swirl: 19, lift: 34, minRadius: 1.0, ragdollRadius: 5.8,
          up: 5.5, keepAlive: true, recover: 4.4,
        });
        for (const d of this.city.debris) {
          if (!d.active) continue;
          const dx = t.x - d.pos.x, dz = t.z - d.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 7.8 || dist < 1e-3) continue;
          const ux = dx / dist, uz = dz / dist;
          d.grounded = false;
          d.vel.x += (ux * 18 - uz * 22) * dt;
          d.vel.z += (uz * 18 + ux * 22) * dt;
          d.vel.y += 26 * dt;
        }
        t.nextDamage -= dt;
        if (t.nextDamage <= 0) {
          t.nextDamage = 0.3;
          this.city.damageArea(t.x, 2.8 + Math.sin(t.t * 3) * 1.2, t.z, 4.0, 0.58);
          this.fx.dustPuff(t.x, gy2 + 0.2, t.z, 3, { radius: 3.2, life: 1.1, speed: 4, up: 2.2, color: 0xcfc6b8 });
          if (Math.random() < 0.5) {
            const a = Math.random() * TAU, rr = Math.random() * 3;
            this.fx.smokeSprite(t.x + Math.cos(a) * rr, gy2 + 0.4, t.z + Math.sin(a) * rr, 2, {
              life: 2.1, color: 0x7a7470, color2: 0x4e4946, size0: 1.2, size1: 3.8, alpha: 0.42, up: 2.4, speed: 1.7,
            });
            this.fx.fire(t.x + rand(-1.5, 1.5), gy2 + 0.2, t.z + rand(-1.5, 1.5), 1, { spread: 0.5, speed: 1.2, life: 0.5, up: 1.4 });
          }
        }
        t.nextRing -= dt;
        if (t.nextRing <= 0) {
          t.nextRing = 0.42;
          this.fx.spawnRing(t.x, gy2 + 0.2, t.z, { r0: 0.5, r1: 6.2, dur: 0.5, color: 0x8fd6e8 });
          if (Math.random() < 0.35) this.fx.spawnRing(t.x, gy2 + 0.24, t.z, { r0: 2.2, r1: 0.6, dur: 0.45, color: 0xffffff, delay: 0.05 });
          if (Math.random() < 0.2) this.fx.spawnFakeLight(t.x, gy2 + 2.8, t.z, 0xaee7ff, { dur: 0.26, intensity: 6, radius: 16, glows: 1 });
        }
        t.nextMood -= dt;
        if (t.nextMood <= 0) {
          t.nextMood = 1.8;
          this.crowd.areaMoodEvent(t.x, t.z, 16, { delta: -5, reason: 'Tornado passando', tag: 'fear', tagDur: 14 });
        }
        if (t.phaseT >= t.peakDur) {
          t.phase = 'aftermath'; t.phaseT = 0;
          this.fx.spawnGroundMark(t.x, gy2, t.z, 7.2, { life: 20, color: 0x9db6c6, scale: 1.0 });
          this.aftermaths.push({ kind: 'tornado', x: t.x, z: t.z, y: gy2, t: 0, dur: t.afterDur, radius: 6.5, nextFx: 0.1 });
          this.toast('Tornado perdendo força…');
        }
        continue;
      }

      // Aftermath: the funnel shrinks and fades while light wind settles.
      const u = clamp(t.phaseT / t.afterDur, 0, 1);
      const drift = (1 - u) * 0.9 * dt;
      t.x = clamp(t.x + Math.sin(t.heading) * drift, -56, 56);
      t.z = clamp(t.z + Math.cos(t.heading) * drift, -56, 56);
      const gy3 = this.city.heightAt(t.x, t.z);
      t.group.position.set(t.x, gy3, t.z);
      const sc = 1 - 0.72 * u;
      t.group.scale.set(sc, Math.max(0.15, 1 - u * 0.55), sc);
      t.group.rotation.z = Math.sin(t.t * 2.0) * 0.03 * (1 - u);
      t.outer.rotation.y += dt * 3.2 * (1 - u);
      t.inner.rotation.y -= dt * 4.2 * (1 - u);
      t.matOuter.opacity = 0.12 * (1 - u);
      t.matInner.opacity = 0.08 * (1 - u);
      this.crowd.forceField(t.x, t.z, 6.5 * (1 - 0.35 * u), dt, {
        strength: 5 * (1 - u) + 0.6, swirl: 8 * (1 - u), lift: 5, minRadius: 1.2,
        ragdollRadius: 0, up: 2.0, keepAlive: false, recover: 4.4,
      });
      for (const d of this.city.debris) {
        if (!d.active) continue;
        const dx = t.x - d.pos.x, dz = t.z - d.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 6.5 || dist < 1e-3) continue;
        d.vel.x += (dx / dist * 5 - dz / dist * 4) * dt * (1 - u);
        d.vel.z += (dz / dist * 5 + dx / dist * 4) * dt * (1 - u);
      }
      t.nextFx -= dt;
      if (t.nextFx <= 0) {
        t.nextFx = 0.35;
        this.fx.dustPuff(t.x + rand(-3, 3), gy3 + 0.2, t.z + rand(-3, 3), 2, { radius: 2.6, life: 1.2, speed: 2.4, up: 1.6, color: 0xcfc6b8 });
        if (Math.random() < 0.5) this.fx.smokeSprite(t.x + rand(-3, 3), gy3 + 0.5, t.z + rand(-3, 3), 1, {
          life: 2.0, color: 0x8b8580, color2: 0x5a5652, size0: 1.0, size1: 3.0, alpha: 0.3, up: 1.4, speed: 1.2,
        });
      }
      if (t.phaseT >= t.afterDur) {
        this.scene.remove(t.group);
        t.matOuter.dispose(); t.matInner.dispose();
        this.tornadoes.splice(i, 1);
      }
    }
  }

  _updateTsunamis(dt) {
    for (let i = this.tsunamis.length - 1; i >= 0; i--) {
      const w = this.tsunamis[i];
      w.t += dt;
      w.phaseT += dt;
      const [matWall, matCrest, matBase] = w.mats;

      if (w.phase === 'warning') {
        const u = clamp(w.phaseT / w.phaseDur, 0, 1);
        w.group.position.set(w.originX, Math.sin(w.t * 3.2) * 0.12, w.originZ);
        w.group.scale.set(1, 0.45 + 0.12 * Math.sin(w.t * 3.2) + 0.1 * u, 1);
        matWall.opacity = 0.42 * u;
        matCrest.opacity = 0.55 * u;
        matBase.opacity = 0.22 * u;
        w.nextRing -= dt;
        if (w.nextRing <= 0) {
          w.nextRing = 0.45;
          const gy = this.city.heightAt(clamp(w.targetX, -68, 68), clamp(w.targetZ, -68, 68));
          this.fx.spawnRing(w.targetX, gy + 0.12, w.targetZ, { r0: 1.0 + 2 * u, r1: 9.5, dur: 0.9, color: 0x4fb8ff });
          const dx = rand(-30, 30);
          const ex = w.originX + (w.dirX === 0 ? dx : 0);
          const ez = w.originZ + (w.dirZ === 0 ? dx : 0);
          this.fx.foam(ex, 0.8, ez, 2, { speed: 1.6, spread: 3.2 });
          this.fx.smokeSprite(ex, 1.2, ez, 1, { life: 1.6, color: 0xbfe6ff, color2: 0x7fbde6, size0: 1.2, size1: 3.2, alpha: 0.26, up: 0.8, speed: 0.8 });
          const gyT = this.city.heightAt(px, pz);
          if (Math.random() < 0.5) this.fx.spawnFakeLight(px, gyT + 1.2, pz, 0x4fb8ff, { dur: 0.4, intensity: 4, radius: 18, glows: 1 });
        }
        if (w.phaseT >= w.phaseDur) {
          w.phase = 'peak'; w.phaseT = 0; w.nextFx = 0; w.nextMood = 0;
          this.crowd.cityMoodEvent({ delta: -5, reason: 'Onda gigante chegando', tag: 'fear', tagDur: 18 });
          this.fx.spawnShockwave(w.originX, 1.4, w.originZ, 28, { dur: 1.2, color: 0xbfefff, opacity: 0.24, squash: 0.36 });
          this.fx.shake(0.35, 0.8);
          this.toast('Tsunami chegando!');
        }
        continue;
      }

      if (w.phase === 'peak') {
        w.s += w.speed * dt;
        const frontX = w.originX + w.dirX * w.s;
        const frontZ = w.originZ + w.dirZ * w.s;
        w.frontX = frontX; w.frontZ = frontZ; w.x = frontX; w.z = frontZ;
        w.group.position.set(frontX, 0.08 + Math.sin(w.t * 4.2) * 0.08, frontZ);
        w.group.scale.set(1, 1 + Math.sin(w.t * 5.1) * 0.035, 1);
        matWall.opacity = 0.78;
        matCrest.opacity = 0.9;
        matBase.opacity = 0.4;

        const cam = this.camera.position;
        const camDist = Math.hypot(cam.x - frontX, cam.z - frontZ);
        w.nextFx -= dt;
        if (w.nextFx <= 0) {
          w.nextFx = 0.13;
          if (camDist < 78) {
            const lat = (Math.random() - 0.5) * w.width * 0.94;
            const lx = clamp(frontX + (-w.dirZ) * lat, -68, 68);
            const lz = clamp(frontZ + (w.dirX) * lat, -68, 68);
            const hy = Math.max(0.35, this.city.heightAt(lx, lz) + 0.25);
            this.fx.foam(lx, hy, lz, 1, { speed: 1.5, spread: 1.2 });
            if (Math.random() < 0.35) this.fx.waterJet(lx, hy + 0.2, lz, w.dirX, 0.4, w.dirZ, 1, 0.8);
            if (Math.random() < 0.42) {
              this.fx.smokeSprite(lx, hy + 0.4, lz, 1, {
                life: 1.7, color: 0xd6efff, color2: 0x7fb8dd, size0: 1.3, size1: 3.8, alpha: 0.3, up: 0.9, speed: 0.9,
              });
              this.fx.dustPuff(lx, hy, lz, 1, { radius: 1.6, life: 0.8, speed: 2.0, up: 1.2, color: 0xcfe8f5 });
            }
            if (Math.random() < 0.28) this.fx.spawnFakeLight(lx, hy + 1.4, lz, 0x6fd6ff, { dur: 0.4, intensity: 5, radius: 18, glows: 1 });
          }
        }

        // Sweep citizens: ragdoll and carry them along the wave direction.
        for (const npc of this.crowd.npcs) {
          if (npc.controlled || npc.mode === 'home') continue;
          const dx = npc.pos.x - frontX, dz = npc.pos.z - frontZ;
          const along = dx * w.dirX + dz * w.dirZ;
          const lat = dx * (-w.dirZ) + dz * w.dirX;
          if (Math.abs(lat) > w.width / 2) continue;
          if (npc.mode === 'ragdoll') {
            if (along > -9 && along < 4 && npc.rag) {
              npc.rag.vx += w.dirX * 16 * dt;
              npc.rag.vz += w.dirZ * 16 * dt;
              npc.rag.vy += 4 * dt;
            }
          } else if (along > -2.0 && along < 3.0) {
            const vx = w.dirX * w.speed * 0.75 + (-w.dirZ) * lat * 0.25;
            const vz = w.dirZ * w.speed * 0.75 + w.dirX * lat * 0.25;
            if (this.crowd.ragdollize(npc, vx, 3.6 + Math.random() * 2.2, vz, { recover: 4.8 })) {
              this.crowd.addMoodEvent(npc, -6, 'Levado(a) pela tsunami', 'fear', 18);
            }
          }
        }

        // Buildings in the wave path take a single heavy hit as it passes.
        for (const b of this.city.buildings) {
          if (!b.active || w.hitBuildings.has(b.index)) continue;
          const dx = b.x - frontX, dz = b.z - frontZ;
          const along = dx * w.dirX + dz * w.dirZ;
          const lat = dx * (-w.dirZ) + dz * w.dirX;
          const reach = b.size * 0.5 + 1.5;
          if (Math.abs(lat) > w.width / 2 + b.size * 0.5) continue;
          if (along > reach || along < -reach) continue;
          w.hitBuildings.add(b.index);
          this.city.damageArea(b.x, 1.2, b.z, Math.max(4.2, b.size * 0.62), 0.82, { collapseAt: 0.42 });
          const gyB = this.city.heightAt(b.x, b.z);
          this.fx.foam(b.x, 1.0, b.z, 2, { speed: 2.2, spread: 3.2, vx: w.dirX * 8, vz: w.dirZ * 8 });
          this.fx.dustPuff(b.x, gyB + 0.4, b.z, 2, { radius: 2.5, life: 1.1, speed: 3, up: 1.6, color: 0xd9e7ef });
          this.fx.spawnRing(b.x, gyB + 0.2, b.z, { r0: 1.2, r1: b.size, dur: 0.7, color: 0x6fd6ff });
          this.fx.smokeColumn(b.x, gyB + 0.2, b.z, { height: 4.5, puffs: 4, color: 0xbfc8cc, color2: 0x6d7a82, life: 2.4 });
          this.fx.spawnShockwave(b.x, gyB + 1.2, b.z, 7, { dur: 0.55, color: 0xbfefff, opacity: 0.26, squash: 0.55 });
          this.fx.shake(0.24, 0.35);
        }

        // Push loose debris in the wave band.
        for (const d of this.city.debris) {
          if (!d.active) continue;
          const dx = d.pos.x - frontX, dz = d.pos.z - frontZ;
          const along = dx * w.dirX + dz * w.dirZ;
          const lat = dx * (-w.dirZ) + dz * w.dirX;
          if (Math.abs(lat) > w.width / 2 || along < -6 || along > 5) continue;
          d.grounded = false;
          d.vel.x += (w.dirX * 20 - (-w.dirZ) * 6) * dt;
          d.vel.z += (w.dirZ * 20 + w.dirX * 6) * dt;
          d.vel.y += 7 * dt;
        }

        w.nextMood -= dt;
        if (w.nextMood <= 0) {
          w.nextMood = 1.4;
          this.crowd.areaMoodEvent(frontX, frontZ, 24, { delta: -7, reason: 'Onda gigante', tag: 'fear', tagDur: 16 });
        }

        if (w.s >= w.travel) {
          w.phase = 'aftermath'; w.phaseT = 0; w.nextFx = 0;
          this.crowd.cityMoodEvent({ delta: -4, reason: 'Cidade alagada', tag: 'grief', tagDur: 18 });
          const mx = clamp(w.targetX, -55, 55), mz = clamp(w.targetZ, -55, 55);
          this.fx.spawnGroundMark(mx, this.city.heightAt(mx, mz), mz, 20, { life: 24, color: 0x8fd6ff, scale: 1.0 });
          this.fx.spawnShockwave(mx, 0.8, mz, 24, { dur: 1.1, color: 0xbfefff, opacity: 0.2, squash: 0.28 });
          this.aftermaths.push({ kind: 'tsunami', x: mx, z: mz, y: 0, t: 0, dur: w.afterDur + 0.6, radius: 22, nextFx: 0.15 });
          this.toast('A água está recuando…');
        }
        continue;
      }

      // Aftermath: the wave collapses into a low sheet of water that recedes
      // back across the flooded streets while foam and puddles linger.
      const u = clamp(w.phaseT / w.afterDur, 0, 1);
      w.s -= w.speed * 0.62 * dt;
      const fx2 = w.originX + w.dirX * w.s;
      const fz2 = w.originZ + w.dirZ * w.s;
      w.frontX = fx2; w.frontZ = fz2; w.x = fx2; w.z = fz2;
      w.group.position.set(fx2, 0.05 + Math.sin(w.t * 2.8) * 0.04, fz2);
      w.group.scale.set(1, Math.max(0.06, 0.72 - 0.64 * u), 1);
      matWall.opacity = 0.58 * (1 - u);
      matCrest.opacity = 0.72 * (1 - u);
      matBase.opacity = 0.3 * (1 - u) * (1 - u);
      w.nextFx -= dt;
      if (w.nextFx <= 0) {
        w.nextFx = 0.22;
        const lat = (Math.random() - 0.5) * w.width * 0.95;
        const lx = clamp(fx2 + (-w.dirZ) * lat, -67, 67);
        const lz = clamp(fz2 + (w.dirX) * lat, -67, 67);
        const hy = this.city.heightAt(lx, lz) + 0.1;
        this.fx.foam(lx, hy, lz, 1, { speed: 1.0, spread: 1.8 });
        if (Math.random() < 0.35) this.fx.spawnRing(lx, hy, lz, { r0: 0.5, r1: 3.2, dur: 1.3, color: 0x8fd6ff });
      }
      if (w.phaseT >= w.afterDur) {
        this._disposeTsunami(w);
        this.tsunamis.splice(i, 1);
      }
    }
  }

  _updateQuake(dt) {
    const q = this.quake;
    if (!q) return;
    q.t += dt;
    q.phaseT += dt;
    q.next -= dt;
    q.nextCrack -= dt;

    if (q.phase === 'warning') {
      const u = clamp(q.phaseT / q.warningDur, 0, 1);
      if (q.next <= 0) {
        q.next = 0.32;
        this.fx.shake(0.1 + 0.28 * u, 0.34);
        const a = rand(0, TAU), r = rand(10, 56);
        const x = clamp(Math.cos(a) * r, -64, 64), z = clamp(Math.sin(a) * r, -64, 64);
        const gy = this.city.heightAt(x, z) + 0.05;
        this.fx.spawnCrack(x, gy, z, rand(0, TAU), rand(2, 4.5), rand(0.12, 0.22), 16 + Math.random() * 8);
        this.fx.dustPuff(x, gy + 0.1, z, 2, { radius: 1.6, life: 1.0, speed: 1.4, up: 0.8, color: 0xcfc6b8 });
        if (Math.random() < 0.35) this.fx.sparkPuff(x, gy + 0.4, z, 1, 0xffd166);
        if (Math.random() < 0.25) this.fx.spawnFakeLight(x, gy + 1.4, z, 0xf2b84b, { dur: 0.5, intensity: 5, radius: 16, glows: 1 });
      }
      if (q.phaseT >= q.warningDur) {
        q.phase = 'peak'; q.phaseT = 0; q.next = 0;
        this.crowd.cityMoodEvent({ delta: -5, reason: 'Terremoto devastador', tag: 'fear', tagDur: 16 });
        this.fx.spawnShockwave(0, 1.2, 0, 34, { dur: 1.3, color: 0xf2b84b, opacity: 0.26, squash: 0.45 });
        this.fx.spawnFakeLight(0, 4, 0, 0xf2b84b, { dur: 1.0, intensity: 8, radius: 44, glows: 2 });
        this.fx.shake(0.85, 3.2);
        this.toast('Terremoto! Segure-se!');
      }
      return;
    }

    if (q.phase === 'peak') {
      if (q.next <= 0) {
        q.next = 0.26;
        const active = this.city.buildings.filter(b => b.active);
        if (active.length) {
          const b = active[(Math.random() * active.length) | 0];
          const px = b.x + rand(-b.size * 0.35, b.size * 0.35);
          const pz = b.z + rand(-b.size * 0.35, b.size * 0.35);
          this.city.damageArea(px, b.H * 0.42, pz, rand(2.6, 3.9), 0.72);
          this.fx.dustPuff(px, 1.0, pz, 4, { radius: 2.8, life: 1.2, speed: 2.6, up: 1.4, color: 0xcfc6b8 });
          this.fx.smokeSprite(px, 1.4, pz, 2, { life: 2.0, color: 0x9a938c, color2: 0x5e5954, size0: 1.2, size1: 3.4, alpha: 0.36, up: 1.6, speed: 1.4 });
          const gy = this.city.heightAt(px, pz) + 0.16;
          this.fx.spawnRing(px, gy, pz, { r0: 0.5, r1: 5.0, dur: 0.5, color: 0xf2b84b });
          this.fx.spawnShockwave(px, 1.0, pz, 5.2, { dur: 0.5, color: 0xf2b84b, opacity: 0.24, squash: 0.5 });
          this.fx.spawnFakeLight(px, 2.0, pz, 0xf2b84b, { dur: 0.42, intensity: 6, radius: 18, glows: 1 });
          this.fx.fire(px, gy + 0.1, pz, 2, { spread: 1.2, speed: 1.2, life: 0.5, up: 1.5, colors: [0xffe08a, 0xffa24a] });
          if (Math.random() < 0.25) this.fx.spawnFlash(px, gy + 0.8, pz, 0xffd58a, 4, 0.2);
          if (Math.random() < 0.45) {
            this.fx.spawnCrack(px, gy - 0.1, pz, rand(0, TAU), rand(2.4, 5.4), rand(0.14, 0.26), 16 + Math.random() * 8);
          }
          this._spawnImpactCracks(px, pz, 2, 2.4, 4.6);
        }
        for (const npc of this.crowd.npcs) {
          if (npc.controlled || npc.mode === 'home' || npc.mode === 'ragdoll') continue;
          if (Math.random() < 0.22) {
            const a = rand(0, TAU), s = rand(2.5, 5.5);
            this.crowd.ragdollize(npc, Math.sin(a) * s, rand(2.8, 4.6), Math.cos(a) * s, { recover: 4.2 });
          }
        }
        this.fx.shake(0.42, 0.42);
      }
      if (q.phaseT >= q.peakDur) {
        q.phase = 'aftermath'; q.phaseT = 0; q.next = 0.5;
        this.crowd.cityMoodEvent({ delta: -3, reason: 'Tremor de terra', tag: 'fear', tagDur: 12 });
        this.fx.shake(0.45, 1.0);
        this.toast('Réplicas do terremoto…');
      }
      return;
    }

    // Aftermath: weaker aftershocks, dust and cracks.
    if (q.next <= 0) {
      q.next = 0.72 + Math.random() * 0.5;
      const active = this.city.buildings.filter(b => b.active);
      if (active.length) {
        const b = active[(Math.random() * active.length) | 0];
        const px = b.x + rand(-b.size * 0.3, b.size * 0.3);
        const pz = b.z + rand(-b.size * 0.3, b.size * 0.3);
        this.city.damageArea(px, 1.4, pz, rand(1.8, 2.8), 0.5);
        this.fx.dustPuff(px, 0.6, pz, 2, { radius: 2.0, life: 1.0, speed: 2.0, up: 1.2, color: 0xcfc6b8 });
        const gy = this.city.heightAt(px, pz) + 0.14;
        this.fx.spawnRing(px, gy, pz, { r0: 0.4, r1: 3.0, dur: 0.6, color: 0xd9b06a });
        this.fx.spawnCrack(px, gy - 0.08, pz, rand(0, TAU), rand(1.6, 3.4), rand(0.1, 0.18), 12 + Math.random() * 6);
      }
      for (const npc of this.crowd.npcs) {
        if (npc.controlled || npc.mode === 'home' || npc.mode === 'ragdoll') continue;
        if (Math.random() < 0.06) {
          const a = rand(0, TAU), s = rand(1.4, 3.0);
          this.crowd.ragdollize(npc, Math.sin(a) * s, rand(1.8, 3.0), Math.cos(a) * s, { recover: 3.2 });
        }
      }
      this.fx.shake(0.2, 0.3);
    }
    if (q.phaseT >= q.afterDur) this.quake = null;
  }

  _updateDomains(dt) {
    for (let i = this.domains.length - 1; i >= 0; i--) {
      const d = this.domains[i];
      d.t += dt;
      d.next -= dt;
      if (d.next <= 0) {
        d.next = 0.32;
        d.pulse++;
        const ang = d.pulse * 1.1;
        this.city.damageArea(d.x, d.y, d.z, 7.0, 0.78);
        this.crowd.radialBlast(d.x, d.z, 7.6, { strength: 9.5, up: 5.6, recover: 4.4 });
        this._spawnSlash(d.x, d.y, d.z, ang, d.pulse % 2 ? 0xff4d6d : 0xff9ab0, 1.35);
        this.fx.spawnRing(d.x, this.city.heightAt(d.x, d.z) + 0.2, d.z, { r0: 1.0, r1: 7.8, dur: 0.5, color: 0xff4d6d });
        this.fx.spawnRing(d.x, this.city.heightAt(d.x, d.z) + 0.2, d.z, { r0: 6.5, r1: 1.0, dur: 0.55, color: 0xff9ab0 });
        this.fx.burst(d.x, d.y, d.z, 0xff4d6d, 10, 10, { up: 3, life: 0.45, color2: 0xffd6e2 });
        this.fx.spawnShockwave(d.x, 1.2, d.z, 8.4, { dur: 0.5, color: 0xff4d6d, opacity: 0.28, squash: 0.6 });
        this.fx.spawnFakeLight(d.x, 2.4, d.z, 0xff4d6d, { dur: 0.38, intensity: 9, radius: 20, glows: 2 });
        this.fx.spawnGroundMark(d.x, this.city.heightAt(d.x, d.z), d.z, 6.8, { life: 12, color: 0xffb8c8, scale: 0.95 });
        this.fx.smokeSprite(d.x, 0.5, d.z, 2, { life: 1.8, color: 0x8a3f5a, color2: 0x3f1f2c, size0: 1.2, size1: 3.6, alpha: 0.32, up: 1.6, speed: 1.4 });
        this.fx.shake(0.32, 0.34);
      }
      if (d.t >= d.dur) this.domains.splice(i, 1);
    }
  }

  _updateSlashes(dt) {
    for (const s of this.slashes) {
      if (!s.active) continue;
      s.t += dt;
      const u = s.t / s.dur;
      if (u >= 1) { s.active = false; s.mesh.visible = false; continue; }
      const sc = s.scale0 * (0.72 + 0.5 * easeOut(u));
      s.mesh.scale.setScalar(sc);
      s.mesh.rotation.y = s.yaw + (u - 0.5) * 0.45;
      s.mesh.material.opacity = Math.pow(1 - u, 1.4) * 0.95;
    }
  }

  // -------------------------------------------------------------- hero update
  _updateHero(dt, joy, keys) {
    const h = this.hero;
    let mx = joy.x, my = joy.y;
    if (keys && keys.size) {
      const kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const ky = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      mx += kx; my += ky;
      const turn = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0);
      if (turn) h.camYaw += turn * dt * 1.7;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    const amt = Math.min(1, len);
    const sy = Math.sin(h.camYaw), cy = Math.cos(h.camYaw);
    // Camera-relative movement on the ground plane.
    const dirX = -sy * my + cy * mx;
    const dirZ = -cy * my - sy * mx;

    const prevX = h.x, prevZ = h.z;
    let moving = false;
    if (h.dashT > 0) {
      h.dashT = Math.max(0, h.dashT - dt);
      moving = true;
      const step = h.speed * 4.2 * dt;
      _pos.x = h.x + h.dashX * step;
      _pos.z = h.z + h.dashZ * step;
      this.city.resolveCircle(_pos, h.radius);
      h.x = _pos.x; h.z = _pos.z;
      h.yaw = Math.atan2(h.dashX, h.dashZ);
    } else if (amt > 0.001) {
      moving = true;
      const speedMult = h.hyperT > 0 ? 2.35 : 1;
      const step = h.speed * speedMult * amt * dt;
      _pos.x = h.x + dirX * step;
      _pos.z = h.z + dirZ * step;
      this.city.resolveCircle(_pos, h.radius);
      h.x = _pos.x; h.z = _pos.z;
      h.yaw = dampAngle(h.yaw, Math.atan2(dirX, dirZ), 13, dt);
    }

    // Vertical follow: stair ramps are smooth, floor steps are damped, and
    // larger drops use gravity.
    const surf = this.surfaceAt(h.x, h.z, h.y);
    if (surf.kind === 'stair') {
      h.y = damp(h.y, surf.y, 26, dt);
      h.vy = 0;
    } else if (surf.y >= h.y - 0.26) {
      h.y = damp(h.y, surf.y, 18, dt);
      h.vy = 0;
    } else {
      h.vy -= 26 * dt;
      h.y += h.vy * dt;
      if (h.y <= surf.y) { h.y = surf.y; h.vy = 0; }
    }

    // Timed speed/lunge effects.
    if (h.hyperT > 0) {
      h.hyperT = Math.max(0, h.hyperT - dt);
      h.trailT -= dt;
      if (h.trailT <= 0) {
        h.trailT = 0.055;
        const hcy = h.y + h.model.chestY * h.scale;
        if (Math.hypot(h.x - prevX, h.z - prevZ) > 0.01) {
          this.fx.bolt(prevX, hcy, prevZ, h.x + rand(-0.4, 0.4), hcy + rand(-0.25, 0.25), h.z + rand(-0.4, 0.4), { life: 0.18, color: 0x7ef3ff });
        }
        this.fx.burst(h.x, hcy, h.z, 0x7ef3ff, 3, 3.5, { up: 0.4, life: 0.28, grav: 1 });
        this.fx.spawnRing(h.x, h.y + 0.15, h.z, { r0: 0.25, r1: 1.9, dur: 0.3, color: 0x35e7ff });
        this.city.damageArea(h.x, hcy, h.z, 1.5, 0.92);
        this.crowd.radialBlast(h.x, h.z, 2.3, { strength: 7, up: 3.5, recover: 4.0 });
      }
    }
    if (h.dashT > 0) {
      h.trailT -= dt;
      if (h.trailT <= 0) {
        h.trailT = 0.05;
        this.fx.spawnRing(h.x, h.y + 0.15, h.z, { r0: 0.25, r1: 2.0, dur: 0.3, color: 0xffd166 });
        this.fx.dustPuff(h.x, h.y + 0.15, h.z, 2, { radius: 0.6, life: 0.6, speed: 1.8, up: 0.8 });
        this.crowd.radialBlast(h.x, h.z, 1.7, { strength: 8, up: 3.2, recover: 3.8 });
      }
    }

    h.moveAmt = damp(h.moveAmt, moving ? 1 : 0, 10, dt);
    const pace = h.hyperT > 0 ? 15 : 8.6;
    h.phase += dt * (moving ? pace : 1.4);
    if (h.attackT > 0) h.attackT = Math.max(0, h.attackT - dt);
    this._updateHeroVisual(dt);
    this._updateHeroCamera();
  }

  _updateHeroVisual(dt) {
    const h = this.hero;
    if (!h) return;
    const m = h.model;
    const swing = Math.sin(h.phase) * 0.68 * h.moveAmt;
    m.legL.rotation.x = swing;
    m.legR.rotation.x = -swing;
    m.armL.rotation.x = -swing * 0.82;
    m.armR.rotation.x = swing * 0.82;
    if (h.attackT > 0) {
      const k = Math.sin((1 - h.attackT / 0.25) * Math.PI);
      m.armR.rotation.x = -1.65 * Math.max(0, k);
      m.armL.rotation.x = 0.5 * Math.max(0, k);
    }
    // Keep the rig grounded: the walk cycle comes from the legs, never a
    // positive body bob that would lift the shoes off the pavement.
    m.body.position.y = 0;
    m.root.position.set(h.x, h.y, h.z);
    m.root.rotation.y = h.yaw;
    if (m.extras.orb) {
      // The void orb orbits the actual left-hand anchor of the arm rig.
      const armX = m.armL.rotation.x;
      const reach = 0.65;
      m.extras.orb.position.set(
        m.armL.position.x,
        m.armL.position.y - Math.cos(armX) * reach + Math.sin(this.time * 2.4) * 0.035,
        -Math.sin(armX) * reach + 0.07,
      );
      m.extras.orb.rotation.y += dt * 2.5;
      if (m.extras.orbRing) m.extras.orbRing.rotation.z += dt * 3;
    }
    if (m.extras.ribbon) m.extras.ribbon.rotation.x = 0.2 + Math.sin(this.time * 6 + h.phase) * 0.12 * h.moveAmt;
  }

  _updateHeroCamera() {
    const h = this.hero;
    if (!h) return;
    const cp = Math.cos(h.camPitch), sp = Math.sin(h.camPitch);
    const sy = Math.sin(h.camYaw), cy = Math.cos(h.camYaw);
    const fx = -sy * cp, fy = sp, fz = -cy * cp;
    // Aim at the vertical middle of the full rig so head and feet both stay
    // comfortably inside the third-person frame at every zoom level.
    const targetY = h.y + h.model.height * 0.5 * h.scale;
    let cx = h.x - fx * h.camDist;
    let cyy = targetY - fy * h.camDist;
    const cz = h.z - fz * h.camDist;
    const gx = clamp(cx, -69.5, 69.5), gz = clamp(cz, -69.5, 69.5);
    const floor = this.city.heightAt(gx, gz) + 0.4;
    if (cyy < floor) cyy = floor;
    this.camera.position.set(cx, cyy, cz);
    this.camera.rotation.set(h.camPitch, h.camYaw, 0, 'YXZ');
  }

  _updateHeroShadow() {
    const h = this.hero;
    if (!h) { this.heroShadow.visible = false; return; }
    this.heroShadow.visible = true;
    this.heroShadow.position.set(h.x, h.y + 0.035, h.z);
    this.heroShadow.scale.set(h.scale, 1, h.scale);
  }
}
