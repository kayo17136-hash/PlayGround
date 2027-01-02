import * as THREE from '../vendor/three.module.js';
import { WORLD, BUILDINGS, DISTRICTS, HERO_DEFS, TOOL_DEFS, ABILITIES } from './config.js';
import { clamp, damp, dampAngle, formatTime } from './utils.js';
import { SkySystem } from './sky.js';
import { City } from './city.js';
import { FX } from './fx.js';
import { Crowd } from './crowd.js';
import { Gameplay } from './gameplay.js';

const $ = id => document.getElementById(id);

// Free-flight camera constants. Orientation uses Euler order YXZ with zero
// roll; the camera has no target/pivot and passes through walls (except the
// ground). FOV stays fixed at WORLD.fov (65).
const CAMERA = {
  sensitivity: 0.0045,
  maxPitch: 89 * Math.PI / 180,
  speed: 12,
  floorOffset: 0.45,
};

// Joystick and pinch navigation are 30% faster than the original baseline.
const JOYSTICK_BOOST = 1.3;
const PINCH_FACTOR = 0.06 * 1.3;

// Camera poses (position + yaw/pitch) for the quick-view buttons.
const VIEWS = {
  home: { x: 12.79, y: 19.85, z: 41.36, yaw: 0.3, pitch: -0.4 },
  aerial: { x: 29.67, y: 66.16, z: 48.39, yaw: 0.55, pitch: -0.85 },
  street: { x: 1.37, y: 4.3, z: 25.79, yaw: 0.06, pitch: -0.12 },
  top: { x: 0, y: 126.72, z: 26.78, yaw: 0.0, pitch: -1.36 },
};

const DISTRICT_COLORS = ['#6fdcff', '#ff9fc6', '#b79bff', '#ffd166', '#7df0b0'];

const TOOL_KEYS = {
  Digit3: 'bomb',
  Digit4: 'blackhole',
  Digit5: 'meteor',
  Digit6: 'quake',
  Digit7: 'tornado',
  Digit8: 'terrain',
  Digit9: 'rebuild',
};

// ---------------------------------------------------------------------------
// Free-flight camera: no orbit controls, no target, no fixed centre.
// ---------------------------------------------------------------------------
class CameraRig {
  constructor(camera, city) {
    this.camera = camera;
    this.city = city;
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.speed = 1;
    this.sensitivity = CAMERA.sensitivity;
    this.moving = 0;
    this.applyView('home');
  }

  applyView(name) {
    const v = VIEWS[name] || VIEWS.home;
    this.pos.set(v.x, v.y, v.z);
    this.yaw = v.yaw;
    this.pitch = v.pitch;
    this.clampFloor();
    this.applyCamera();
  }

  // Only the ground constrains the camera; walls and map bounds are ignored.
  clampFloor() {
    const gx = clamp(this.pos.x, -69.5, 69.5);
    const gz = clamp(this.pos.z, -69.5, 69.5);
    const floor = this.city.heightAt(gx, gz) + CAMERA.floorOffset;
    if (this.pos.y < floor) this.pos.y = floor;
  }

