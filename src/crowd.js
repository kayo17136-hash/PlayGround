import * as THREE from '../vendor/three.module.js';
import { WORLD, BUILDINGS, HERO_DEFS, makeResidents, SHIFT_LABEL } from './config.js';
import { clamp, TAU, damp, dampAngle, pick } from './utils.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _root = new THREE.Matrix4(), _loc = new THREE.Matrix4(), _loc2 = new THREE.Matrix4(), _out = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _c = new THREE.Color();

const ROUTINES = {
  day: 'Acorda 07h · Trabalha 08h–12h e 13h–17h · Lazer 17h–19h30 · Em casa após 19h30',
  early: 'Trabalha 06h30–11h30 e 12h30–15h · Lazer 15h–18h · Em casa após 18h',
  evening: 'Lazer 09h–12h30 · Trabalha 13h–17h30 e 18h–21h30 · Em casa após 21h30',
  night: 'Trabalha 22h–06h · Dorme 06h–15h · Lazer 15h–21h · Volta ao trabalho 21h',
};

function scheduleFor(shift) {
  const hm = (h, m = 0) => h * 60 + m;
  if (shift === 'day') return [
    { a: 0, b: hm(7), intent: 'home' }, { a: hm(7), b: hm(12), intent: 'work' }, { a: hm(12), b: hm(13), intent: 'leisure' },
    { a: hm(13), b: hm(17), intent: 'work' }, { a: hm(17), b: hm(19, 30), intent: 'leisure' }, { a: hm(19, 30), b: 1440, intent: 'home' },
  ];
  if (shift === 'early') return [
    { a: 0, b: hm(5, 45), intent: 'home' }, { a: hm(5, 45), b: hm(11, 30), intent: 'work' }, { a: hm(11, 30), b: hm(12, 30), intent: 'leisure' },
    { a: hm(12, 30), b: hm(15), intent: 'work' }, { a: hm(15), b: hm(18), intent: 'leisure' }, { a: hm(18), b: 1440, intent: 'home' },
  ];
  if (shift === 'evening') return [
    { a: 0, b: hm(9), intent: 'home' }, { a: hm(9), b: hm(12, 30), intent: 'leisure' }, { a: hm(12, 30), b: hm(17, 30), intent: 'work' },
    { a: hm(17, 30), b: hm(18), intent: 'leisure' }, { a: hm(18), b: hm(21, 30), intent: 'work' }, { a: hm(21, 30), b: 1440, intent: 'home' },
  ];
  return [
    { a: 0, b: hm(6), intent: 'work' }, { a: hm(6), b: hm(15), intent: 'home' }, { a: hm(15), b: hm(21), intent: 'leisure' },
    { a: hm(21), b: 1440, intent: 'work' },
  ];
}

export class Crowd {
  constructor(scene, city, fx) {
    this.scene = scene; this.city = city; this.fx = fx;
    this.npcs = [];
    this.schedule = null;
    this.marker = null;
    this.markerNpc = -1;
    this._initMeshes();
    this._createNpcs();
    this._initMarker();
    this.schedule = null;
  }

