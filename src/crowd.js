import * as THREE from '../vendor/three.module.js';
import { WORLD, BUILDINGS, HERO_DEFS, makeResidents, SHIFT_LABEL } from './config.js';
import { clamp, TAU, damp, dampAngle, pick, makeCanvas } from './utils.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _root = new THREE.Matrix4(), _loc = new THREE.Matrix4(), _loc2 = new THREE.Matrix4(), _out = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _handL = new THREE.Vector3(), _handR = new THREE.Vector3();
const _handQL = new THREE.Quaternion(), _handQR = new THREE.Quaternion();
const _tv = new THREE.Vector3(), _tq = new THREE.Quaternion(), _hq = new THREE.Quaternion();
const _c = new THREE.Color();

const ROUTINES = {
  day: 'Acorda 07h · Trabalha 08h–12h e 13h–17h · Lazer 17h–19h30 · Em casa após 19h30',
  early: 'Trabalha 06h30–11h30 e 12h30–15h · Lazer 15h–18h · Em casa após 18h',
  evening: 'Lazer 09h–12h30 · Trabalha 13h–17h30 e 18h–21h30 · Em casa após 21h30',
  night: 'Trabalha 22h–06h · Dorme 06h–15h · Lazer 15h–21h · Volta ao trabalho 21h',
};

// ------------------------------------------------------------------ mood
const MOOD_TICK = 2.0;
const MOOD_STATES = {
  happy: { label: 'Feliz', icon: '😊', color: '#ffd166', size: 0.78 },
  calm: { label: 'Calmo', icon: '🙂', color: '#8fe3b0', size: 0.56 },
  sad: { label: 'Triste', icon: '😢', color: '#7fb8ff', size: 0.86 },
  angry: { label: 'Irritado', icon: '😠', color: '#ff7a6b', size: 0.94 },
  afraid: { label: 'Com medo', icon: '😨', color: '#c39bff', size: 1.0 },
};
const MOOD_KEYS = Object.keys(MOOD_STATES);

function moodStateOf(npc) {
  const m = npc.mood;
  if (npc.moodTag && npc.moodTagT > 0 && m < 76) {
    if (npc.moodTag === 'fear') return 'afraid';
    if (npc.moodTag === 'anger') return 'angry';
    if (npc.moodTag === 'grief') return 'sad';
  }
  if (m >= 78) return 'happy';
  if (m >= 56) return 'calm';
  if (m >= 40) return 'sad';
  if (m >= 24) return 'angry';
  return 'afraid';
}

function moodSpeed(npc) {
  switch (npc.moodState) {
    case 'happy': return 1.07;
    case 'sad': return 0.82;
    case 'angry': return 1.15;
    case 'afraid': return 1.26;
    default: return 1;
  }
}

function moodWait(npc) {
  switch (npc.moodState) {
    case 'happy': return 0.9;
    case 'sad': return 1.45;
    case 'angry': return 0.62;
    case 'afraid': return 0.5;
    default: return 1;
  }
}