  applyCamera() {
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  // One finger rotates the camera itself (default radians per pixel = 0.0045,
  // adjustable from the camera panel).
  rotateBy(dxPx, dyPx) {
    const s = this.sensitivity ?? CAMERA.sensitivity;
    this.yaw -= dxPx * s;
    this.pitch = clamp(this.pitch - dyPx * s, -CAMERA.maxPitch, CAMERA.maxPitch);
  }

  // Pinch / wheel moves along the gaze direction (positive = forward).
  dollyBy(amount) {
    const cp = Math.cos(this.pitch);
    this.pos.x += -Math.sin(this.yaw) * cp * amount;
    this.pos.y += Math.sin(this.pitch) * amount;
    this.pos.z += -Math.cos(this.yaw) * cp * amount;
    this.clampFloor();
  }

  update(dt, joy, keys) {
    let mx = joy.x, my = joy.y;
    if (keys.size) {
      const kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const ky = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      mx += kx; my += ky;
      const turn = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0);
      if (turn) this.yaw += turn * dt * 1.7;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    const amt = Math.min(1, len);
    if (amt > 0.001) {
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      // forward = look direction (vertical included), right = camera right
      const fx = -sy * cp, fy = sp, fz = -cy * cp;
      const rx = cy, rz = -sy;
      const step = CAMERA.speed * this.speed * JOYSTICK_BOOST * amt * dt;
      this.pos.x += (fx * my + rx * mx) * step;
      this.pos.y += fy * my * step;
      this.pos.z += (fz * my + rz * mx) * step;
    }
    this.moving = amt;
    this.clampFloor();
    this.applyCamera();
  }
}

// ---------------------------------------------------------------------------
// Input: joystick, canvas pointer gestures (rotate / pinch / pan), keyboard.
// ---------------------------------------------------------------------------
function bindJoystick(rig) {
  const el = $('joystick');
  const knob = $('joyKnob');
  const joy = { x: 0, y: 0, id: null };

  const setFrom = e => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const max = r.width * 0.315;
    const dx0 = e.clientX - cx, dy0 = e.clientY - cy;
    const len = Math.hypot(dx0, dy0);
    const k = len > max ? max / len : 1;
    const dx = dx0 * k, dy = dy0 * k;
    joy.x = dx / max; joy.y = -dy / max;
    knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  };
  const release = e => {
    if (joy.id !== e.pointerId) return;
    joy.id = null; joy.x = 0; joy.y = 0;
    knob.style.transform = 'translate(0px, 0px)';
    el.classList.remove('active');
    try { el.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
  };

  el.addEventListener('pointerdown', e => {
    if (joy.id !== null) return;
    joy.id = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* optional */ }
    el.classList.add('active');
    setFrom(e);
    hideHint();
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener('pointermove', e => {
    if (joy.id !== e.pointerId) return;
    setFrom(e);
    e.preventDefault();
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  el.addEventListener('contextmenu', e => e.preventDefault());
  return joy;
}

function bindCanvasGestures(canvas, rig, gameplay) {
  const pointers = new Map();
  let pinchPrev = 0;
  let tap = null;
  let hadMulti = false;

  const pinchDist = () => {
    const [a, b] = [...pointers.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  };

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* optional */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      canvas.classList.add('dragging');
      hadMulti = false;
      tap = {
        id: e.pointerId, x: e.clientX, y: e.clientY,
        t: performance.now(), moved: 0,
        button: e.button, pointerType: e.pointerType,
      };
      if (gameplay && gameplay.tool === 'terrain') gameplay.beginTerrainDrag(e.clientX, e.clientY);
    } else {
      tap = null;
      hadMulti = true;
      if (gameplay && gameplay.terrainDrag) gameplay._endTerrainDrag();
      if (pointers.size === 2) pinchPrev = pinchDist();
    }
    hideHint();
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (tap && tap.id === e.pointerId) tap.moved += Math.hypot(dx, dy);
    if (pointers.size === 1) {
      if (gameplay && gameplay.tool === 'terrain' && gameplay.terrainDrag) {
        gameplay.dragTerrain(e.clientX, e.clientY, dy);
      } else if (gameplay) {
        gameplay.rotateCamera(dx, dy);
      } else {
        rig.rotateBy(dx, dy);
      }
    } else if (pointers.size >= 2) {
      // Pinch moves forward (spread) / backward (pinch together).
      const d = pinchDist();
      const delta = (d - pinchPrev) * PINCH_FACTOR;
      pinchPrev = d;
      if (gameplay && gameplay.hero) gameplay.zoomBy(delta);
      else rig.dollyBy(delta);
    }
    e.preventDefault();
  });

  const end = (e, cancelled) => {
    if (!pointers.has(e.pointerId)) return;
    const wasOnly = pointers.size === 1;
    pointers.delete(e.pointerId);
    if (pointers.size === 0) canvas.classList.remove('dragging');
    if (pointers.size === 2) pinchPrev = pinchDist();
    if (gameplay && gameplay.terrainDrag) gameplay._endTerrainDrag();
    if (tap && tap.id === e.pointerId) {
      const info = tap;
      tap = null;
      const leftClick = info.pointerType !== 'mouse' || info.button === 0;
      if (!cancelled && wasOnly && !hadMulti && leftClick && info.moved < 9 && performance.now() - info.t < 420) {
        if (gameplay) gameplay.handleTap(info.x, info.y);
      }
    }
    if (pointers.size === 0) { hadMulti = false; tap = null; }
  };
  canvas.addEventListener('pointerup', e => end(e, false));
  canvas.addEventListener('pointercancel', e => end(e, true));
  canvas.addEventListener('lostpointercapture', e => end(e, true));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const delta = clamp(-e.deltaY, -240, 240) * 0.045;
    if (gameplay && gameplay.hero) gameplay.zoomBy(delta);
    else rig.dollyBy(delta);
    hideHint();
  }, { passive: false });
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------
let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  const hint = $('hint');
  if (hint) hint.classList.add('gone');
}

function phaseOf(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h < 5) return { name: 'Madrugada', icon: '☾', sky: 'Noite estrelada sobre a cidade', night: true };
  if (h < 7.2) return { name: 'Amanhecer', icon: '◐', sky: 'Primeiro sol no horizonte', night: false };
  if (h < 11.8) return { name: 'Manhã', icon: '☀', sky: 'Céu azul de verão', night: false };
  if (h < 16.8) return { name: 'Tarde', icon: '☀', sky: 'Sol alto sobre Tóquio', night: false };
  if (h < 19.3) return { name: 'Crepúsculo', icon: '◐', sky: 'Pôr do sol alaranjado', night: false };
  return { name: 'Noite', icon: '☾', sky: 'Cidade iluminada sob as estrelas', night: true };
}

function districtAt(x, z) {
  for (const d of DISTRICTS) if (d.test(x, z)) return d.name;
  return DISTRICTS[0].name;
}