  _initMeshes() {
    const mk = (geo, mat, count) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    const n = WORLD.npcCount;
    const torsoMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const hairMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.torsoMesh = mk(new THREE.BoxGeometry(0.48, 0.64, 0.28), torsoMat, n);
    this.headMesh = mk(new THREE.SphereGeometry(0.195, 10, 8), skinMat, n);
    this.hairMesh = mk(new THREE.SphereGeometry(0.205, 10, 6, 0, TAU, 0, Math.PI * 0.62), hairMat, n);
    this.legLMesh = mk(new THREE.CylinderGeometry(0.095, 0.078, 0.82, 6), torsoMat, n);
    this.legRMesh = mk(new THREE.CylinderGeometry(0.095, 0.078, 0.82, 6), torsoMat, n);
    this.armLMesh = mk(new THREE.CylinderGeometry(0.078, 0.062, 0.62, 6), torsoMat, n);
    this.armRMesh = mk(new THREE.CylinderGeometry(0.078, 0.062, 0.62, 6), torsoMat, n);
    this.shadowMesh = mk(new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0a1020, transparent: true, opacity: 0.23, depthWrite: false }), n);
    this.shadowMesh.renderOrder = 1;
    this.partMeshes = [this.torsoMesh, this.headMesh, this.hairMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh, this.shadowMesh];
    for (const m of this.partMeshes) {
      for (let i = 0; i < n; i++) m.setMatrixAt(i, ZERO);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  _createNpcs() {
    const residents = makeResidents();
    const workSlotCount = {};
    residents.forEach((r, i) => {
      const sched = scheduleFor(r.shift);
      const homeB = this.city.buildings[r.homeId], workB = this.city.buildings[r.workId];
      workSlotCount[r.workId] = (workSlotCount[r.workId] || 0) + 1;
      const npc = {
        ...r, index: i, sched,
        mode: 'home', want: null, walk: null, rag: null, controlled: false,
        pos: new THREE.Vector3(0, 0, 0), yaw: 0, baseY: 0.16, moving: false, moveAmt: 0,
        animPhase: r.seed * TAU, waitTimer: 0, workSlot: workSlotCount[r.workId] - 1,
        hiddenDrawn: false, _recoverCount: 0, leisurePoi: -1,
        colors: { torso: new THREE.Color(r.shirt), legs: new THREE.Color(r.pants), hair: new THREE.Color(r.hair), skin: new THREE.Color(r.skin) },
      };
      npc._home = homeB; npc._work = workB;
      this.npcs.push(npc);
    });
    // per-instance part colours
    const setCol = (mesh, i, color) => mesh.setColorAt(i, color);
    this.npcs.forEach((npc, i) => {
      setCol(this.torsoMesh, i, npc.colors.torso); setCol(this.armLMesh, i, npc.colors.torso); setCol(this.armRMesh, i, npc.colors.torso);
      setCol(this.legLMesh, i, npc.colors.legs); setCol(this.legRMesh, i, npc.colors.legs);
      setCol(this.headMesh, i, npc.colors.skin); setCol(this.hairMesh, i, npc.colors.hair); setCol(this.shadowMesh, i, _c.set(0xffffff));
    });
    for (const m of this.partMeshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  _initMarker() {
    const geo = new THREE.RingGeometry(0.64, 0.8, 28).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.marker = new THREE.Mesh(geo, mat);
    this.marker.visible = false; this.marker.renderOrder = 4;
    this.scene.add(this.marker);
  }

  setHighlight(npcId) {
    this.markerNpc = npcId;
    if (npcId == null || npcId < 0 || !this.npcs[npcId]) { this.marker.visible = false; return; }
    this.marker.visible = true;
  }

  // ------------------------------------------------------------- routines
  initAtTime(hour) {
    for (const npc of this.npcs) {
      npc.mode = ''; npc.want = null; npc.walk = null; npc.rag = null; npc.controlled = false; npc.hiddenDrawn = false;
      const want = this.effectiveWant(npc, hour);
      const homeDoor = this.city.nav.nodes[npc._home.doorNodeId];
      npc.pos.x = homeDoor.x; npc.pos.z = homeDoor.z;
      if (want === 'work') {
        const b = npc._work;
        if (b.active) {
          this.placeInsideWork(npc, b);
          npc.want = 'work'; npc.mode = 'work';
        } else { npc.want = 'leisure'; this.forceLeisure(npc, homeDoor.id, true); }
      } else if (want === 'leisure') {
        npc.want = 'leisure';
        const homeNode = homeDoor.id;
        const target = this.pickLeisure(npc, homeNode, hour);
        if (Math.random() < 0.55) {
          this.startTravel(npc, homeNode, target, 'leisure');
          // fast-forward a random fraction of the route so the plaza is populated at load
          this.advanceWalk(npc, Math.random() * 0.45);
        } else {
          this.forceLeisure(npc, homeNode, true);
        }
      } else {
        npc.want = 'home'; npc.mode = 'home'; npc.hiddenDrawn = false;
      }
    }
  }

  effectiveWant(npc, hour) {
    const minutes = (((hour % 24) + 24) % 24) * 60;
    let intent = 'home';
    for (const seg of npc.sched) { if (minutes >= seg.a && minutes < seg.b) { intent = seg.intent; break; } }
    if (intent === 'work' && !npc._work.active) return 'leisure';
    if (intent === 'home' && !npc._home.active) return 'leisure';
    if (intent === 'leisure' && !npc._home.active && npc.mode === 'home') return 'leisure';
    return intent;
  }

  pickLeisure(npc, fromId, hour) {
    const nav = this.city.nav;
    const m = (((hour % 24) + 24) % 24) * 60;
    const lunch = npc.shift === 'day' && m >= 720 && m < 780;
    const dinner = npc.shift === 'evening' && m >= 1050 && m < 1080;
    const earlyLunch = npc.shift === 'early' && m >= 690 && m < 750;
    const preferPlaza = lunch || dinner || earlyLunch || npc.shift === 'night' || Math.random() < 0.45;
    let pool = preferPlaza ? nav.plazaPoi : nav.streetPoi;
    if (Math.random() < 0.14 && !lunch) pool = nav.plazaPoi;
    // Avoid always picking the exact same spot for everybody.
    let id = pick(pool);
    if (id === fromId) id = pick(pool);
    return id;
  }

  forceLeisure(npc, startNode, skipWalk = false) {
    const hour = this.hour ?? 9;
    const target = this.pickLeisure(npc, startNode, hour);
    if (skipWalk) {
      const n = this.city.nav.nodes[target];
      npc.mode = 'leisure_idle'; npc.walk = null; npc.pos.x = n.x; npc.pos.z = n.z;
      npc.waitTimer = 3 + Math.random() * 10; npc.yaw = Math.random() * TAU; npc.leisurePoi = target; npc.moving = false;
    } else this.startTravel(npc, startNode, target, 'leisure');
  }

  startTravel(npc, startId, targetId, dest) {
    const nav = this.city.nav;
    const path = nav.path(startId, targetId);
    if (!path.length) { npc.mode = ''; return; }
    const start = nav.nodes[path[0]];
    npc.pos.x = start.x; npc.pos.z = start.z;
    npc.walk = { nodes: path, i: 0, dest, targetId };
    npc.mode = 'walk'; npc.moving = true; npc.hiddenDrawn = false;
  }

  advanceWalk(npc, fraction) {
    const w = npc.walk;
    if (!w || w.nodes.length < 2) return;
    const nav = this.city.nav;
    // move along the path until we've covered `fraction` of total length
    let total = 0;
    for (let i = 0; i < w.nodes.length - 1; i++) {
      const a = nav.nodes[w.nodes[i]], b = nav.nodes[w.nodes[i + 1]];
      total += Math.hypot(a.x - b.x, a.z - b.z);
    }
    let remain = total * clamp(fraction, 0, 0.92);
    for (let i = 0; i < w.nodes.length - 1; i++) {
      const a = nav.nodes[w.nodes[i]], b = nav.nodes[w.nodes[i + 1]];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (remain <= d) {
        const t = d > 0 ? remain / d : 0;
        npc.pos.x = a.x + (b.x - a.x) * t; npc.pos.z = a.z + (b.z - a.z) * t;
        npc.yaw = Math.atan2(b.x - a.x, b.z - a.z);
        w.i = i;
        return;
      }
      remain -= d;
    }
  }

  placeInsideWork(npc, b) {
    const slot = b.workSlots[npc.workSlot % b.workSlots.length];
    const wx = b.x + slot.lx * b.cos + slot.lz * b.sin;
    const wz = b.z - slot.lx * b.sin + slot.lz * b.cos;
    npc.pos.x = wx; npc.pos.z = wz; npc.baseY = this.city.heightAt(b.x, b.z) + 0.16;
    npc.yaw = slot.yaw + b.yaw; npc.mode = 'work'; npc.walk = null; npc.moving = false; npc.leisurePoi = -1;
  }

  enterWant(npc, want, hour) {
    if (npc.mode === 'ragdoll' || npc.controlled) return;
    if (want === 'home') {
      if (npc.mode === 'home') return;
      const b = npc._home;
      if (!b.active) { this.forceLeisure(npc, this.nearestNodeId(npc)); return; }
      const start = npc.mode === 'work' ? npc._work.doorNodeId : this.nearestNodeId(npc);
      this.startTravel(npc, start, b.doorNodeId, 'home');
    } else if (want === 'work') {
      if (npc.mode === 'work') return;
      if (npc.mode === 'walk' && npc.walk.dest === 'work' && npc.walk.targetId === npc._work.doorNodeId) return;
      const b = npc._work;
      if (!b.active) { this.forceLeisure(npc, this.nearestNodeId(npc)); return; }
      const start = npc.mode === 'home' ? npc._home.doorNodeId : this.nearestNodeId(npc);
      this.startTravel(npc, start, b.doorNodeId, 'work');
    } else {
      if (npc.mode === 'leisure_idle') return;
      if (npc.mode === 'walk' && npc.walk.dest === 'leisure') return;
      const start = npc.mode === 'home' ? npc._home.doorNodeId : (npc.mode === 'work' ? npc._work.doorNodeId : this.nearestNodeId(npc));
      const target = this.pickLeisure(npc, start, hour);
      this.startTravel(npc, start, target, 'leisure');
    }
  }

  nearestNodeId(npc) {
    return this.city.nav.nearest(npc.pos.x, npc.pos.z);
  }

  arrive(npc) {
    const w = npc.walk;
    const dest = w ? w.dest : 'leisure';
    npc.walk = null; npc.moving = false;
    if (dest === 'work') {
      const b = npc._work;
      if (b.active) this.placeInsideWork(npc, b); else npc.mode = '';
    } else if (dest === 'home') {
      npc.mode = 'home'; npc.hiddenDrawn = false;
    } else {
      npc.mode = 'leisure_idle'; npc.waitTimer = 2.5 + Math.random() * 9; npc.leisurePoi = w ? w.targetId : -1;
      npc.yaw = Math.random() * TAU;
    }
  }

  // ------------------------------------------------------------- ragdoll / violence
  ragdollize(npc, vx, vy, vz, opts = {}) {
    if (npc.controlled) return false;
    if (npc.mode === 'home') return false;
    if (npc.mode === 'ragdoll') {
      npc.rag.vx += vx * 0.6; npc.rag.vz += vz * 0.6; npc.rag.vy = Math.max(npc.rag.vy, vy * 0.6);
      npc.rag.timer = Math.min(npc.rag.timer, 1.5); npc.rag.rest = 0;
      return true;
    }
    const ground = this.city.heightAt(npc.pos.x, npc.pos.z);
    const isWork = npc.mode === 'work';
    const y = (isWork ? npc.baseY : ground + 0.05) + 0.95;
    const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const startQ = new THREE.Quaternion().setFromAxisAngle(axis, (Math.random() - 0.5) * 0.7);
    npc.rag = {
      vx, vy: Math.max(vy, 2.2) + 1.8 + Math.random() * 1.4, vz,
      quat: startQ, ang: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 10),
      timer: 0, rest: 0, seed: Math.random() * 12, recover: opts.recover ?? (4.0 + Math.random() * 1.6),
    };
    npc.mode = 'ragdoll'; npc.walk = null; npc.moving = false; npc.pos.y = y; npc.hiddenDrawn = false;
    return true;
  }

  radialBlast(cx, cz, radius, opts = {}) {
    const strength = opts.strength ?? 11, up = opts.up ?? 4.5, inward = !!opts.inward, swirl = opts.swirl ?? 0;
    const hits = [];
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'home') continue;
      const dx = npc.pos.x - cx, dz = npc.pos.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > radius + 0.35) continue;
      const f = 1 - 0.5 * clamp(d / (radius + 0.001), 0, 1);
      let nx = dx / (d || 1), nz = dz / (d || 1);
      if (inward) { nx = -nx; nz = -nz; }
      const tx = -dz / (d || 1), tz = dx / (d || 1);
      const vx = nx * strength * f + tx * swirl * f;
      const vz = nz * strength * f + tz * swirl * f;
      const vy = inward ? (opts.up ?? 2.6) : up * (0.55 + 0.45 * Math.random());
      if (this.ragdollize(npc, vx, vy, vz, opts)) hits.push(npc);
    }
    return hits;
  }

  coneBlast(x, z, yaw, range, halfAngle, opts = {}) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const strength = opts.strength ?? 12, up = opts.up ?? 5;
    const cosHalf = Math.cos(halfAngle);
    const hits = [];
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'home') continue;
      const dx = npc.pos.x - x, dz = npc.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d > range + 0.3) continue;
      const nx = dx / (d || 1), nz = dz / (d || 1);
      if (d > 0.7 && nx * fx + nz * fz < cosHalf) continue;
      const f = 1 - 0.45 * clamp(d / (range + 0.001), 0, 1);
      const side = (Math.random() - 0.5) * 0.5;
      const vx = (fx + side * -fz) * strength * f, vz = (fz + side * fx) * strength * f;
      if (this.ragdollize(npc, vx, up * (0.6 + 0.4 * Math.random()), vz, opts)) hits.push(npc);
    }
    return hits;
  }

  // Continuous radial force field used by black holes and tornadoes. Anyone
  // caught by the field is thrown into a stylized ragdoll and then pulled /
  // swirled around the core without ever being permanently removed.
  forceField(cx, cz, radius, dt, opts = {}) {
    const strength = opts.strength ?? 20;
    const swirl = opts.swirl ?? 8;
    const lift = opts.lift ?? 0;
    const minRadius = opts.minRadius ?? 1.0;
    const ragdollRadius = opts.ragdollRadius ?? radius;
    const hits = [];
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'home') continue;
      let dx = cx - npc.pos.x, dz = cz - npc.pos.z;
      let d = Math.hypot(dx, dz);
      if (d > radius) continue;
      if (npc.mode !== 'ragdoll') {
        if (d > ragdollRadius) continue;
        const nx = dx / (d || 1), nz = dz / (d || 1);
        if (!this.ragdollize(npc, nx * strength * 0.5, opts.up ?? 3.6, nz * strength * 0.5, opts)) continue;
        hits.push(npc);
        dx = cx - npc.pos.x; dz = cz - npc.pos.z; d = Math.hypot(dx, dz);
      }
      if (npc.mode !== 'ragdoll' || !npc.rag) continue;
      const r = npc.rag;
      const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
      r.vx += (nx * strength - nz * swirl) * dt;
      r.vz += (nz * strength + nx * swirl) * dt;
      if (lift) r.vy += lift * dt;
      if (opts.keepAlive) r.rest = Math.min(r.rest, 0.2);
      if (d < minRadius) {
        npc.pos.x -= nx * (minRadius - d);
        npc.pos.z -= nz * (minRadius - d);
      }
    }
    return hits;
  }

  // Nearest hit position to a point, including NPCs standing inside buildings.
  nearestHittable(x, z, radius) {
    let best = null, bd = radius;
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'home') continue;
      const d = Math.hypot(npc.pos.x - x, npc.pos.z - z);
      if (d < bd) { bd = d; best = npc; }
    }
    return best;
  }

  recoverRagdoll(npc) {
    npc.rag = null; npc.walk = null;
    const nid = this.city.nav.nearest(clamp(npc.pos.x, -68.5, 68.5), clamp(npc.pos.z, -68.5, 68.5));
    const n = this.city.nav.nodes[nid];
    npc.pos.x = n.x; npc.pos.z = n.z; npc.mode = ''; npc.want = null; npc.moving = false;
  }

  // ------------------------------------------------------------- possession
  possess(npcId) {
    const npc = this.npcs[npcId];
    if (!npc) return null;
    if (npc.mode === 'ragdoll') this.recoverRagdoll(npc);
    if (npc.mode === 'home' || npc.mode === 'work') {
      // Step outside so the player starts the situation on the street, never
      // boxed inside a hollow building shell.
      const b = npc.mode === 'work' ? npc._work : npc._home;
      const n = this.city.nav.nodes[b.doorNodeId] || this.city.nav.nodes[this.nearestNodeId(npc)];
      npc.pos.x = n.x; npc.pos.z = n.z; npc.mode = 'leisure_idle'; npc.want = null;
    }
    npc.controlled = true; npc.walk = null; npc.mode = 'controlled'; npc.rag = null; npc.hiddenDrawn = false;
    const by = npc.baseY && this.city.buildingAt(npc.pos.x, npc.pos.z, -0.4) ? this.city.heightAt(npc.pos.x, npc.pos.z) + 0.16 : this.city.heightAt(npc.pos.x, npc.pos.z) + 0.02;
    return { npc, x: npc.pos.x, z: npc.pos.z, y: by, yaw: npc.yaw };
  }

  releaseNpc(npcId, x, z, yaw = 0) {
    const npc = this.npcs[npcId];
    if (!npc) return;
    npc.controlled = false; npc.mode = ''; npc.want = null; npc.walk = null; npc.rag = null;
    const nid = this.city.nav.nearest(x, z);
    const n = this.city.nav.nodes[nid];
    // If released far from the sidewalk network, snap to the nearest node.
    const far = Math.hypot(x - n.x, z - n.z) > 1.6;
    npc.pos.x = far ? n.x : x; npc.pos.z = far ? n.z : z; npc.yaw = yaw;
    npc.waitTimer = 1.5 + Math.random() * 3;
  }

  onBuildingCollapse(b, opts = {}) {
    // Workers caught inside tumble out through the entrance; residents become unhoused.
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'ragdoll') continue;
      if (npc.mode === 'work' && npc.workId === b.index) {
        const out = b.doorOut;
        const dx = Math.cos(b.angle || b.yaw), dz = -Math.sin(b.yaw);
        const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
        npc.pos.x = out.x; npc.pos.z = out.z;
        this.ragdollize(npc, fx * 7 + (Math.random() - 0.5) * 5, 4 + Math.random() * 3, fz * 7 + (Math.random() - 0.5) * 5, { recover: 4.5 });
      }
    }
  }

  onRebuild() {
    for (const npc of this.npcs) {
      if (npc.mode === 'ragdoll') this.recoverRagdoll(npc);
      npc.want = null;
    }
  }

  // ------------------------------------------------------------- update
  update(dt, hour, time) {
    this.hour = hour; this.time = time;
    for (const npc of this.npcs) this.updateNpc(npc, dt, hour, time);
    this.renderCrowd(dt, time);
    // highlight ring follows its npc
    if (this.marker.visible && this.markerNpc >= 0) {
      const npc = this.npcs[this.markerNpc];
      if (npc && npc.mode !== 'home' && !npc.controlled) {
        const gy = this.city.heightAt(npc.pos.x, npc.pos.z) + 0.07;
        this.marker.position.set(npc.pos.x, gy, npc.pos.z);
        const sc = 1 + Math.sin(time * 4) * 0.08;
        this.marker.scale.set(sc, 1, sc);
      } else this.marker.visible = false;
    }
  }

  updateNpc(npc, dt, hour, time) {
    if (npc.controlled) return;
    if (npc.mode === 'ragdoll') {
      const r = npc.rag;
      r.timer += dt;
      const ground = this.city.heightAt(npc.pos.x, npc.pos.z) + 0.36;
      r.vy -= 26 * dt;
      npc.pos.x += r.vx * dt; npc.pos.y += r.vy * dt; npc.pos.z += r.vz * dt;
      if (npc.pos.y < ground) {
        npc.pos.y = ground;
        if (r.vy < -2.2 && this.fx && this.fx.dustPuff) {
          this.fx.dustPuff(npc.pos.x, ground - 0.28, npc.pos.z, 2, { radius: 0.4, life: 0.55, speed: 1.4, up: 0.8 });
        }
        if (r.vy < 0) r.vy = -r.vy * 0.36;
        r.vx *= 0.7; r.vz *= 0.7; r.ang.multiplyScalar(0.66);
        if (Math.abs(r.vy) < 1.1 && Math.hypot(r.vx, r.vz) < 0.8) r.rest += dt; else r.rest = 0;
      }
      // map bounds
      if (Math.abs(npc.pos.x) > 69) { npc.pos.x = Math.sign(npc.pos.x) * 69; r.vx *= -0.45; }
      if (Math.abs(npc.pos.z) > 69) { npc.pos.z = Math.sign(npc.pos.z) * 69; r.vz *= -0.45; }
      // integrate quaternion by angular velocity
      const ang = r.ang.length();
      if (ang > 0.01) {
        _q.setFromAxisAngle(_p.copy(r.ang).multiplyScalar(1 / ang), ang * dt);
        r.quat.premultiply(_q).normalize();
      }
      if (r.timer > r.recover || (r.rest > 1.0 && r.timer > 1.4)) this.recoverRagdoll(npc);
      return;
    }

    const want = this.effectiveWant(npc, hour);
    if (npc.mode === '' || want !== npc.want) {
      npc.want = want;
      this.enterWant(npc, want, hour);
    }
    if (npc.mode === 'walk') {
      const w = npc.walk;
      if (!w) { npc.mode = ''; return; }
      const nav = this.city.nav;
      let step = npc.speed * dt;
      let guard = 0;
      npc.moving = true;
      while (step > 0 && guard++ < 4) {
        if (w.i >= w.nodes.length - 1) { this.arrive(npc); break; }
        const a = nav.nodes[w.nodes[w.i]], b = nav.nodes[w.nodes[w.i + 1]];
        const dx = b.x - npc.pos.x, dz = b.z - npc.pos.z;
        const d = Math.hypot(dx, dz);
        if (d <= step + 0.0001) {
          npc.pos.x = b.x; npc.pos.z = b.z; step -= d; w.i++;
          if (w.i >= w.nodes.length - 1) { this.arrive(npc); break; }
        } else {
          npc.pos.x += dx / d * step; npc.pos.z += dz / d * step;
          npc.yaw = dampAngle(npc.yaw, Math.atan2(dx, dz), 10, dt);
          step = 0;
        }
      }
      npc.animPhase += dt * 5.2;
    } else if (npc.mode === 'leisure_idle') {
      npc.moving = false;
      npc.waitTimer -= dt;
      npc.yaw += Math.sin(time * 0.4 + npc.seed * 20) * dt * 0.18;
      if (npc.waitTimer <= 0 && npc.want === 'leisure') {
        const start = this.nearestNodeId(npc);
        const target = this.pickLeisure(npc, start, hour);
        this.startTravel(npc, start, target, 'leisure');
      }
      npc.animPhase += dt * 0.4;
    } else if (npc.mode === 'work') {
      npc.moving = false;
      npc.animPhase += dt * 0.5;
    } else {
      npc.moving = false;
    }
    npc.moveAmt = damp(npc.moveAmt, npc.moving ? 1 : 0, 8, dt);
  }

  renderCrowd(dt, time) {
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.mode === 'home' || npc.controlled) { this.hideAt(i, npc); continue; }
      npc.hiddenDrawn = false;
      if (npc.mode === 'ragdoll') { this.poseRagdoll(i, npc, time); continue; }
      const ground = npc.mode === 'work' ? npc.baseY : this.city.heightAt(npc.pos.x, npc.pos.z) + 0.02;
      const m = npc.moveAmt;
      const bob = Math.abs(Math.sin(npc.animPhase)) * 0.035 * m + Math.sin(time * 1.8 + npc.seed * 12) * 0.012 * (1 - m);
      _e.set(0, npc.yaw, 0);
      _q.setFromEuler(_e);
      _p.set(npc.pos.x, ground + bob, npc.pos.z);
      _root.compose(_p, _q, _s.set(1, 1, 1));
      const swing = Math.sin(npc.animPhase) * 0.62 * m;
      const armSw = Math.sin(npc.animPhase) * 0.5 * m;
      const idleArm = Math.sin(time * 1.6 + npc.seed * 9) * 0.05 * (1 - m);
      // torso, head, hair
      this.setSimple(this.torsoMesh, i, _root, 0, 1.18, 0);
      this.setSimple(this.headMesh, i, _root, 0, 1.605, 0);
      _loc.compose(_p.set(0, 1.628, -0.022), _q.identity(), _s.set(1.06, 1.0, 1.08));
      _out.multiplyMatrices(_root, _loc); this.hairMesh.setMatrixAt(i, _out);
      // legs
      this.setLimb(this.legLMesh, i, _root, -0.125, 0.86, 0, swing, 0, 0, 0.41);
      this.setLimb(this.legRMesh, i, _root, 0.125, 0.86, 0, -swing, 0, 0, 0.41);
      // arms
      this.setLimb(this.armLMesh, i, _root, -0.315, 1.435, 0, -armSw + idleArm, 0, -0.09, 0.31);
      this.setLimb(this.armRMesh, i, _root, 0.315, 1.435, 0, armSw - idleArm, 0, 0.09, 0.31);
      // contact shadow
      _loc.compose(_p.set(npc.pos.x, ground + 0.035, npc.pos.z), _q.identity(), _s.set(1.05, 1, 1.05));
      this.shadowMesh.setMatrixAt(i, _loc);
    }
    for (const m of this.partMeshes) m.instanceMatrix.needsUpdate = true;
  }

  setSimple(mesh, i, root, x, y, z) {
    _loc.compose(_p.set(x, y, z), _q.identity(), _s.set(1, 1, 1));
    _out.multiplyMatrices(root, _loc);
    mesh.setMatrixAt(i, _out);
  }

  setLimb(mesh, i, root, px, py, pz, rx, ry, rz, down) {
    _e.set(rx, ry, rz); _q.setFromEuler(_e);
    _loc.compose(_p.set(px, py, pz), _q, _s.set(1, 1, 1));
    _loc2.makeTranslation(0, -down, 0);
    _out.multiplyMatrices(root, _loc).multiply(_loc2);
    mesh.setMatrixAt(i, _out);
  }

  poseRagdoll(i, npc, time) {
    const r = npc.rag;
    _root.compose(npc.pos, r.quat, _s.set(1, 1, 1));
    _loc2.makeTranslation(0, -0.9, 0);
    _root.multiply(_loc2);
    const tt = r.timer + r.seed;
    this.setSimple(this.torsoMesh, i, _root, 0, 1.18, 0);
    this.setSimple(this.headMesh, i, _root, 0, 1.605, 0);
    _loc.compose(_p.set(0, 1.628, -0.022), _q.identity(), _s.set(1.06, 1, 1.08));
    _out.multiplyMatrices(_root, _loc); this.hairMesh.setMatrixAt(i, _out);
    const kick = Math.max(0, 1 - r.timer * 0.35);
    this.setLimb(this.legLMesh, i, _root, -0.125, 0.86, 0, 0.45 + Math.sin(tt * 8.5) * 0.75 * kick + 0.25, 0, -0.28, 0.41);
    this.setLimb(this.legRMesh, i, _root, 0.125, 0.86, 0, -0.4 + Math.cos(tt * 7.4) * 0.75 * kick - 0.1, 0, 0.3, 0.41);
    this.setLimb(this.armLMesh, i, _root, -0.315, 1.435, 0, -0.9 + Math.sin(tt * 9.2) * 0.6, 0, -1.15, 0.31);
    this.setLimb(this.armRMesh, i, _root, 0.315, 1.435, 0, -1.0 + Math.cos(tt * 8.1) * 0.6, 0, 1.15, 0.31);
    const gy = this.city.heightAt(npc.pos.x, npc.pos.z) + 0.035;
    _loc.compose(_p.set(npc.pos.x, gy, npc.pos.z), _q.identity(), _s.set(1.15, 1, 1.15));
    this.shadowMesh.setMatrixAt(i, _loc);
  }

  hideAt(i, npc) {
    if (npc.hiddenDrawn) return;
    for (const m of this.partMeshes) m.setMatrixAt(i, ZERO);
    npc.hiddenDrawn = true;
  }

  // ------------------------------------------------------------- info
  status(npc) {
    if (npc.controlled) return 'Sob seu controle';
    if (npc.mode === 'home') return `Em casa · ${npc._home.name}`;
    if (npc.mode === 'work') return `Trabalhando · ${npc._work.name}`;
    if (npc.mode === 'ragdoll') return 'Atordoado(a) · ragdoll';
    if (npc.mode === 'walk') {
      if (npc.walk?.dest === 'work') return `A caminho do trabalho · ${npc._work.name}`;
      if (npc.walk?.dest === 'home') return `Voltando para casa · ${npc._home.name}`;
      return 'Passeando pela cidade';
    }
    if (npc.mode === 'leisure_idle') return 'Aproveitando o tempo livre';
    return 'Na cidade';
  }

  getInfo(npc) {
    return {
      npc, name: npc.name, age: npc.age, job: npc.job, jobIcon: npc.jobIcon, jobColor: npc.jobColor,
      home: npc._home.name, work: npc._work.name, shift: SHIFT_LABEL[npc.shift], routine: ROUTINES[npc.shift],
      status: this.status(npc), shirt: npc.shirt,
    };
  }

  getVisibleCount() {
    let c = 0;
    for (const n of this.npcs) if (n.mode !== 'home' && !n.controlled) c++;
    return c;
  }

  chestWorld(npc) {
    if (npc.mode === 'ragdoll') return { x: npc.pos.x, y: npc.pos.y, z: npc.pos.z };
    const g = npc.mode === 'work' ? npc.baseY : this.city.heightAt(npc.pos.x, npc.pos.z) + 0.02;
    return { x: npc.pos.x, y: g + 1.12, z: npc.pos.z };
  }
}
