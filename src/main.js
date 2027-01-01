import * as THREE from '../vendor/three.module.js';
import { WORLD, BUILDINGS, DISTRICTS } from './config.js';
import { clamp, damp, dampAngle, formatTime } from './utils.js';
import { SkySystem } from './sky.js';
import { City } from './city.js';

const $ = id => document.getElementById(id);

// Camera presets. (x, z) is the focus point on the ground; yaw orbits around it,
// pitch is the elevation above the horizon and dist is the boom length.
const VIEWS = {
  home: { x: 0, z: 0, yaw: 0.3, pitch: 0.4, dist: 47 },
  aerial: { x: 0, z: 0, yaw: 0.55, pitch: 0.85, dist: 86 },
  street: { x: 0, z: 3, yaw: 0.06, pitch: 0.12, dist: 23 },
  top: { x: 0, z: 0, yaw: 0.0, pitch: 1.36, dist: 128 },
};

const DISTRICT_COLORS = ['#6fdcff', '#ff9fc6', '#b79bff', '#ffd166', '#7df0b0'];

// ---------------------------------------------------------------------------
// Free orbit camera driven by joystick / keyboard / drag / pinch.
// ---------------------------------------------------------------------------
class CameraRig {
  constructor(camera, city) {
    this.camera = camera;
    this.city = city;
    const v = VIEWS.home;
    this.yaw = v.yaw; this.pitch = v.pitch; this.dist = v.dist;
    this.tYaw = v.yaw; this.tPitch = v.pitch; this.tDist = v.dist;
    this.fx = v.x; this.fz = v.z;                     // desired focus
    this.cur = { x: v.x, y: this.groundAt(v.x, v.z), z: v.z }; // smoothed focus
    this.minDist = 5.5; this.maxDist = 134;
    this.minPitch = 0.07; this.maxPitch = 1.42;
    this.autoOrbit = false;
    this.speed = 1;
    this.shake = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this.moving = 0;
  }

  groundAt(x, z) {
    return this.city.heightAt(x, z) + 1.55;
  }

  applyView(name, instant = false) {
    const v = VIEWS[name] || VIEWS.home;
    this.fx = clamp(v.x, -66.5, 66.5);
    this.fz = clamp(v.z, -66.5, 66.5);
    this.tYaw = v.yaw; this.tPitch = v.pitch; this.tDist = v.dist;
    if (instant) {
      this.yaw = v.yaw; this.pitch = v.pitch; this.dist = v.dist;
      this.cur.x = this.fx; this.cur.z = this.fz; this.cur.y = this.groundAt(this.fx, this.fz);
    }
  }

  zoomBy(factor) {
    this.tDist = clamp(this.tDist * factor, this.minDist, this.maxDist);
  }

  rotateBy(dYaw, dPitch) {
    this.tYaw += dYaw;
    this.tPitch = clamp(this.tPitch + dPitch, this.minPitch, this.maxPitch);
  }