function contrastText(hex) {
  const raw = String(hex || '#888888').replace('#', '');
  const n = parseInt(raw.length === 3 ? raw.replace(/(.)/g, '$1$1') : raw, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#07162c' : '#ffffff';
}

function fatal(bootEl, msgEl, error) {
  bootEl.classList.remove('hidden');
  bootEl.classList.add('error');
  msgEl.textContent = 'Não foi possível iniciar o 3D: ' + (error && error.message ? error.message : 'WebGL indisponível neste navegador.');
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  const bootEl = $('boot');
  const bootMsg = $('bootMsg');
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
  // Let the loading card paint before the heavy synchronous world generation.
  await nextFrame();
  await nextFrame();

  const canvas = $('scene');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
  } catch (error) {
    fatal(bootEl, bootMsg, error);
    return;
  }
  renderer.setPixelRatio(WORLD.pixelRatio); // fixed at 1.0 for mobile framerate
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = false; // no dynamic shadows (performance budget)
  renderer.setClearColor(0x9fd4ff, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(WORLD.fov, window.innerWidth / Math.max(1, window.innerHeight), 0.15, WORLD.cameraFar);
  camera.rotation.order = 'YXZ';

  const sky = new SkySystem(scene);
  const city = new City(scene, renderer, camera);
  const rig = new CameraRig(camera, city);
  rig.applyView('home', true);

  const state = {
    hour: 9.5, speedMult: 1, lastSpeed: 1,
    menuOpen: false, activeTab: 'tempo', orientation: 'vertical',
  };

  // ---- stage 2 systems: civilians, effects, heroes and destruction tools
  const fx = new FX(scene);
  const crowd = new Crowd(scene, city, fx);
  const gameplay = new Gameplay(scene, camera, renderer, city, crowd, fx, rig);
  crowd.initAtTime(state.hour);

  let toastTimer = 0;
  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  city.onCollapse = (b, opts = {}) => {
    crowd.onBuildingCollapse(b, opts);
    const gy = city.heightAt(b.x, b.z);
    fx.dustPuff(b.x, gy + 0.3, b.z, 18, { radius: b.size * 0.55, life: 2.4, speed: 4.8, up: 3.2, color: 0xd8cbb8 });
    fx.spawnRing(b.x, gy + 0.18, b.z, { r0: 1.2, r1: b.size * 0.95, dur: 0.95, color: 0xffc27a });
    fx.shake(0.62, 0.75);
    showToast(`${b.name} desabou!`);
  };

  // ---- HUD element references
  const menu = $('menu');
  const menuBtn = $('menuBtn'), orientBtn = $('orientBtn');
  const heroGrid = $('heroGrid'), toolGrid = $('toolGrid');
  const abilityList = $('abilityList'), abilityDock = $('abilityDock');
  const actionDock = $('actionDock'), heroExitBtn = $('heroExitBtn');
  const npcCard = $('npcCard'), statusPill = $('statusPill');
  const civilList = $('civilList'), civilFilters = $('civilFilters'), civilCountPill = $('civilCountPill');

  // ---- toast/NPC card helpers
  let lastCardStatus = '';
  let lastCardMoodKey = '';
  function moodCausesHtml(mood) {
    return (mood.reasons || []).map(r => {
      const d = Number(r.delta) || 0;
      const sign = d > 0 ? '+' : '';
      return `<li><span>${r.label}</span><b class="${d < 0 ? 'down' : 'up'}">${sign}${d}</b></li>`;
    }).join('');
  }
  function refreshNpcCardMood(npc, force = false) {
    if (!npc) return;
    const mood = crowd.getMoodInfo(npc);
    if (!mood) return;
    const key = `${mood.state}|${mood.value}|${(mood.reasons || []).map(r => r.label + r.delta).join(',')}`;
    if (!force && key === lastCardMoodKey) return;
    lastCardMoodKey = key;
    const badge = $('npcMoodBadge');
    const fill = $('npcMoodFill');
    const value = $('npcMoodValue');
    const causes = $('npcMoodCauses');
    const track = npcCard.querySelector('.npc-mood-track');
    if (badge) {
      badge.textContent = `${mood.icon} ${mood.label} · ${mood.value}`;
      badge.style.background = mood.color;
      badge.style.color = contrastText(mood.color);
      badge.title = `Humor ${mood.value}/100 — ${mood.label}`;
    }
    if (value) value.textContent = `${mood.value}/100`;
    if (fill) {
      fill.style.width = `${clamp(mood.value, 0, 100)}%`;
      fill.style.background = mood.color;
    }
    if (track) {
      track.setAttribute('aria-valuenow', String(mood.value));
      track.setAttribute('aria-valuetext', `${mood.label}, ${mood.value} de 100`);
    }
    if (causes) causes.innerHTML = moodCausesHtml(mood);
  }
  function showNpcCard(npc) {
    if (!npc) {
      npcCard.hidden = true;
      lastCardStatus = '';
      lastCardMoodKey = '';
      return;
    }
    const info = crowd.getInfo(npc);
    const controlled = !!npc.controlled;
    const mood = info.mood;
    lastCardStatus = info.status;
    lastCardMoodKey = '';
    npcCard.hidden = false;
    npcCard.innerHTML = `
      <div class="npc-head">
        <span class="npc-avatar" style="--shirt:${info.shirt}">${info.jobIcon}</span>
        <div class="npc-title"><b>${info.name}</b><small>${info.age} anos · ${info.job}</small></div>
        <button type="button" class="npc-close" data-act="close" aria-label="Fechar ficha">×</button>
      </div>
      <div class="npc-badges">
        <span class="npc-badge job" style="background:${info.jobColor};color:${contrastText(info.jobColor)}">${info.jobIcon} ${info.job}</span>
        <span class="npc-badge">${info.shift}</span>
        <span class="npc-badge mood" id="npcMoodBadge" style="background:${mood.color};color:${contrastText(mood.color)}">${mood.icon} ${mood.label} · ${mood.value}</span>
      </div>
      <dl class="npc-rows">
        <div><dt>Moradia</dt><dd>${info.home}</dd></div>
        <div><dt>Trabalho</dt><dd>${info.work}</dd></div>
        <div><dt>Status</dt><dd id="npcStatus">${info.status}</dd></div>
      </dl>
      <div class="npc-mood" id="npcMood">
        <div class="npc-mood-head">
          <span>Humor</span>
          <b id="npcMoodValue">${mood.value}/100</b>
        </div>
        <div class="npc-mood-track" role="progressbar" aria-label="Humor" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${mood.value}">
          <i id="npcMoodFill" style="width:${clamp(mood.value, 0, 100)}%;background:${mood.color}"></i>
        </div>
        <ul class="npc-mood-causes" id="npcMoodCauses">${moodCausesHtml(mood)}</ul>
      </div>
      <p class="npc-routine"><b>Rotina</b>${info.routine}</p>
      <div class="npc-actions">
        <button type="button" class="primary" data-act="control" ${controlled ? 'disabled' : ''}>${controlled ? 'Sob seu controle' : '✦ Controlar civil'}</button>
        <button type="button" data-act="mark" ${npc.mode === 'home' ? 'disabled' : ''}>◎ Marcar</button>
      </div>`;
    refreshNpcCardMood(npc, true);
  }

  npcCard.addEventListener('click', e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const npc = gameplay.selectedNpc;
    if (btn.dataset.act === 'close') { gameplay.clearSelection(); return; }
    if (!npc) { npcCard.hidden = true; return; }
    if (btn.dataset.act === 'control') {
      const ok = gameplay.possessNpc(npc.index);
      if (ok) {
        closeMenu();
        showToast(`Controlar: ${npc.name}`);
      } else showToast('Não foi possível controlar este civil agora');
    } else if (btn.dataset.act === 'mark') {
      if (npc.mode === 'home') { showToast('Este civil está em casa'); return; }
      crowd.setHighlight(npc.index);
      showToast(`${npc.name} marcado no mapa`);
    }
  });

  // ---- stage 2 UI: heroes, abilities, tools
  heroGrid.innerHTML = Object.values(HERO_DEFS).map(d => `
    <button type="button" class="hero-btn" data-hero="${d.id}" style="--item-color:${d.color}" title="${d.label} — ${d.sub}">
      <span class="h-ico" aria-hidden="true">${d.icon}</span>
      <span class="h-txt"><b>${d.label}</b><small>${d.sub}</small></span>
    </button>`).join('');

  toolGrid.innerHTML = TOOL_DEFS.map(d => `
    <button type="button" class="tool-btn" data-tool="${d.id}" style="--item-color:${d.color}" title="${d.label} — ${d.hint}">
      <span class="t-ico" aria-hidden="true">${d.icon}</span>
      <span class="t-txt"><b>${d.label}</b><small>${d.instant ? 'Ação imediata' : d.terrain ? 'Arraste no mapa' : 'Toque no mapa'}</small></span>
    </button>`).join('');

  function updateStatusPill() {
    const id = gameplay.tool;
    const def = id ? TOOL_DEFS.find(t => t.id === id) : null;
    if (!def) { statusPill.hidden = true; return; }
    statusPill.hidden = false;
    statusPill.style.setProperty('--tool-color', def.color);
    $('statusIco').textContent = def.icon;
    $('statusName').textContent = def.label;
    $('statusHint').textContent = def.hint;
  }

  function refreshToolUI() {
    const active = gameplay.tool;
    toolGrid.querySelectorAll('.tool-btn').forEach(btn => btn.classList.toggle('on', btn.dataset.tool === active));
    updateStatusPill();
  }

  function refreshAbilityCooldowns() {
    const h = gameplay.hero;
    if (!h) return;
    const defs = ABILITIES[h.kind] || [];
    for (let i = 0; i < defs.length; i++) {
      const st = gameplay.getAbilityState(i);
      if (!st) continue;
      const rem = st.remaining;
      const cooling = rem > 0.05;
      const cdDeg = Math.min(360, (rem / Math.max(0.01, st.total)) * 360);
      abilityDock.querySelectorAll(`[data-ability="${i}"]`).forEach(el => {
        el.classList.toggle('cooling', cooling);
        el.style.setProperty('--cd', `${cooling ? cdDeg : 0}deg`);
        const cd = el.querySelector('.ab-cd');
        if (cd) cd.textContent = cooling ? (rem >= 1 ? String(Math.ceil(rem)) : rem.toFixed(1)) : '';
      });
      abilityList.querySelectorAll(`[data-ability="${i}"]`).forEach(el => {
        el.classList.toggle('cooling', cooling);
        const small = el.querySelector('.ar-txt small');
        if (small) small.textContent = cooling ? `Recarregando · ${rem.toFixed(1)}s` : 'Pronta';
      });
    }
  }

  function refreshHeroUI() {
    const kind = gameplay.hero ? gameplay.hero.kind : 'camera';
    const def = HERO_DEFS[kind] || HERO_DEFS.camera;
    heroGrid.querySelectorAll('.hero-btn').forEach(btn => btn.classList.toggle('on', btn.dataset.hero === kind));
    $('heroPill').textContent = gameplay.hero ? def.label : 'Câmera livre';
    heroExitBtn.hidden = !gameplay.hero;
    if (gameplay.hero) {
      hideHint();
      actionDock.hidden = false;
      actionDock.style.setProperty('--hero-color', def.color);
      $('dockHeroIcon').textContent = def.icon;
      $('dockHeroName').textContent = def.label;
      const defs = ABILITIES[kind] || [];
      abilityDock.innerHTML = defs.map((ab, i) => `
        <button type="button" class="ability-btn" data-ability="${i}" title="${ab.name} (${i + 1})" aria-label="${ab.name}">
          <span class="ab-ico" aria-hidden="true">${ab.icon}</span>
          <span class="ab-key">${i + 1}</span>
          <span class="ab-cd"></span>
        </button>`).join('');
      abilityList.innerHTML = defs.map((ab, i) => `
        <button type="button" class="ability-row" data-ability="${i}" style="--hero-color:${def.color}">
          <span class="ar-ico" aria-hidden="true">${ab.icon}</span>
          <span class="ar-txt"><b>${ab.name}</b><small>Pronta</small></span>
          <span class="ar-kbd">${i + 1}</span>
        </button>`).join('');
      $('abilityPill').textContent = def.label;
      npcCard.hidden = true;
    } else {
      actionDock.hidden = true;
      abilityDock.innerHTML = '';
      abilityList.innerHTML = '<p class="ability-empty">Escolha um personagem acima. Também é possível tocar em um civil na cidade ou na lista para controlá-lo.</p>';
      $('abilityPill').textContent = '—';
    }
    refreshAbilityCooldowns();
  }

  function useAbilityFromUI(idx) {
    if (!gameplay.hero) { showToast('Escolha um personagem primeiro'); return; }
    if (gameplay.useAbility(idx)) { refreshAbilityCooldowns(); return; }
    const st = gameplay.getAbilityState(idx);
    if (st && st.remaining > 0.05) showToast(`${st.def.name}: recarregando (${st.remaining.toFixed(1)}s)`);
  }

  abilityDock.addEventListener('click', e => {
    const btn = e.target.closest('[data-ability]');
    if (btn) useAbilityFromUI(Number(btn.dataset.ability));
  });
  abilityList.addEventListener('click', e => {
    const btn = e.target.closest('[data-ability]');
    if (btn) useAbilityFromUI(Number(btn.dataset.ability));
  });

  heroGrid.addEventListener('click', e => {
    const btn = e.target.closest('.hero-btn');
    if (!btn) return;
    const kind = btn.dataset.hero;
    if (kind === 'camera') {
      gameplay.exitHero(true);
      gameplay.clearSelection();
    } else {
      gameplay.setHero(kind);
    }
    refreshHeroUI();
    if (kind === 'camera' || gameplay.hero) closeMenu();
  });

  heroExitBtn.addEventListener('click', () => {
    gameplay.exitHero(true);
    gameplay.clearSelection();
  });

  toolGrid.addEventListener('click', e => {
    const btn = e.target.closest('.tool-btn');
    if (!btn) return;
    const id = btn.dataset.tool;
    const def = TOOL_DEFS.find(t => t.id === id);
    gameplay.selectTool(id);
    refreshToolUI();
    closeMenu();
    if (def && !def.instant && gameplay.tool === id) showToast(def.hint);
  });

  $('toolCancel').addEventListener('click', () => {
    gameplay.setTool(null);
    refreshToolUI();
  });

  gameplay.onHeroChange = () => refreshHeroUI();
  gameplay.onToolChange = () => { if (gameplay.tool) hideHint(); refreshToolUI(); };
  gameplay.onInspect = npc => showNpcCard(npc);
  gameplay.onToast = msg => showToast(msg);

  // ---- stage 2 UI: resident roster
  const civilRows = [];
  for (const npc of crowd.npcs) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'civil-row';
    row.dataset.npc = String(npc.index);
    row.innerHTML = `
      <i class="cr-dot" style="background:${npc.shirt}"></i>
      <span class="cr-main"><b>${npc.name}</b><small>${npc.jobIcon} ${npc.job} · ${npc._home.name}</small></span>
      <span class="cr-status">—</span>`;
    civilRows.push(row);
    civilList.append(row);
  }
  let civilFilter = 'all';

  function shortStatus(npc) {
    if (npc.controlled) return 'Você';
    if (npc.mode === 'home') return 'Em casa';
    if (npc.mode === 'work') return 'Trabalho';
    if (npc.mode === 'ragdoll') return 'Atordoado';
    if (npc.mode === 'leisure_idle') return 'Lazer';
    if (npc.mode === 'walk') {
      if (npc.walk?.dest === 'work') return '→ Trabalho';
      if (npc.walk?.dest === 'home') return '→ Casa';
      return 'Passeando';
    }
    return 'Na cidade';
  }

  function updateCivilList() {
    let shown = 0;
    for (const row of civilRows) {
      const npc = crowd.npcs[Number(row.dataset.npc)];
      const cat = npc.controlled ? 'controlled' : npc.mode === 'home' ? 'home' : npc.mode === 'work' ? 'work' : 'street';
      const match = civilFilter === 'all' ||
        (civilFilter === 'street' && (cat === 'street' || cat === 'controlled')) ||
        civilFilter === cat;
      row.hidden = !match;
      if (!match) continue;
      shown++;
      row.classList.toggle('ragdoll', npc.mode === 'ragdoll');
      row.classList.toggle('working', npc.mode === 'work');
      row.classList.toggle('controlled', npc.controlled);
      row.classList.toggle('on', gameplay.selectedNpc === npc);
      const st = row.querySelector('.cr-status');
      const txt = shortStatus(npc);
      if (st.textContent !== txt) st.textContent = txt;
    }
    civilCountPill.textContent = `${crowd.getVisibleCount()}/${WORLD.npcCount} na cidade`;
    civilList.dataset.shown = String(shown);
  }

  civilFilters.addEventListener('click', e => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    civilFilter = btn.dataset.filter;
    civilFilters.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
    updateCivilList();
  });

  civilList.addEventListener('click', e => {
    const row = e.target.closest('.civil-row');
    if (!row) return;
    const npc = crowd.npcs[Number(row.dataset.npc)];
    if (!npc) return;
    gameplay.selectNpc(npc);
    closeMenu();
  });

  // ---- city stats
  const statCivis = $('statCivis'), statBuildings = $('statBuildings');
  const statDestroyed = $('statDestroyed'), statDebris = $('statDebris');
  function updateCityStats() {
    const destroyed = city.buildings.reduce((n, b) => n + (b.active ? 0 : 1), 0);
    statCivis.textContent = `${crowd.getVisibleCount()}/${WORLD.npcCount}`;
    statBuildings.textContent = `${city.buildings.length - destroyed}`;
    statDestroyed.textContent = `${destroyed}`;
    statDebris.textContent = `${city.debrisActive}/${WORLD.maxDebris}`;
  }

  // ---- time of day
  const timeSlider = $('timeSlider');
  let sliderHeld = false;
  const clockTime = $('clockTime'), clockIcon = $('clockIcon'), clockPhase = $('clockPhase');
  const bigClock = $('bigClock'), bigPhase = $('bigPhase'), phasePill = $('phasePill'), timeNote = $('timeNote');
  let lastClockText = '';

  function setSpeed(mult) {
    state.speedMult = mult;
    if (mult > 0) state.lastSpeed = mult;
    document.querySelectorAll('#speedSeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.speed) === mult));
    timeNote.textContent = mult === 0
      ? 'Tempo pausado. Escolha 1×, 3× ou 8× para retomar o ciclo.'
      : mult === 1
        ? '1× = 3 minutos de jogo por segundo. O ciclo completo dura 8 minutos.'
        : mult === 3
          ? '3× = 9 minutos por segundo. O ciclo completo dura cerca de 2 min 40 s.'
          : '8× = 24 minutos por segundo. O ciclo completo dura 1 minuto.';
  }

  function refreshClock(force = false) {
    const text = formatTime(state.hour);
    if (!force && text === lastClockText) return;
    lastClockText = text;
    const ph = phaseOf(state.hour);
    clockTime.textContent = text; bigClock.textContent = text;
    clockPhase.textContent = state.speedMult === 0 ? 'Pausado' : ph.name;
    phasePill.textContent = ph.name;
    bigPhase.textContent = ph.sky;
    clockIcon.textContent = state.speedMult === 0 ? '❚❚' : ph.icon;
    clockIcon.style.color = ph.night ? '#b9d2ff' : '#ffd166';
  }

  timeSlider.addEventListener('input', () => {
    state.hour = (Number(timeSlider.value) / 60) % 24;
    refreshClock(true);
  });
  const holdOn = () => { sliderHeld = true; };
  const holdOff = () => { sliderHeld = false; };
  timeSlider.addEventListener('pointerdown', holdOn);
  timeSlider.addEventListener('pointerup', holdOff);
  timeSlider.addEventListener('pointercancel', holdOff);
  timeSlider.addEventListener('change', holdOff);
  timeSlider.addEventListener('blur', holdOff);

  document.querySelectorAll('#speedSeg button').forEach(btn => {
    btn.addEventListener('click', () => { setSpeed(Number(btn.dataset.speed)); refreshClock(true); });
  });

  // ---- menu
  function renderMenu() {
    menu.classList.toggle('collapsed', !state.menuOpen);
    menu.classList.toggle('vertical', state.orientation === 'vertical');
    menu.classList.toggle('horizontal', state.orientation === 'horizontal');
    $('menuTabs').setAttribute('aria-orientation', state.orientation === 'vertical' ? 'vertical' : 'horizontal');
    menuBtn.classList.toggle('on', state.menuOpen);
    menuBtn.setAttribute('aria-expanded', state.menuOpen ? 'true' : 'false');
    document.querySelectorAll('#menuTabs .tab').forEach(t => {
      const on = state.menuOpen && t.dataset.tab === state.activeTab;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('#menuPanel .panel').forEach(p => p.classList.toggle('on', p.dataset.panel === state.activeTab));
    orientBtn.classList.toggle('on', state.orientation === 'horizontal');
  }

  function closeMenu() {
    if (!state.menuOpen) return;
    state.menuOpen = false;
    renderMenu();
  }

  document.querySelectorAll('#menuTabs .tab').forEach(tab => {
    tab.addEventListener('click', () => {
      if (state.menuOpen && state.activeTab === tab.dataset.tab) state.menuOpen = false;
      else { state.activeTab = tab.dataset.tab; state.menuOpen = true; }
      renderMenu();
      if (state.menuOpen && state.activeTab === 'civis') updateCivilList();
      if (state.menuOpen && state.activeTab === 'cidade') updateCityStats();
    });
  });
  menuBtn.addEventListener('click', () => {
    state.menuOpen = !state.menuOpen;
    renderMenu();
    if (state.menuOpen && state.activeTab === 'civis') updateCivilList();
    if (state.menuOpen && state.activeTab === 'cidade') updateCityStats();
  });
  orientBtn.addEventListener('click', () => {
    state.orientation = state.orientation === 'vertical' ? 'horizontal' : 'vertical';
    renderMenu();
  });

  // ---- camera panel
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (gameplay.hero) { gameplay.exitHero(false); gameplay.clearSelection(); }
      rig.applyView(btn.dataset.view);
    });
  });
  const moveSpeed = $('moveSpeed'), moveSpeedOut = $('moveSpeedOut');
  const refreshSpeedOut = () => { moveSpeedOut.textContent = Number(moveSpeed.value).toFixed(1).replace('.', ',') + '×'; };
  moveSpeed.addEventListener('input', () => { rig.speed = Number(moveSpeed.value); refreshSpeedOut(); });
  refreshSpeedOut();
  const camSens = $('camSens'), camSensOut = $('camSensOut');
  const refreshSensOut = () => { camSensOut.textContent = Number(camSens.value).toFixed(4).replace('.', ','); };
  const applySensitivity = () => {
    const v = Number(camSens.value) || CAMERA.sensitivity;
    CAMERA.sensitivity = v;
    rig.sensitivity = v;
    gameplay.sensitivity = v;
    refreshSensOut();
  };
  camSens.value = String(CAMERA.sensitivity);
  applySensitivity();
  camSens.addEventListener('input', applySensitivity);

  $('homeBtn').addEventListener('click', () => {
    if (gameplay.hero) { gameplay.exitHero(false); gameplay.clearSelection(); }
    rig.applyView('home');
  });

  // ---- city panel
  $('statBlocks').textContent = city.stats.blocks.toLocaleString('pt-BR');
  $('statWindows').textContent = city.stats.windows.toLocaleString('pt-BR');
  const legend = $('districtLegend');
  DISTRICTS.forEach((d, i) => {
    const li = document.createElement('li');
    const dot = document.createElement('i');
    dot.style.background = DISTRICT_COLORS[i % DISTRICT_COLORS.length];
    li.append(dot, document.createTextNode(d.name));
    legend.append(li);
  });
  $('cityRebuildBtn').addEventListener('click', () => {
    gameplay.selectTool('rebuild');
    updateCityStats();
    closeMenu();
  });
  $('cityQuakeBtn').addEventListener('click', () => {
    gameplay.selectTool('quake');
    closeMenu();
  });

  // ---- input
  const joy = bindJoystick(rig);
  bindCanvasGestures(canvas, rig, gameplay);
  const keys = new Set();
  const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

  window.addEventListener('keydown', e => {
    const t = e.target;
    const tag = t && t.tagName ? t.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return; // let sliders / toggles keep native keys
    if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return; // native button activation
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (MOVE_KEYS.has(e.code)) {
      keys.add(e.code);
      hideHint();
      e.preventDefault();
      return;
    }
    if (e.code === 'Digit1' || e.code === 'Digit2') {
      if (gameplay.hero) {
        useAbilityFromUI(Number(e.code.slice(-1)) - 1);
        e.preventDefault();
      }
      return;
    }
    if (TOOL_KEYS[e.code]) {
      const id = TOOL_KEYS[e.code];
      const def = TOOL_DEFS.find(t => t.id === id);
      gameplay.selectTool(id);
      refreshToolUI();
      if (def && !def.instant && gameplay.tool === id) showToast(def.hint);
      hideHint();
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape' && gameplay.hero) {
      gameplay.exitHero(true);
      gameplay.clearSelection();
      e.preventDefault();
    } else if (e.code === 'Space') {
      e.preventDefault();
      setSpeed(state.speedMult === 0 ? state.lastSpeed : 0);
      refreshClock(true);
    } else if (e.code === 'KeyR') {
      if (gameplay.hero) { gameplay.exitHero(false); gameplay.clearSelection(); }
      rig.applyView('home');
    } else if (e.code === 'KeyM') {
      state.orientation = state.orientation === 'vertical' ? 'horizontal' : 'vertical';
      renderMenu();
    }
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  // ---- resize
  function resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    renderer.setPixelRatio(WORLD.pixelRatio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = WORLD.fov;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));
  document.addEventListener('visibilitychange', () => { last = 0; });
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    fatal(bootEl, bootMsg, new Error('O contexto WebGL foi perdido. Recarregue a página.'));
  });

  // ---- initial UI state
  setSpeed(state.speedMult);
  refreshClock(true);
  renderMenu();
  refreshHeroUI();
  refreshToolUI();
  updateCivilList();
  updateCityStats();

  // ---- main loop
  const fpsChip = $('fpsChip'), districtLabel = $('districtLabel');
  const drawChip = $('statDraws');
  let last = 0, elapsed = 0, frames = 0, fpsTimer = 0, uiTimer = 0, firstFrame = true;
  let lastDistrict = '', lastFpsText = '', lastDrawText = '';
  const fpsSamples = [];
  const shakeVec = new THREE.Vector3();

  function frame(now) {
    requestAnimationFrame(frame);
    if (typeof document.hidden !== 'undefined' && document.hidden) { last = 0; return; }
    const rawDt = last ? (now - last) / 1000 : 0;
    last = now;
    const dt = Math.min(Math.max(rawDt, 0), 0.12);
    elapsed += dt;

    // time of day
    let gameHoursDelta = 0;
    if (state.speedMult > 0) {
      gameHoursDelta = dt * state.speedMult * WORLD.timeScale / 60;
      state.hour += gameHoursDelta;
      if (state.hour >= 24) state.hour -= 24;
    }

    if (gameplay.hero) rig.moving = 0;
    else rig.update(dt, joy, keys);
    gameplay.update(dt, elapsed, state.hour, joy, keys, gameHoursDelta);

    // Camera shake is added after whichever camera controller ran this frame;
    // the pose is recomputed on the next frame so it never drifts.
    const shake = fx.getShakeOffset(shakeVec);
    camera.position.x += shake.x;
    camera.position.y += shake.y;
    camera.position.z += shake.z;

    // Clouds sit at y 50–95 m; hide them when the camera climbs into / above the cloud layer
    // (aerial and overview presets) so they never blot out the city.
    sky.clouds.visible = camera.position.y < 46;
    const skyState = sky.update(state.hour, dt, elapsed, camera);
    city.updateSky(skyState.daylight, skyState.night);
    city.updateInteriorCulling(camera.position);

    renderer.render(scene, camera);

    if (firstFrame) {
      firstFrame = false;
      document.body.dataset.ready = '1';
      bootEl.classList.add('hidden');
    }

    // ---- HUD refresh (throttled)
    frames++; fpsTimer += rawDt; uiTimer += rawDt;
    if (fpsTimer >= 0.5) {
      const fps = frames / fpsTimer;
      fpsSamples.push(fps); if (fpsSamples.length > 4) fpsSamples.shift();
      frames = 0; fpsTimer = 0;
      const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
      // Adapt pooled effect density when sustained frame rate drops below 30 FPS.
      fx.updatePerformance(avg);
      const txt = `${avg >= 10 ? Math.round(avg) : avg.toFixed(1)} FPS`;
      if (txt !== lastFpsText) {
        lastFpsText = txt;
        fpsChip.textContent = txt;
        fpsChip.classList.toggle('low', avg < 24);
      }
    }
    if (uiTimer >= 0.2) {
      uiTimer = 0;
      refreshClock();
      if (!sliderHeld) {
        const m = Math.round(state.hour * 60);
        if (timeSlider.value !== String(m)) timeSlider.value = String(m);
      }
      const px = gameplay.hero ? gameplay.hero.x : rig.pos.x;
      const pz = gameplay.hero ? gameplay.hero.z : rig.pos.z;
      const d = districtAt(px, pz);
      if (d !== lastDistrict) { lastDistrict = d; districtLabel.textContent = d; }
      const draws = String(renderer.info.render.calls);
      if (draws !== lastDrawText) { lastDrawText = draws; drawChip.textContent = draws; }
      refreshAbilityCooldowns();
      updateCityStats();
      if (state.menuOpen && state.activeTab === 'civis') updateCivilList();
      const sel = gameplay.selectedNpc;
      if (sel && !npcCard.hidden) {
        const st = crowd.status(sel);
        if (st !== lastCardStatus) {
          lastCardStatus = st;
          const el = $('npcStatus');
          if (el) el.textContent = st;
        }
        refreshNpcCardMood(sel);
      }
    }
  }

  // Expose for debugging and automated checks.
  // Preserve the immediate reconstruction entry point on the city object.
  city.rebuildAll = () => gameplay.rebuildAll();
  window.TOKYO = {
    THREE, renderer, scene, camera, rig, city, sky, state, joy, setSpeed, renderMenu, VIEWS, CAMERA,
    fx, crowd, gameplay, recon: gameplay.recon, reconstruction: gameplay.recon, showToast,
    get elapsed() { return elapsed; },
  };
  requestAnimationFrame(frame);
}

boot().catch(error => {
  console.error(error);
  const bootEl = $('boot');
  if (bootEl) fatal(bootEl, $('bootMsg'), error);
});