function makeMoodTexture(state) {
  const def = MOOD_STATES[state];
  const canvas = makeCanvas(64, 64);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  // soft halo
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, 'rgba(8,18,40,0.55)');
  grad.addColorStop(1, 'rgba(8,18,40,0)');
  g.fillStyle = grad;
  g.beginPath(); g.arc(32, 32, 31, 0, TAU); g.fill();
  // face
  g.fillStyle = def.color;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 3;
  g.beginPath(); g.arc(32, 32, 21, 0, TAU); g.fill(); g.stroke();
  g.fillStyle = '#16213a';
  g.strokeStyle = '#16213a';
  g.lineWidth = 3;
  g.lineCap = 'round';
  if (state === 'happy') {
    g.beginPath(); g.arc(24, 27, 3.2, Math.PI, TAU); g.stroke();
    g.beginPath(); g.arc(40, 27, 3.2, Math.PI, TAU); g.stroke();
    g.beginPath(); g.arc(32, 33, 10, 0.12 * Math.PI, 0.88 * Math.PI); g.stroke();
  } else if (state === 'calm') {
    g.beginPath(); g.arc(24, 28, 2, 0, TAU); g.fill();
    g.beginPath(); g.arc(40, 28, 2, 0, TAU); g.fill();
    g.beginPath(); g.arc(32, 36, 7, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  } else if (state === 'sad') {
    g.beginPath(); g.arc(24, 28, 2.4, 0, TAU); g.fill();
    g.beginPath(); g.arc(40, 28, 2.4, 0, TAU); g.fill();
    g.beginPath(); g.arc(26, 27, 4.5, 0.1 * Math.PI, 0.9 * Math.PI); g.stroke();
    g.beginPath(); g.arc(32, 44, 9, 1.15 * Math.PI, 1.85 * Math.PI); g.stroke();
    g.fillStyle = '#d8f1ff';
    g.beginPath(); g.ellipse(43, 35, 2.4, 4, 0, 0, TAU); g.fill();
  } else if (state === 'angry') {
    g.beginPath(); g.moveTo(18, 22); g.lineTo(28, 27); g.stroke();
    g.beginPath(); g.moveTo(46, 22); g.lineTo(36, 27); g.stroke();
    g.beginPath(); g.arc(24, 30, 2.4, 0, TAU); g.fill();
    g.beginPath(); g.arc(40, 30, 2.4, 0, TAU); g.fill();
    g.beginPath(); g.arc(32, 46, 9, 1.15 * Math.PI, 1.85 * Math.PI); g.stroke();
  } else {
    g.beginPath(); g.arc(24, 27, 3.4, 0, TAU); g.fill();
    g.beginPath(); g.arc(40, 27, 3.4, 0, TAU); g.fill();
    g.fillStyle = '#16213a';
    g.beginPath(); g.ellipse(32, 42, 6.5, 8, 0, 0, TAU); g.fill();
    g.fillStyle = '#d8f1ff';
    g.beginPath(); g.ellipse(47, 17, 2.6, 4.4, 0.5, 0, TAU); g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

// ------------------------------------------------------------------ work tools
const TOOL_STYLES = {
  stethoscope: { key: 'stethoscope', anim: 'exam', effect: 'none', body: [0.035, 0.3, 0.035], head: [0.13, 0.13, 0.05], color: '#e9fbff', headColor: '#8fd0e6' },
  blueprint: { key: 'blueprint', anim: 'plan', effect: 'none', body: [0.4, 0.025, 0.3], head: [0.24, 0.008, 0.17], color: '#eef6ff', headColor: '#58d8ff' },
  clipboard: { key: 'clipboard', anim: 'write', effect: 'none', body: [0.23, 0.022, 0.31], head: [0.13, 0.012, 0.19], color: '#efe7d6', headColor: '#5b7fb5' },
  tablet: { key: 'tablet', anim: 'type', effect: 'none', body: [0.26, 0.032, 0.19], head: [0.2, 0.012, 0.13], color: '#3a4252', headColor: '#6fd6ff' },
  radio: { key: 'radio', anim: 'patrol', effect: 'none', body: [0.075, 0.18, 0.055], head: [0.022, 0.1, 0.022], color: '#2a3242', headColor: '#7ee0ff' },
  hose: { key: 'hose', anim: 'spray', effect: 'water', body: [0.09, 0.09, 0.38], head: [0.13, 0.13, 0.13], color: '#d64d43', headColor: '#f2c36b' },
  pan: { key: 'pan', anim: 'stir', effect: 'steam', body: [0.3, 0.06, 0.3], head: [0.045, 0.26, 0.045], color: '#4a4f5e', headColor: '#2b2f3a' },
  tray: { key: 'tray', anim: 'serve', effect: 'none', body: [0.34, 0.025, 0.25], head: [0.13, 0.11, 0.13], color: '#d9b357', headColor: '#f4f8fb' },
  cup: { key: 'cup', anim: 'stir', effect: 'steam', body: [0.095, 0.15, 0.095], head: [0.11, 0.022, 0.11], color: '#f4f8fb', headColor: '#8a4b2a' },
  box: { key: 'box', anim: 'stock', effect: 'none', body: [0.3, 0.25, 0.25], head: [0.21, 0.08, 0.17], color: '#c69a68', headColor: '#e5b97f' },
  book: { key: 'book', anim: 'sort', effect: 'none', body: [0.2, 0.27, 0.055], head: [0.17, 0.035, 0.045], color: '#7a4d33', headColor: '#f0d9b5' },
  wrench: { key: 'wrench', anim: 'repair', effect: 'spark', body: [0.045, 0.31, 0.045], head: [0.17, 0.09, 0.06], color: '#9aa6b8', headColor: '#cfd8e3' },
  screwdriver: { key: 'screwdriver', anim: 'repair', effect: 'spark', body: [0.04, 0.25, 0.04], head: [0.055, 0.12, 0.055], color: '#e58a3c', headColor: '#c7d0dd' },
  hammer: { key: 'hammer', anim: 'hammer', effect: 'dust', body: [0.05, 0.35, 0.05], head: [0.23, 0.1, 0.1], color: '#b98858', headColor: '#9aa6b8' },
};

function workStyleFor(npc) {
  if (npc.jobRole === 'architect') return TOOL_STYLES.blueprint;
  if (npc.jobRole === 'builder') return TOOL_STYLES.hammer;
  const job = npc.job || '';
  const type = npc._work?.type || '';
  if (type === 'hospital') return TOOL_STYLES.stethoscope;
  if (type === 'clinic') return TOOL_STYLES.clipboard;
  if (type === 'bank') return TOOL_STYLES.tablet;
  if (type === 'police') return TOOL_STYLES.radio;
  if (type === 'fire') return TOOL_STYLES.hose;
  if (type === 'restaurant') return /Cozinheir/.test(job) ? TOOL_STYLES.pan : TOOL_STYLES.tray;
  if (type === 'cafe') return TOOL_STYLES.cup;
  if (type === 'bookshop') return TOOL_STYLES.book;
  if (type === 'dealership') return /Mecânic/.test(job) ? TOOL_STYLES.wrench : TOOL_STYLES.tablet;
  if (type === 'electronics') return TOOL_STYLES.screwdriver;
  if (type === 'market' || type === 'fashion' || type === 'pharmacy') return TOOL_STYLES.box;
  return TOOL_STYLES.tablet;
}

function animSpeed(anim, construction = false) {
  switch (anim) {
    case 'type': return 5.2;
    case 'exam': return 2.2;
    case 'plan': return 1.5;
    case 'write': return 4.0;
    case 'patrol': return 1.3;
    case 'spray': return 6.2;
    case 'stir': return 3.0;
    case 'serve': return 2.2;
    case 'stock': return 2.8;
    case 'sort': return 3.1;
    case 'repair': return 4.6;
    case 'hammer': return construction ? 4.8 : 4.2;
    default: return 2.0;
  }
}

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
    this.moodAccum = 0;
    this.hazards = [];
    this._initMeshes();
    this._createNpcs();
    this._initMoodCues();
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
    // Legs reach all the way to the pavement (hip y=0.86, length 0.86).
    this.legLMesh = mk(new THREE.CylinderGeometry(0.095, 0.078, 0.86, 6), torsoMat, n);
    this.legRMesh = mk(new THREE.CylinderGeometry(0.095, 0.078, 0.86, 6), torsoMat, n);
    this.armLMesh = mk(new THREE.CylinderGeometry(0.078, 0.062, 0.62, 6), torsoMat, n);
    this.armRMesh = mk(new THREE.CylinderGeometry(0.078, 0.062, 0.62, 6), torsoMat, n);
    this.handMesh = mk(new THREE.SphereGeometry(0.066, 6, 5), skinMat, n);
    this.shoeMesh = mk(new THREE.BoxGeometry(0.16, 0.1, 0.27), new THREE.MeshLambertMaterial({ color: 0x242b38 }), n);
    this.shadowMesh = mk(new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0a1020, transparent: true, opacity: 0.23, depthWrite: false }), n);
    this.shadowMesh.renderOrder = 1;
    // Hand tools shared by every worker: body + head, one instanced draw each.
    this.toolMesh = mk(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    this.toolHeadMesh = mk(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    // Far LOD (>35 units): a single capsule torso and sphere head silhouette
    // replace every limb, garment, shadow and tool for two instanced draws.
    this.silBodyMesh = mk(new THREE.CapsuleGeometry(0.215, 0.98, 3, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    this.silHeadMesh = mk(new THREE.SphereGeometry(0.2, 7, 5), new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    this.partMeshes = [
      this.torsoMesh, this.headMesh, this.hairMesh, this.legLMesh, this.legRMesh,
      this.armLMesh, this.armRMesh, this.handMesh, this.shoeMesh, this.shadowMesh,
      this.toolMesh, this.toolHeadMesh, this.silBodyMesh, this.silHeadMesh,
    ];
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
        mood: 62 + Math.round(r.seed * 24), moodState: 'calm', moodTag: null, moodTagT: 0,
        moodReasons: [{ label: 'Rotina tranquila', delta: 0 }], moodEvents: [], moodDirty: true, fxT: Math.random() * 1.5,
        constructionSite: null, constructionSlot: -1, _toolKey: '', _toolOn: false,
      };
      npc._home = homeB; npc._work = workB;
      npc.workStyle = workStyleFor(npc);
      npc.moodState = moodStateOf(npc);
      this.npcs.push(npc);
    });
    // per-instance part colours
    const setCol = (mesh, i, color) => mesh.setColorAt(i, color);
    this.npcs.forEach((npc, i) => {
      setCol(this.torsoMesh, i, npc.colors.torso); setCol(this.armLMesh, i, npc.colors.torso); setCol(this.armRMesh, i, npc.colors.torso);
      setCol(this.legLMesh, i, npc.colors.legs); setCol(this.legRMesh, i, npc.colors.legs);
      setCol(this.headMesh, i, npc.colors.skin); setCol(this.handMesh, i, npc.colors.skin);
      setCol(this.hairMesh, i, npc.colors.hair); setCol(this.shadowMesh, i, _c.set(0xffffff));
      setCol(this.silBodyMesh, i, npc.colors.torso); setCol(this.silHeadMesh, i, npc.colors.skin);
      setCol(this.toolMesh, i, _c.set(npc.workStyle.color));
      setCol(this.toolHeadMesh, i, _c.set(npc.workStyle.headColor));
    });
    for (const m of this.partMeshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  // Five pooled point clouds (one per emotion) draw every visible mood cue in
  // at most five draw calls.
  _initMoodCues() {
    this.moodCues = {};
    const n = this.npcs.length;
    for (const key of MOOD_KEYS) {
      const def = MOOD_STATES[key];
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[i * 3 + 1] = -999; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 1; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.PointsMaterial({
        size: def.size, map: makeMoodTexture(key), transparent: true, alphaTest: 0.08,
        depthWrite: false, sizeAttenuation: true, vertexColors: true, toneMapped: false,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = 5;
      this.scene.add(points);
      this.moodCues[key] = { points, geo, pos, col, active: false };
    }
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

  setHazards(list) {
    this.hazards = list || [];
  }

  // ------------------------------------------------------------- mood API
  getMoodInfo(npc) {
    if (!npc) return null;
    const state = npc.moodState || moodStateOf(npc);
    const def = MOOD_STATES[state] || MOOD_STATES.calm;
    return {
      value: Math.round(npc.mood),
      state, label: def.label, icon: def.icon, color: def.color,
      tag: npc.moodTag,
      reasons: (npc.moodReasons && npc.moodReasons.length) ? npc.moodReasons.slice(0, 3) : [{ label: 'Rotina tranquila', delta: 0 }],
    };
  }

  _syncMoodState(npc) {
    const s = moodStateOf(npc);
    if (npc.moodState !== s) {
      npc.moodState = s;
      npc.moodDirty = true;
    }
  }

  addMoodEvent(npc, delta, reason, tag = null, tagDur = 12) {
    if (!npc || npc.controlled) return;
    npc.mood = clamp(npc.mood + delta, 0, 100);
    if (tag) {
      npc.moodTag = tag;
      npc.moodTagT = Math.max(npc.moodTagT || 0, tagDur);
    }
    let ev = npc.moodEvents.find(e => e.label === reason);
    if (ev) { ev.t = 16; ev.delta = delta; }
    else {
      npc.moodEvents.push({ label: reason, delta, t: 16 });
      if (npc.moodEvents.length > 4) npc.moodEvents.shift();
    }
    // Show the event right away in the card/list.
    const prev = npc.moodReasons || [];
    const merged = [{ label: reason, delta }];
    for (const r of prev) { if (r.label !== reason && merged.length < 3) merged.push(r); }
    npc.moodReasons = merged;
    this._syncMoodState(npc);
    npc.moodDirty = true;
  }

  areaMoodEvent(cx, cz, radius, opts = {}) {
    const delta = opts.delta ?? -8;
    const reason = opts.reason ?? 'Susto recente';
    const tag = opts.tag ?? 'fear';
    const tagDur = opts.tagDur ?? 14;
    const r2 = radius * radius;
    let count = 0;
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'home') continue;
      const dx = npc.pos.x - cx, dz = npc.pos.z - cz;
      if (dx * dx + dz * dz > r2) continue;
      this.addMoodEvent(npc, delta, reason, tag, tagDur);
      count++;
    }
    return count;
  }

  // City-wide mood beat (sirens, tremors, giant disasters): applies to every
  // resident who is not currently under direct player control.
  cityMoodEvent(opts = {}) {
    const delta = opts.delta ?? -5;
    const reason = opts.reason ?? 'Acontecimento na cidade';
    const tag = opts.tag ?? 'fear';
    const tagDur = opts.tagDur ?? 14;
    let count = 0;
    for (const npc of this.npcs) {
      if (npc.controlled) continue;
      this.addMoodEvent(npc, delta, reason, tag, tagDur);
      count++;
    }
    return count;
  }

  // Main mood update every 2 seconds: ongoing causes, gradual recovery, tag
  // decay and state/cue changes.
  processMoodTick() {
    for (const npc of this.npcs) {
      if (npc.controlled) continue;
      const causes = [];
      let delta = 0;
      const homeLost = !npc._home.active || npc._home.underConstruction;
      const workLost = !npc._work.active || npc._work.underConstruction;

      if (homeLost) {
        delta -= 4.2;
        causes.push({ label: 'Desabrigado(a) — casa em reconstrução', delta: -4.2 });
        if (!npc.moodTag) npc.moodTag = 'grief';
        npc.moodTagT = Math.max(npc.moodTagT || 0, MOOD_TICK + 1);
      } else if (workLost) {
        delta -= 1.2;
        causes.push({ label: 'Local de trabalho destruído', delta: -1.2 });
      }

      if (npc.mode === 'home') {
        delta += 2.2; causes.push({ label: 'Descansando em casa', delta: 2.2 });
      } else if (npc.mode === 'leisure_idle') {
        delta += 1.5; causes.push({ label: 'Tempo livre na cidade', delta: 1.5 });
      } else if (npc.mode === 'work') {
        delta -= 0.6; causes.push({ label: 'Expediente de trabalho', delta: -0.6 });
      } else if (npc.mode === 'construction') {
        delta -= 0.8; causes.push({ label: 'Trabalhando na obra', delta: -0.8 });
      } else if (npc.mode === 'ragdoll') {
        delta -= 2.6; causes.push({ label: 'Atordoado(a) no chão', delta: -2.6 });
        if (!npc.moodTag) npc.moodTag = 'fear';
        npc.moodTagT = Math.max(npc.moodTagT || 0, MOOD_TICK + 1);
      } else if (npc.mode === 'walk') {
        delta += 0.35;
      }

      // Gradual recovery towards the routine baseline.
      const baseline = npc.mode === 'home' ? 82 : npc.mode === 'leisure_idle' ? 77 : npc.mode === 'work' ? 68 : 70;
      delta += (baseline - npc.mood) * 0.07;
      if (delta > 0.2 && npc.mood < baseline) {
        causes.push({ label: 'Recuperando o ânimo', delta: Math.round(delta * 10) / 10 });
      } else if (!causes.length) {
        causes.push({ label: 'Rotina tranquila', delta: Math.round(delta * 10) / 10 });
      }

      // Active event reasons decay over ~16 s.
      const activeEvents = [];
      for (const e of npc.moodEvents) {
        e.t -= MOOD_TICK;
        if (e.t > 0) activeEvents.push(e);
      }
      npc.moodEvents = npc.moodEvents.filter(e => e.t > 0);

      npc.moodTagT = Math.max(0, (npc.moodTagT || 0) - MOOD_TICK);
      if (npc.moodTagT <= 0) npc.moodTag = null;

      npc.mood = clamp(npc.mood + delta, 0, 100);
      const reasons = [];
      for (const e of activeEvents) reasons.push({ label: e.label, delta: e.delta });
      for (const c of causes) { if (reasons.length < 3) reasons.push(c); }
      npc.moodReasons = reasons.length ? reasons : [{ label: 'Rotina tranquila', delta: 0 }];
      this._syncMoodState(npc);
      npc.moodDirty = true;
    }
  }

  _updateMoods(dt) {
    this.moodAccum += dt;
    if (this.moodAccum >= MOOD_TICK) {
      this.moodAccum -= MOOD_TICK;
      if (this.moodAccum > MOOD_TICK) this.moodAccum = 0;
      this.processMoodTick();
    }
  }

  // ------------------------------------------------------------- routines
  initAtTime(hour) {
    for (const npc of this.npcs) {
      if (npc.constructionSite) continue;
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
    if (intent === 'work' && (!npc._work.active || npc._work.underConstruction)) return 'leisure';
    if (intent === 'home' && (!npc._home.active || npc._home.underConstruction)) return 'leisure';
    if (intent === 'leisure' && (!npc._home.active || npc._home.underConstruction) && npc.mode === 'home') return 'leisure';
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
    if (npc.moodState === 'afraid' || npc.moodState === 'angry') pool = nav.plazaPoi;
    if (npc.moodState === 'sad') pool = Math.random() < 0.5 ? nav.plazaPoi : nav.streetPoi;
    if (Math.random() < 0.14 && !lunch) pool = nav.plazaPoi;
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
      npc.waitTimer = (3 + Math.random() * 10) * moodWait(npc); npc.yaw = Math.random() * TAU; npc.leisurePoi = target; npc.moving = false;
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
    if (npc.mode === 'ragdoll' || npc.controlled || npc.mode === 'construction') return;
    if (want === 'home') {
      if (npc.mode === 'home') return;
      const b = npc._home;
      if (!b.active || b.underConstruction) { this.forceLeisure(npc, this.nearestNodeId(npc)); return; }
      const start = npc.mode === 'work' ? npc._work.doorNodeId : this.nearestNodeId(npc);
      this.startTravel(npc, start, b.doorNodeId, 'home');
    } else if (want === 'work') {
      if (npc.mode === 'work') return;
      if (npc.mode === 'walk' && npc.walk.dest === 'work' && npc.walk.targetId === npc._work.doorNodeId) return;
      const b = npc._work;
      if (!b.active || b.underConstruction) { this.forceLeisure(npc, this.nearestNodeId(npc)); return; }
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
      if (b.active && !b.underConstruction) this.placeInsideWork(npc, b); else npc.mode = '';
    } else if (dest === 'home') {
      npc.mode = 'home'; npc.hiddenDrawn = false;
    } else {
      npc.mode = 'leisure_idle';
      npc.waitTimer = (2.5 + Math.random() * 9) * moodWait(npc);
      npc.leisurePoi = w ? w.targetId : -1;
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
    const isStation = npc.mode === 'work' || npc.mode === 'construction';
    const y = (isStation ? npc.baseY : ground + 0.05) + 0.95;
    const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const startQ = new THREE.Quaternion().setFromAxisAngle(axis, (Math.random() - 0.5) * 0.7);
    npc.rag = {
      vx, vy: Math.max(vy, 2.2) + 1.8 + Math.random() * 1.4, vz,
      quat: startQ, ang: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 10),
      timer: 0, rest: 0, seed: Math.random() * 12, recover: opts.recover ?? (4.0 + Math.random() * 1.6),
    };
    npc.mode = 'ragdoll'; npc.walk = null; npc.moving = false; npc.pos.y = y; npc.hiddenDrawn = false;
    this.addMoodEvent(npc, -9, 'Foi arremessado(a)', 'anger', 12);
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
    if (npc.constructionSite) {
      // Construction crew members rejoin their post instead of wandering off.
      npc.mode = 'construction'; npc.want = null; npc.hiddenDrawn = false;
      this.placeConstruction(npc, npc.constructionSite, npc.constructionSlot);
      return;
    }
    const nid = this.city.nav.nearest(clamp(npc.pos.x, -68.5, 68.5), clamp(npc.pos.z, -68.5, 68.5));
    const n = this.city.nav.nodes[nid];
    npc.pos.x = n.x; npc.pos.z = n.z; npc.mode = ''; npc.want = null; npc.moving = false;
  }

  // ------------------------------------------------------------- construction crew
  _placeConstruction(npc, site, slot) {
    const b = site.building;
    const spot = npc.jobRole === 'architect'
      ? site.spots.architect
      : site.spots.builders[Math.max(0, (slot - 1) % site.spots.builders.length)];
    const wx = b.x + spot.lx * b.cos + spot.lz * b.sin;
    const wz = b.z - spot.lx * b.sin + spot.lz * b.cos;
    npc.pos.x = wx; npc.pos.z = wz;
    npc.baseY = this.city.heightAt(wx, wz) + 0.02;
    npc.yaw = Math.atan2(b.x - wx, b.z - wz);
    npc.animPhase = Math.random() * TAU;
    npc.moving = false; npc.moveAmt = 0;
  }

  placeConstruction(npc, site, slot = 0) {
    this._placeConstruction(npc, site, slot);
  }

  _assignConstruction(npc, site, slot) {
    npc.constructionSite = site;
    npc.constructionSlot = slot;
    npc.mode = 'construction'; npc.want = null; npc.walk = null; npc.rag = null;
    npc.hiddenDrawn = false; npc.controlled = false; npc.moving = false; npc.moveAmt = 0; npc.fxT = 0;
    this._placeConstruction(npc, site, slot);
  }

  reserveWorkers(site) {
    if (site.workers && site.workers.length) return { workers: site.workers, architect: site.architect, builders: site.builders };
    const free = npc => npc && !npc.controlled && npc.mode !== 'ragdoll' && !npc.constructionSite;
    const architect = this.npcs.find(n => n.jobRole === 'architect' && free(n));
    if (!architect) return null;
    const builders = [];
    for (const n of this.npcs) {
      if (builders.length >= 2) break;
      if (n !== architect && n.jobRole === 'builder' && free(n)) builders.push(n);
    }
    if (!builders.length) return null;
    this._assignConstruction(architect, site, 0);
    builders.forEach((b, i) => this._assignConstruction(b, site, i + 1));
    return { workers: [architect, ...builders], architect, builders };
  }

  workersLive(site) {
    if (!site.workers || !site.workers.length) return false;
    for (const npc of site.workers) {
      if (!npc) return false;
      if (npc.controlled || npc.mode === 'ragdoll' || npc.mode !== 'construction') return false;
    }
    return true;
  }

  reattachWorkers(site) {
    if (!site.workers) return;
    for (const npc of site.workers) {
      if (!npc || npc.controlled || npc.constructionSite !== site) continue;
      if (npc.mode === 'ragdoll') continue;
      if (npc.mode !== 'construction') {
        npc.mode = 'construction'; npc.want = null; npc.walk = null; npc.hiddenDrawn = false;
        this._placeConstruction(npc, site, npc.constructionSlot || 0);
      }
    }
  }

  releaseWorkers(site) {
    if (!site || !site.workers) return;
    for (const npc of site.workers) {
      if (!npc || npc.constructionSite !== site) continue;
      npc.constructionSite = null;
      npc.constructionSlot = -1;
      if (npc.mode === 'construction') {
        npc.mode = ''; npc.want = null; npc.walk = null; npc.moving = false; npc.hiddenDrawn = false;
        const nid = this.city.nav.nearest(clamp(npc.pos.x, -68.5, 68.5), clamp(npc.pos.z, -68.5, 68.5));
        const n = this.city.nav.nodes[nid];
        npc.pos.x = n.x; npc.pos.z = n.z;
      }
    }
    site.workers = [];
    site.architect = null;
    site.builders = [];
  }

  releaseAllWorkers() {
    for (const npc of this.npcs) {
      if (!npc.constructionSite) continue;
      const site = npc.constructionSite;
      const list = site.workers || [];
      this.releaseWorkers({ ...site, workers: list.filter(w => w.constructionSite === site) });
    }
  }

  onBuildingRestored(b) {
    for (const npc of this.npcs) {
      if (npc.controlled) continue;
      if (npc.homeId === b.index) {
        npc.moodTag = null; npc.moodTagT = 0;
        this.addMoodEvent(npc, 26, 'Casa reconstruída', null, 0);
      } else if (npc.workId === b.index) {
        npc.moodTag = null; npc.moodTagT = 0;
        this.addMoodEvent(npc, 12, 'Local de trabalho reaberto', null, 0);
      }
    }
  }

  // ------------------------------------------------------------- possession
  possess(npcId) {
    const npc = this.npcs[npcId];
    if (!npc) return null;
    if (npc.mode === 'ragdoll') this.recoverRagdoll(npc);
    if (npc.mode === 'construction') {
      // Temporarily step away from the construction site; the site waits.
      npc.constructionSite = npc.constructionSite;
      npc.mode = 'leisure_idle'; npc.want = null;
    }
    if (npc.mode === 'home' || npc.mode === 'work') {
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
    const far = Math.hypot(x - n.x, z - n.z) > 1.6;
    npc.pos.x = far ? n.x : x; npc.pos.z = far ? n.z : z; npc.yaw = yaw;
    npc.waitTimer = 1.5 + Math.random() * 3;
  }

  onBuildingCollapse(b, opts = {}) {
    for (const npc of this.npcs) {
      if (npc.controlled || npc.mode === 'ragdoll') continue;
      if (npc.mode === 'work' && npc.workId === b.index) {
        const out = b.doorOut;
        const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
        npc.pos.x = out.x; npc.pos.z = out.z;
        this.ragdollize(npc, fx * 7 + (Math.random() - 0.5) * 5, 4 + Math.random() * 3, fz * 7 + (Math.random() - 0.5) * 5, { recover: 4.5 });
      }
    }
    this.areaMoodEvent(b.x, b.z, Math.max(24, b.size * 2.4), {
      delta: -8, reason: 'Viu um prédio desabar', tag: 'fear', tagDur: 16,
    });
  }

  onRebuild() {
    this.releaseAllWorkers();
    for (const npc of this.npcs) {
      if (npc.mode === 'ragdoll') this.recoverRagdoll(npc);
      if (npc.mode === 'construction') npc.mode = '';
      npc.constructionSite = null; npc.constructionSlot = -1;
      npc.want = null;
      if (!npc.controlled) {
        npc.mood = clamp(npc.mood + 10, 0, 100);
        npc.moodTag = null; npc.moodTagT = 0; npc.moodEvents = [];
        npc.moodReasons = [{ label: 'Cidade reconstruída', delta: 10 }];
        this._syncMoodState(npc);
        npc.moodDirty = true;
      }
    }
  }

  // ------------------------------------------------------------- update
  update(dt, hour, time) {
    this.hour = hour; this.time = time;
    this._updateMoods(dt);
    for (const npc of this.npcs) this.updateNpc(npc, dt, hour, time);
    this.renderCrowd(dt, time);
    this.renderMoodCues(time);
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

  _nearestThreat(npc) {
    if (!this.hazards.length || npc.mode === 'home') return null;
    let best = null, bestScore = Infinity;
    const afraid = npc.moodState === 'afraid';
    for (const h of this.hazards) {
      const dx = npc.pos.x - h.x, dz = npc.pos.z - h.z;
      const d = Math.hypot(dx, dz);
      const reach = h.r * (afraid ? 2.0 : 1.4);
      if (d > reach) continue;
      const score = d / Math.max(0.1, h.r);
      if (score < bestScore) { bestScore = score; best = h; }
    }
    return best;
  }

  _fleeStep(npc, h, dt) {
    let dx = npc.pos.x - h.x, dz = npc.pos.z - h.z;
    let d = Math.hypot(dx, dz);
    if (d < 0.05) {
      const a = npc.seed * TAU + (npc.index || 0) * 1.7;
      dx = Math.cos(a); dz = Math.sin(a); d = 1;
    }
    // A worker caught inside a shop leaves the work station to flee outside.
    if (npc.mode === 'work') { npc.mode = ''; npc.want = null; npc.leisurePoi = -1; }
    const nx = dx / d, nz = dz / d;
    const speed = npc.speed * (npc.moodState === 'afraid' ? 1.95 : 1.5);
    npc.pos.x = clamp(npc.pos.x + nx * speed * dt, -67.2, 67.2);
    npc.pos.z = clamp(npc.pos.z + nz * speed * dt, -67.2, 67.2);
    npc.yaw = Math.atan2(nx, nz);
    npc.animPhase += dt * 10;
    npc.moving = true;
  }

  _activeWorkStyle(npc) {
    if (npc.mode === 'construction') {
      const stage = npc.constructionSite?.stage?.id || 'analysis';
      if (npc.jobRole === 'architect') return TOOL_STYLES.blueprint;
      if (stage === 'prep' || stage === 'cleanup') return TOOL_STYLES.box;
      return TOOL_STYLES.hammer;
    }
    return npc.workStyle || TOOL_STYLES.tablet;
  }

  _updateConstructionNpc(npc, dt, time) {
    npc.moving = false;
    const site = npc.constructionSite;
    if (site && site.building) {
      const b = site.building;
      npc.yaw = Math.atan2(b.x - npc.pos.x, b.z - npc.pos.z);
    }
    const style = this._activeWorkStyle(npc);
    npc.animPhase += dt * animSpeed(style.anim, true);
    this._updateWorkFx(npc, dt, style);
  }

  _updateWorkFx(npc, dt, style) {
    npc.fxT = (npc.fxT || 0) - dt;
    if (npc.fxT > 0) return;
    const cam = this.city.camera ? this.city.camera.position : null;
    if (cam) {
      const dcx = npc.pos.x - cam.x, dcz = npc.pos.z - cam.z;
      if (dcx * dcx + dcz * dcz > 62 * 62) { npc.fxT = 0.6; return; }
    }
    const fx = Math.sin(npc.yaw), fz = Math.cos(npc.yaw);
    const y = (npc.mode === 'work' || npc.mode === 'construction') ? npc.baseY : this.city.heightAt(npc.pos.x, npc.pos.z) + 0.02;
    const effect = style.effect;
    if (effect === 'steam') {
      npc.fxT = 1.15 + Math.random() * 0.7;
      this.fx.steam(npc.pos.x + fx * 0.28, y + 0.98, npc.pos.z + fz * 0.28, 1);
    } else if (effect === 'spark') {
      npc.fxT = 1.35 + Math.random() * 0.8;
      this.fx.sparkPuff(npc.pos.x + fx * 0.45, y + 0.95, npc.pos.z + fz * 0.45, 2, 0xffd166);
    } else if (effect === 'water') {
      npc.fxT = 0.42;
      this.fx.waterJet(npc.pos.x + fx * 0.5, y + 1.05, npc.pos.z + fz * 0.5, fx, 0.12, fz, 1, 0.45);
    } else if (effect === 'dust') {
      npc.fxT = 0.85 + Math.random() * 0.55;
      this.fx.dustPuff(npc.pos.x + fx * 0.4, y + 0.12, npc.pos.z + fz * 0.4, 1, { radius: 0.5, life: 0.85, speed: 1.5, up: 0.8, color: 0xd8ccba });
      if (Math.random() < 0.4) this.fx.sparkPuff(npc.pos.x + fx * 0.45, y + 0.7, npc.pos.z + fz * 0.45, 1, 0xffd166);
    } else {
      npc.fxT = 2.0;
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
      if (Math.abs(npc.pos.x) > 69) { npc.pos.x = Math.sign(npc.pos.x) * 69; r.vx *= -0.45; }
      if (Math.abs(npc.pos.z) > 69) { npc.pos.z = Math.sign(npc.pos.z) * 69; r.vz *= -0.45; }
      const ang = r.ang.length();
      if (ang > 0.01) {
        _q.setFromAxisAngle(_p.copy(r.ang).multiplyScalar(1 / ang), ang * dt);
        r.quat.premultiply(_q).normalize();
      }
      if (r.timer > r.recover || (r.rest > 1.0 && r.timer > 1.4)) this.recoverRagdoll(npc);
      return;
    }

    if (npc.mode === 'construction') {
      this._updateConstructionNpc(npc, dt, time);
      npc.moveAmt = damp(npc.moveAmt, 0, 8, dt);
      return;
    }

    // Afraid citizens (and anyone close to a hazard) run away from danger.
    if (this.hazards.length) {
      const threat = this._nearestThreat(npc);
      if (threat) {
        this._fleeStep(npc, threat, dt);
        npc.moveAmt = damp(npc.moveAmt, 1, 8, dt);
        return;
      }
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
      let step = npc.speed * moodSpeed(npc) * dt;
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
      npc.animPhase += dt * 5.2 * (npc.moodState === 'angry' ? 1.15 : npc.moodState === 'sad' ? 0.85 : 1);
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
      const style = this._activeWorkStyle(npc);
      npc.animPhase += dt * animSpeed(style.anim);
      this._updateWorkFx(npc, dt, style);
    } else {
      npc.moving = false;
    }
    npc.moveAmt = damp(npc.moveAmt, npc.moving ? 1 : 0, 8, dt);
  }

  _handAt(outPos, outQuat, sx, armX, armZ) {
    _e.set(armX, 0, armZ);
    outQuat.setFromEuler(_e);
    _tv.set(0, -0.65, 0).applyQuaternion(outQuat);
    outPos.set(sx * 0.315 + _tv.x, 1.435 + _tv.y, _tv.z);
  }

  // Shared pose helper for hands and shoes so limbs, held tools and ragdoll
  // poses all use the exact same joint anchors.
  _placeHandShoe(i, root, legLx, legRx, armLx, armLz, armRx, armRz) {
    this._handAt(_handL, _handQL, -1, armLx, armLz);
    this._handAt(_handR, _handQR, 1, armRx, armRz);
    _loc.compose(_p.copy(_handL), _handQL, _s.set(1, 1, 1));
    _out.multiplyMatrices(root, _loc); this.handMesh.setMatrixAt(i, _out);
    _loc.compose(_p.copy(_handR), _handQR, _s.set(1, 1, 1));
    _out.multiplyMatrices(root, _loc); this.handMesh.setMatrixAt(i, _out);
    for (const side of [-1, 1]) {
      const ang = side < 0 ? legLx : legRx;
      _e.set(ang, 0, 0); _tq.setFromEuler(_e);
      _tv.set(0, -0.81, 0.055).applyQuaternion(_tq);
      _loc.compose(_p.set(side * 0.125 + _tv.x, 0.86 + _tv.y, _tv.z), _tq, _s.set(1, 1, 1));
      _out.multiplyMatrices(root, _loc); this.shoeMesh.setMatrixAt(i, _out);
    }
  }

  // Place a tool part either in the current hand frame (inHand=true) or at a
  // root-local offset anchored to the given hand position.
  _toolMatrix(mesh, i, root, ax, ay, az, aq, ox, oy, oz, part, rx, ry, rz, inHand) {
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    if (inHand) {
      _hq.copy(aq).multiply(_q);
      _tv.set(ox, oy, oz).applyQuaternion(aq);
      _tv.x += ax; _tv.y += ay; _tv.z += az;
    } else {
      _hq.copy(_q);
      _tv.set(ax + ox, ay + oy, az + oz);
    }
    _loc.compose(_tv, _hq, _s.set(part[0], part[1], part[2]));
    _out.multiplyMatrices(root, _loc);
    mesh.setMatrixAt(i, _out);
  }

  _poseTool(npc, i, root, style, time) {
    const ph = npc.animPhase;
    const b = style.body, h = style.head;
    const lx = _handL.x, ly = _handL.y, lz = _handL.z;
    const rx = _handR.x, ry = _handR.y, rz = _handR.z;
    const mx = (lx + rx) * 0.5, my = (ly + ry) * 0.5, mz = (lz + rz) * 0.5;
    const aqL = _handQL, aqR = _handQR;
    switch (style.anim) {
      case 'plan': {
        const tx = -0.16 + Math.sin(ph) * 0.04;
        this._toolMatrix(this.toolMesh, i, root, mx, my - 0.03, mz + 0.04, null, 0, 0, 0, b, tx, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, mx, my - 0.03, mz + 0.04, null, 0, 0.02, 0, h, tx, 0, 0, false);
        return;
      }
      case 'type': {
        const tx = -0.78;
        this._toolMatrix(this.toolMesh, i, root, mx, my - 0.01, mz + 0.02, null, 0, 0, 0, b, tx, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, mx, my - 0.01, mz + 0.02, null, 0, 0.02, -0.014, h, tx, 0, 0, false);
        return;
      }
      case 'write': {
        const tx = -0.92;
        this._toolMatrix(this.toolMesh, i, root, lx, ly + 0.02, lz + 0.04, null, 0.09, 0.02, 0.11, b, tx, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, lx, ly + 0.02, lz + 0.04, null, 0.09, 0.035, 0.07, h, tx, 0, 0, false);
        return;
      }
      case 'exam': {
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, aqR, 0.04, -0.08, 0.02, b, 0, 0, 0, true);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, aqR, 0.04, -0.25, 0.02, h, 0, 0, 0, true);
        return;
      }
      case 'patrol': {
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, null, 0.01, 0.04, 0.05, b, -0.15, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, null, 0.01, 0.18, 0.05, h, -0.15, 0, 0, false);
        return;
      }
      case 'spray': {
        const tx = -0.06 + Math.sin(ph) * 0.03;
        this._toolMatrix(this.toolMesh, i, root, mx, my, mz, null, 0, 0.01, 0.12, b, tx, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, mx, my, mz, null, 0, 0.02, 0.35, h, tx, 0, 0, false);
        return;
      }
      case 'stir': {
        if (style.key === 'pan') {
          this._toolMatrix(this.toolMesh, i, root, lx, ly, lz, null, 0.16, 0.07, 0.15, b, 0, 0, 0, false);
          this._toolMatrix(this.toolHeadMesh, i, root, lx, ly, lz, null, 0.06, 0.035, 0.06, h, 0, 0, Math.PI / 2, false);
        } else {
          this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, null, 0.01, 0.03, 0.03, b, -0.12, 0, 0, false);
          this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, null, 0.01, 0.10, 0.03, h, -0.12, 0, 0, false);
        }
        return;
      }
      case 'serve': {
        const tx = -0.05 + Math.sin(ph) * 0.04;
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, null, 0, 0.06, -0.02, b, tx, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, null, -0.02, 0.135, -0.02, h, tx, 0, 0, false);
        return;
      }
      case 'stock': {
        const a = Math.sin(ph) * 0.12;
        this._toolMatrix(this.toolMesh, i, root, mx, my, mz, null, 0, 0.03, 0.02, b, a, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, mx, my, mz, null, 0, 0.16, 0.02, h, a, 0, 0, false);
        return;
      }
      case 'sort': {
        const tx = -0.35 + Math.sin(ph * 1.5) * 0.14;
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, null, 0, 0.03, 0.06, b, tx, 0, 0, false);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, null, 0, 0.03, 0.095, h, tx, 0, 0, false);
        return;
      }
      case 'repair': {
        const base = style.key === 'screwdriver' ? 0.10 : 0.12;
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, aqR, 0.02, -base, 0.02, b, 0, 0, 0, true);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, aqR, 0.02, -base - 0.16, 0.02, h, 0, 0, 0, true);
        return;
      }
      case 'hammer': {
        const sw = Math.sin(ph);
        const reach = 0.9 + sw * 0.1;
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, aqR, 0.02, -0.12 * reach, 0.02, b, 0, 0, 0, true);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, aqR, 0.02, -0.31 * reach, 0.02, h, 0, 0, 0, true);
        return;
      }
      default: {
        this._toolMatrix(this.toolMesh, i, root, rx, ry, rz, aqR, 0.02, -0.10, 0.02, b, 0, 0, 0, true);
        this._toolMatrix(this.toolHeadMesh, i, root, rx, ry, rz, aqR, 0.02, -0.24, 0.02, h, 0, 0, 0, true);
      }
    }
  }

  _hideDetailed(i, npc) {
    for (const mesh of [
      this.torsoMesh, this.headMesh, this.hairMesh, this.legLMesh, this.legRMesh,
      this.armLMesh, this.armRMesh, this.handMesh, this.shoeMesh, this.shadowMesh,
      this.toolMesh, this.toolHeadMesh,
    ]) mesh.setMatrixAt(i, ZERO);
    npc._toolOn = false;
  }

  renderCrowd(dt, time) {
    let toolColorDirty = false;
    const cam = this.city.camera ? this.city.camera.position : null;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.mode === 'home' || npc.controlled) { this.hideAt(i, npc); npc._lod = -1; npc._lodPrev = -1; continue; }
      npc.hiddenDrawn = false;
      const working = npc.mode === 'work' || npc.mode === 'construction';
      const ground = working ? npc.baseY : this.city.heightAt(npc.pos.x, npc.pos.z);

      // Distance LOD: 0 detailed (<=12u), 1 simplified (12-35u), 2 silhouette (>35u).
      let lod = 0;
      if (cam) {
        const dx = npc.pos.x - cam.x, dy = (ground + 1.0) - cam.y, dz = npc.pos.z - cam.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        lod = d2 <= 144 ? 0 : d2 <= 1225 ? 1 : 2;
      }
      npc._lod = lod;

      if (lod === 2) {
        if (npc._lodPrev !== 2) this._hideDetailed(i, npc);
        npc._toolOn = false;
        if (npc.mode === 'ragdoll') {
          _root.compose(npc.pos, npc.rag.quat, _s.set(1, 1, 1));
          _loc2.makeTranslation(0, -0.9, 0);
          _root.multiply(_loc2);
        } else {
          _e.set(0, npc.yaw, 0);
          _q.setFromEuler(_e);
          _p.set(npc.pos.x, ground, npc.pos.z);
          _root.compose(_p, _q, _s.set(1, 1, 1));
        }
        _loc.compose(_p.set(0, 0.72, 0), _q.identity(), _s.set(1, 1, 0.92));
        _out.multiplyMatrices(_root, _loc); this.silBodyMesh.setMatrixAt(i, _out);
        _loc.compose(_p.set(0, 1.68, 0), _q.identity(), _s.set(1, 1, 1));
        _out.multiplyMatrices(_root, _loc); this.silHeadMesh.setMatrixAt(i, _out);
        npc._lodPrev = 2;
        continue;
      }
      this.silBodyMesh.setMatrixAt(i, ZERO);
      this.silHeadMesh.setMatrixAt(i, ZERO);

      if (npc.mode === 'ragdoll') {
        this.poseRagdoll(i, npc, time);
        this.toolMesh.setMatrixAt(i, ZERO);
        this.toolHeadMesh.setMatrixAt(i, ZERO);
        if (lod === 1) {
          this.hairMesh.setMatrixAt(i, ZERO);
          this.shadowMesh.setMatrixAt(i, ZERO);
          this.handMesh.setMatrixAt(i, ZERO);
          this.shoeMesh.setMatrixAt(i, ZERO);
        }
        npc._toolOn = false;
        npc._lodPrev = lod;
        continue;
      }

      const m = npc.moving ? npc.moveAmt : 0;
      let bob = Math.abs(Math.sin(npc.animPhase)) * 0.028 * m + Math.sin(time * 1.8 + npc.seed * 12) * 0.008 * (1 - m);
      _e.set(0, npc.yaw, 0);
      _q.setFromEuler(_e);
      _p.set(npc.pos.x, ground + bob, npc.pos.z);
      _root.compose(_p, _q, _s.set(1, 1, 1));

      const swing = Math.sin(npc.animPhase) * 0.62 * m;
      let armSw = Math.sin(npc.animPhase) * 0.5 * m;
      const idleArm = Math.sin(time * 1.6 + npc.seed * 9) * 0.05 * (1 - m);
      let armLx = -armSw + idleArm, armRx = armSw - idleArm, armLz = -0.09, armRz = 0.09;
      let headY = 1.605, headX = 0;
      // Mood posture cues.
      if (!working) {
        if (npc.moodState === 'sad') {
          headY -= 0.035; headX = 0.08;
          armLx += 0.18; armRx += 0.18;
        } else if (npc.moodState === 'angry') {
          armSw *= 1.35; armLx = -armSw + idleArm; armRx = armSw - idleArm;
          headY -= 0.01;
        } else if (npc.moodState === 'afraid') {
          headY += Math.sin(time * 22 + npc.seed * 20) * 0.012;
          armLx = -0.75 + Math.sin(time * 19) * 0.05; armRx = -0.75 - Math.sin(time * 19) * 0.05;
          armLz = -0.22; armRz = 0.22;
        } else if (npc.moodState === 'happy') {
          bob += Math.abs(Math.sin(time * 3 + npc.seed * 12)) * 0.02;
        }
      }

      let style = null;
      let ph = npc.animPhase;
      if (working) {
        style = this._activeWorkStyle(npc);
        ph = npc.animPhase;
        headY -= style.anim === 'plan' || style.anim === 'type' || style.anim === 'write' || style.anim === 'stir' || style.anim === 'repair' || style.anim === 'hammer' ? 0.03 : 0.015;
        const s = Math.sin(ph);
        switch (style.anim) {
          case 'type':
            armLx = -0.95 + Math.sin(ph * 2) * 0.14; armRx = -0.95 + Math.sin(ph * 2 + Math.PI) * 0.14;
            armLz = -0.16; armRz = 0.16; break;
          case 'exam':
            armRx = -1.05 + Math.sin(ph) * 0.2; armLx = -0.45; armRz = 0.2; break;
          case 'plan':
            armLx = armRx = -0.9 + Math.sin(ph) * 0.04; armLz = -0.2; armRz = 0.2; break;
          case 'write':
            armRx = -1.02 + Math.sin(ph * 3) * 0.12; armLx = -0.7; armRz = 0.2; break;
          case 'patrol':
            armRx = -1.3 + Math.sin(ph * 0.7) * 0.22; armLx = 0.12 + Math.sin(ph * 0.7) * 0.16; armRz = 0.28; break;
          case 'spray':
            armLx = armRx = -1.08 + Math.sin(ph * 1.3) * 0.05; armLz = -0.2; armRz = 0.2; break;
          case 'stir':
            armRx = -1.02 + Math.sin(ph) * 0.1; armRz = 0.22 + Math.cos(ph) * 0.14; armLx = -0.5; break;
          case 'serve':
            armRx = -1.35 + Math.sin(ph) * 0.05; armRz = 0.26; armLx = -0.2 + Math.sin(ph * 0.6) * 0.1; break;
          case 'stock':
            armLx = -1.05 + Math.sin(ph) * 0.45; armRx = -0.78; armLz = -0.16; break;
          case 'sort':
            armRx = -1.0 + Math.sin(ph * 1.5) * 0.22; armLx = -0.8 + Math.sin(ph * 1.5 + 3) * 0.12; break;
          case 'repair':
            armRx = -0.98 + Math.sin(ph * 2.2) * 0.22; armRz = 0.18 + Math.sin(ph * 2.2) * 0.18; armLx = -0.82; break;
          case 'hammer':
            armRx = -1.65 + s * 0.95; armRz = 0.14; armLx = -0.55; break;
          default: break;
        }
        // Keep tool colors in sync with the active style.
        if (npc._toolKey !== style.key) {
          npc._toolKey = style.key;
          this.toolMesh.setColorAt(i, _c.set(style.color));
          this.toolHeadMesh.setColorAt(i, _c.set(style.headColor));
          toolColorDirty = true;
        }
      } else if (npc._toolOn) {
        this.toolMesh.setMatrixAt(i, ZERO);
        this.toolHeadMesh.setMatrixAt(i, ZERO);
        npc._toolOn = false;
      }

      // torso, head, hair
      this.setSimple(this.torsoMesh, i, _root, 0, 1.18, 0);
      this.setSimple(this.headMesh, i, _root, 0, headY, 0.015 + headX);
      if (lod === 0) {
        _loc.compose(_p.set(0, headY + 0.023, -0.022 + headX), _q.identity(), _s.set(1.06, 1.0, 1.08));
        _out.multiplyMatrices(_root, _loc); this.hairMesh.setMatrixAt(i, _out);
      } else {
        this.hairMesh.setMatrixAt(i, ZERO);
      }
      // legs
      this.setLimb(this.legLMesh, i, _root, -0.125, 0.86, 0, swing, 0, 0, 0.43);
      this.setLimb(this.legRMesh, i, _root, 0.125, 0.86, 0, -swing, 0, 0, 0.43);
      // arms
      this.setLimb(this.armLMesh, i, _root, -0.315, 1.435, 0, armLx, 0, armLz, 0.31);
      this.setLimb(this.armRMesh, i, _root, 0.315, 1.435, 0, armRx, 0, armRz, 0.31);
      if (lod === 0) {
        // hands, shoes, contact shadow and hand-anchored tools
        this._placeHandShoe(i, _root, swing, -swing, armLx, armLz, armRx, armRz);
        _loc.compose(_p.set(npc.pos.x, ground + 0.035, npc.pos.z), _q.identity(), _s.set(1.05, 1, 1.05));
        this.shadowMesh.setMatrixAt(i, _loc);
        if (working && style) {
          this._poseTool(npc, i, _root, style, time);
          npc._toolOn = true;
        }
      } else {
        // Simplified LOD: torso/head/arms/legs only, no hair, hands, shoes,
        // shadow or tools.
        this.handMesh.setMatrixAt(i, ZERO);
        this.shoeMesh.setMatrixAt(i, ZERO);
        this.shadowMesh.setMatrixAt(i, ZERO);
        this.toolMesh.setMatrixAt(i, ZERO);
        this.toolHeadMesh.setMatrixAt(i, ZERO);
        npc._toolOn = false;
      }
      npc._lodPrev = lod;
    }
    for (const m of this.partMeshes) m.instanceMatrix.needsUpdate = true;
    if (toolColorDirty) {
      if (this.toolMesh.instanceColor) this.toolMesh.instanceColor.needsUpdate = true;
      if (this.toolHeadMesh.instanceColor) this.toolHeadMesh.instanceColor.needsUpdate = true;
    }
  }

  renderMoodCues(time) {
    if (!this.moodCues) return;
    for (const key of MOOD_KEYS) {
      const cue = this.moodCues[key];
      const pos = cue.pos;
      let any = false;
      for (let i = 0; i < this.npcs.length; i++) {
        const npc = this.npcs[i];
        const show = npc.moodState === key && npc.mode !== 'home' && !npc.controlled && npc.mode !== 'ragdoll';
        if (!show) { pos[i * 3 + 1] = -999; continue; }
        any = true;
        const base = (npc.mode === 'work' || npc.mode === 'construction') ? npc.baseY : this.city.heightAt(npc.pos.x, npc.pos.z) + 0.02;
        pos[i * 3] = npc.pos.x;
        pos[i * 3 + 1] = base + 2.28 + Math.sin(time * 2.4 + npc.seed * 14) * 0.06;
        pos[i * 3 + 2] = npc.pos.z;
      }
      if (any || cue.active) {
        cue.geo.attributes.position.needsUpdate = true;
      }
      cue.active = any;
      cue.points.visible = any;
    }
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
    const legLx = 0.45 + Math.sin(tt * 8.5) * 0.75 * kick + 0.25;
    const legRx = -0.4 + Math.cos(tt * 7.4) * 0.75 * kick - 0.1;
    const armLx = -0.9 + Math.sin(tt * 9.2) * 0.6;
    const armRx = -1.0 + Math.cos(tt * 8.1) * 0.6;
    this.setLimb(this.legLMesh, i, _root, -0.125, 0.86, 0, legLx, 0, -0.28, 0.43);
    this.setLimb(this.legRMesh, i, _root, 0.125, 0.86, 0, legRx, 0, 0.3, 0.43);
    this.setLimb(this.armLMesh, i, _root, -0.315, 1.435, 0, armLx, 0, -1.15, 0.31);
    this.setLimb(this.armRMesh, i, _root, 0.315, 1.435, 0, armRx, 0, 1.15, 0.31);
    this._placeHandShoe(i, _root, legLx, legRx, armLx, -1.15, armRx, 1.15);
    const gy = this.city.heightAt(npc.pos.x, npc.pos.z) + 0.035;
    _loc.compose(_p.set(npc.pos.x, gy, npc.pos.z), _q.identity(), _s.set(1.15, 1, 1.15));
    this.shadowMesh.setMatrixAt(i, _loc);
  }

  hideAt(i, npc) {
    if (npc.hiddenDrawn) return;
    for (const m of this.partMeshes) m.setMatrixAt(i, ZERO);
    npc.hiddenDrawn = true;
    npc._toolOn = false;
    npc._lodPrev = -1;
  }

  // ------------------------------------------------------------- info
  status(npc) {
    if (npc.controlled) return 'Sob seu controle';
    if (npc.mode === 'construction') return `Reconstruindo · ${npc.constructionSite?.building?.name || 'obra'}`;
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
      mood: this.getMoodInfo(npc),
    };
  }

  getVisibleCount() {
    let c = 0;
    for (const n of this.npcs) if (n.mode !== 'home' && !n.controlled) c++;
    return c;
  }

  chestWorld(npc) {
    if (npc.mode === 'ragdoll') return { x: npc.pos.x, y: npc.pos.y, z: npc.pos.z };
    const g = (npc.mode === 'work' || npc.mode === 'construction') ? npc.baseY : this.city.heightAt(npc.pos.x, npc.pos.z) + 0.02;
    return { x: npc.pos.x, y: g + 1.12, z: npc.pos.z };
  }
}