  // Drag the world under the fingers: content follows the pointer.
  panBy(dxPx, dyPx, viewH) {
    const k = 2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) / Math.max(1, viewH);
    const kv = k / Math.max(0.32, Math.sin(Math.max(this.pitch, 0.2)));
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // screen right = (cy, -sy), ground "up screen" = (-sy, -cy)
    this.fx += -dxPx * k * cy - dyPx * kv * sy;
    this.fz += dxPx * k * sy - dyPx * kv * cy;
    this.fx = clamp(this.fx, -66.5, 66.5);
    this.fz = clamp(this.fz, -66.5, 66.5);
  }

  update(dt, joy, keys) {
    let mx = joy.x, my = joy.y;
    if (keys.size) {
      const kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const ky = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      mx += kx; my += ky;
      const ry = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0);
      if (ry) this.tYaw += ry * dt * 1.7;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    if (this.autoOrbit) this.tYaw += dt * 0.16;

    const amt = Math.min(1, len);
    if (amt > 0.01) {
      const sp = clamp(this.dist * 0.5, 7, 46) * this.speed * amt;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      // forward on the ground = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
      this.fx += (mx * cy - my * sy) * sp * dt;
      this.fz += (-mx * sy - my * cy) * sp * dt;
      this.fx = clamp(this.fx, -66.5, 66.5);
      this.fz = clamp(this.fz, -66.5, 66.5);
    }
    this.moving = damp(this.moving, amt, 8, dt);

    this.yaw = dampAngle(this.yaw, this.tYaw, 13, dt);
    this.pitch = damp(this.pitch, this.tPitch, 13, dt);
    this.dist = damp(this.dist, this.tDist, 9, dt);

    this.cur.x = damp(this.cur.x, this.fx, 9, dt);
    this.cur.z = damp(this.cur.z, this.fz, 9, dt);
    this.cur.y = damp(this.cur.y, this.groundAt(this.fx, this.fz), 7, dt);

    const cp = Math.cos(this.pitch);
    let px = this.cur.x + Math.sin(this.yaw) * cp * this.dist;
    let pz = this.cur.z + Math.cos(this.yaw) * cp * this.dist;
    let py = this.cur.y + Math.sin(this.pitch) * this.dist;
    const floor = this.city.heightAt(clamp(px, -69.5, 69.5), clamp(pz, -69.5, 69.5)) + 0.65;
    if (py < floor) py = floor;

    const sh = this.shake;
    this.camera.position.set(px + sh.x, py + sh.y, pz + sh.z);
    this._target.set(this.cur.x + sh.x * 0.35, this.cur.y + sh.y * 0.35, this.cur.z + sh.z * 0.35);
    this.camera.lookAt(this._target);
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

function bindCanvasGestures(canvas, rig) {
  const pointers = new Map();
  let pinch = null;
  let dragMode = 'rotate';

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* optional */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      dragMode = (e.button === 2 || e.button === 1) ? 'pan' : 'rotate';
      canvas.classList.add('dragging');
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = {
        d0: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)),
        dist0: rig.tDist,
        mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
      };
    }
    hideHint();
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1) {
      if (dragMode === 'pan') rig.panBy(dx, dy, window.innerHeight);
      else rig.rotateBy(-dx * 0.0055, dy * 0.0045);
    } else if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      rig.tDist = clamp(pinch.dist0 * pinch.d0 / d, rig.minDist, rig.maxDist);
      rig.panBy(mx - pinch.mx, my - pinch.my, window.innerHeight);
      pinch.mx = mx; pinch.my = my;
    }
    e.preventDefault();
  });

  const end = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      canvas.classList.remove('dragging');
      dragMode = 'rotate';
    } else {
      dragMode = 'rotate';
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    rig.zoomBy(Math.exp(clamp(e.deltaY, -240, 240) * 0.0012));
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, WORLD.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = false; // no dynamic shadows (performance budget)
  renderer.setClearColor(0x9fd4ff, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(WORLD.fov, window.innerWidth / Math.max(1, window.innerHeight), 0.15, 1400);

  const sky = new SkySystem(scene);
  const city = new City(scene, renderer, camera);
  const rig = new CameraRig(camera, city);
  rig.applyView('home', true);

  const state = {
    hour: 9.5, speedMult: 1, lastSpeed: 1,
    menuOpen: false, activeTab: 'tempo', orientation: 'vertical',
  };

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
  const menu = $('menu');
  const menuBtn = $('menuBtn'), orientBtn = $('orientBtn');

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

  document.querySelectorAll('#menuTabs .tab').forEach(tab => {
    tab.addEventListener('click', () => {
      if (state.menuOpen && state.activeTab === tab.dataset.tab) state.menuOpen = false;
      else { state.activeTab = tab.dataset.tab; state.menuOpen = true; }
      renderMenu();
    });
  });
  menuBtn.addEventListener('click', () => { state.menuOpen = !state.menuOpen; renderMenu(); });
  orientBtn.addEventListener('click', () => {
    state.orientation = state.orientation === 'vertical' ? 'horizontal' : 'vertical';
    renderMenu();
  });

  // ---- camera panel
  const autoOrbit = $('autoOrbit');
  autoOrbit.addEventListener('change', () => { rig.autoOrbit = autoOrbit.checked; });
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      rig.applyView(btn.dataset.view);
      rig.autoOrbit = false;
      autoOrbit.checked = false;
    });
  });
  const moveSpeed = $('moveSpeed'), moveSpeedOut = $('moveSpeedOut');
  const refreshSpeedOut = () => { moveSpeedOut.textContent = Number(moveSpeed.value).toFixed(1).replace('.', ',') + '×'; };
  moveSpeed.addEventListener('input', () => { rig.speed = Number(moveSpeed.value); refreshSpeedOut(); });
  refreshSpeedOut();

  $('zoomInBtn').addEventListener('click', () => rig.zoomBy(0.8));
  $('zoomOutBtn').addEventListener('click', () => rig.zoomBy(1.25));
  $('homeBtn').addEventListener('click', () => {
    rig.applyView('home');
    rig.autoOrbit = false;
    autoOrbit.checked = false;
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

  // ---- input
  const joy = bindJoystick(rig);
  bindCanvasGestures(canvas, rig);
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
    if (e.code === 'Space') {
      e.preventDefault();
      setSpeed(state.speedMult === 0 ? state.lastSpeed : 0);
      refreshClock(true);
    } else if (e.code === 'KeyR') {
      rig.applyView('home');
      rig.autoOrbit = false;
      autoOrbit.checked = false;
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, WORLD.pixelRatio));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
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

  // ---- main loop
  const fpsChip = $('fpsChip'), districtLabel = $('districtLabel');
  const drawChip = $('statDraws');
  let last = 0, elapsed = 0, frames = 0, fpsTimer = 0, uiTimer = 0, firstFrame = true;
  let lastDistrict = '', lastFpsText = '', lastDrawText = '';
  const fpsSamples = [];

  function frame(now) {
    requestAnimationFrame(frame);
    if (typeof document.hidden !== 'undefined' && document.hidden) { last = 0; return; }
    const rawDt = last ? (now - last) / 1000 : 0;
    last = now;
    const dt = Math.min(Math.max(rawDt, 0), 0.12);
    elapsed += dt;

    // time of day
    if (state.speedMult > 0) {
      state.hour += dt * state.speedMult * WORLD.timeScale / 60;
      if (state.hour >= 24) state.hour -= 24;
    }

    rig.update(dt, joy, keys);
    // Clouds sit at y 50–95 m; hide them when the camera climbs into / above the cloud layer
    // (aerial and overview presets) so they never blot out the city.
    sky.clouds.visible = camera.position.y < 46;
    const skyState = sky.update(state.hour, dt, elapsed, camera);
    city.updateSky(skyState.daylight, skyState.night);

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
      const d = districtAt(rig.cur.x, rig.cur.z);
      if (d !== lastDistrict) { lastDistrict = d; districtLabel.textContent = d; }
      const draws = String(renderer.info.render.calls);
      if (draws !== lastDrawText) { lastDrawText = draws; drawChip.textContent = draws; }
    }
  }

  // Expose for debugging and automated checks.
  window.TOKYO = { THREE, renderer, scene, camera, rig, city, sky, state, joy, setSpeed, renderMenu, VIEWS, get elapsed() { return elapsed; } };
  requestAnimationFrame(frame);
}

boot().catch(error => {
  console.error(error);
  const bootEl = $('boot');
  if (bootEl) fatal(bootEl, $('bootMsg'), error);
});
