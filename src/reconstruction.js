import * as THREE from '../vendor/three.module.js';
import { clamp } from './utils.js';

// Staged reconstruction. A destroyed building (over 80% of its base lost)
// automatically enters this pipeline, completely separate from the instant
// "Reconstruir" tool. At most two sites run at once. Each site needs a live
// architect and live builder(s), takes exactly two game days (48 game hours)
// and restores the original blocks, windows, lights, sign and furniture.

export const RECON_TOTAL_GAME_HOURS = 48;
export const RECON_MAX_SITES = 2;

export const RECON_STAGES = [
  { id: 'analysis', label: 'Análise do arquiteto', start: 0, end: 4, icon: '📐' },
  { id: 'prep', label: 'Materiais e isolamento', start: 4, end: 8, icon: '📦' },
  { id: 'cleanup', label: 'Limpeza dos escombros', start: 8, end: 14, icon: '🧹' },
  { id: 'foundation', label: 'Fundação', start: 14, end: 20, icon: '🧱' },
  { id: 'scaffolding', label: 'Andaimes', start: 20, end: 24, icon: '🪜' },
  { id: 'walls', label: 'Paredes', start: 24, end: 34, icon: '🧱' },
  { id: 'roof', label: 'Telhado', start: 34, end: 38, icon: '🏠' },
  { id: 'furniture', label: 'Móveis e acabamento', start: 38, end: 48, icon: '🛋' },
];

const STAGE_INDEX = Object.fromEntries(RECON_STAGES.map((s, i) => [s.id, i]));
const YELLOW = '#f4c531';
const DARK = '#2c3340';
const BROWN = '#b98858';
const BRICK = '#c9694c';
const WOOD = '#c39a68';
const STEEL = '#9aa6b8';
const CYAN = '#58d8ff';
const WHITE = '#eef4fa';

function stageAt(hours) {
  const h = clamp(hours, 0, RECON_TOTAL_GAME_HOURS);
  for (let i = RECON_STAGES.length - 1; i >= 0; i--) {
    if (h >= RECON_STAGES[i].start) {
      const s = RECON_STAGES[i];
      return { index: i, stage: s, progress: clamp((h - s.start) / (s.end - s.start), 0, 1) };
    }
  }
  return { index: 0, stage: RECON_STAGES[0], progress: 0 };
}

function makeLabelSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(10.5, 2.6, 1);
  sprite.renderOrder = 6;
  return { canvas, tex, sprite, text: '' };
}

function drawLabel(spriteObj, text, sub, color = '#58d8ff') {
  spriteObj.text = text;
  const { canvas, tex } = spriteObj;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = 'rgba(6,16,36,0.88)';
  g.strokeStyle = color;
  g.lineWidth = 6;
  const r = 26;
  g.beginPath();
  g.moveTo(r, 6); g.lineTo(canvas.width - r, 6); g.quadraticCurveTo(canvas.width - 6, 6, canvas.width - 6, r);
  g.lineTo(canvas.width - 6, canvas.height - r); g.quadraticCurveTo(canvas.width - 6, canvas.height - 6, canvas.width - r, canvas.height - 6);
  g.lineTo(r, canvas.height - 6); g.quadraticCurveTo(6, canvas.height - 6, 6, canvas.height - r);
  g.lineTo(6, r); g.quadraticCurveTo(6, 6, r, 6); g.closePath();
  g.fill(); g.stroke();
  g.fillStyle = '#f2f8ff';
  g.font = '700 40px "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, canvas.width / 2, sub ? 48 : 64);
  if (sub) {
    g.fillStyle = color;
    g.font = '700 26px "Segoe UI", system-ui, sans-serif';
    g.fillText(sub, canvas.width / 2, 92);
  }
  tex.needsUpdate = true;
}

export class Reconstruction {
  constructor(gameplay) {
    this.gp = gameplay;
    this.city = gameplay.city;
    this.crowd = gameplay.crowd;
    this.fx = gameplay.fx;
    this.scene = gameplay.scene;
    this.sites = [];
    this.queue = [];
    this.completed = 0;
    this._scanTimer = 0;
    this._propGeo = new THREE.BoxGeometry(1, 1, 1);
    this._propMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  }

  get maxSites() { return RECON_MAX_SITES; }
  get totalHours() { return RECON_TOTAL_GAME_HOURS; }

  siteFor(b) {
    return this.sites.find(s => s.building === b) || this.queue.find(s => s.building === b) || null;
  }

  _makeSite(b) {
    return {
      building: b, hours: 0, stageIndex: -1, stage: null, progress: 0,
      workers: [], architect: null, builders: [], stalled: false, stallReason: '',
      active: false, group: null, propMesh: null, items: [], label: null,
      roofShown: false, propsKey: '', fxTimer: 0, ringTimer: 0, started: false,
      spots: this._makeSpots(b),
    };
  }

  _makeSpots(b) {
    const s = b.size;
    const front = s / 2 + 2.0;
    const left = s / 2 + 2.0;
    return {
      architect: { lx: 0, lz: front + 1.1 },
      builders: [
        { lx: -s * 0.3, lz: front },
        { lx: s * 0.3, lz: front },
        { lx: -left, lz: 0 },
        { lx: left, lz: 0 },
      ],
    };
  }

  // Called periodically by gameplay to detect buildings that crossed the 80%
  // base-loss threshold.
  scan() {
    for (const b of this.city.buildings) {
      if (b.underConstruction || this.siteFor(b)) continue;
      const total = b.blockIds.length || 1;
      const lost = b.removed / total;
      // Strictly more than 80% of the base blocks lost.
      if (lost > 0.8) {
        this.queue.push(this._makeSite(b));
      }
    }
  }

  _tryStart() {
    // Start queued sites in order while a slot, an architect and a builder are
    // actually available and alive.
    while (this.queue.length && this.sites.length < RECON_MAX_SITES) {
      const queued = this.queue[0];
      const b = queued.building;
      if (b.active || b.underConstruction) { this.queue.shift(); continue; }
      const hired = this.crowd.reserveWorkers(queued);
      if (!hired) break; // wait for a live architect/builder
      this.queue.shift();
      const site = queued;
      site.active = true;
      site.workers = hired.workers;
      site.architect = hired.architect;
      site.builders = hired.builders;
      site.started = true;
      this._buildSiteVisuals(site);
      this.city.reconBegin(b);
      this.sites.push(site);
      this._enterStage(site, 0, true);
      this._toast(`Obra iniciada: ${b.name} · análise do arquiteto`);
    }
  }

  _toast(msg) {
    if (this.gp.toast) this.gp.toast(msg);
  }

  _buildSiteVisuals(site) {
    const b = site.building;
    const s = b.size;
    const H = b.H;
    const group = new THREE.Group();
    group.position.set(b.x, 0, b.z);
    group.rotation.y = b.yaw;
    this.scene.add(group);

    const items = [];
    const add = (cat, x, y, z, sx, sy, sz, color, extra = {}) => {
      items.push({ cat, x, y, z, sx, sy, sz, color, ...extra });
    };

    // Isolation barriers around the perimeter (gap at the front door).
    const per = s / 2 + 1.25;
    const panelW = 1.45, panelH = 0.95, gap = b.doorW * 0.5 + 0.7;
    const nx = Math.max(3, Math.round((s * 2 - gap * 2) / panelW));
    for (let i = 0; i < nx; i++) {
      const x = -s / 2 + (i + 0.5) * (s / nx);
      const col = i % 2 ? YELLOW : DARK;
      // back
      add('barrier', x, panelH / 2, -per, s / nx * 0.9, panelH, 0.12, col);
      // front left / right of the door
      if (Math.abs(x) > gap) add('barrier', x, panelH / 2, per, s / nx * 0.9, panelH, 0.12, col);
    }
    const nz = Math.max(3, Math.round((s - 1) / panelW));
    for (let i = 0; i < nz; i++) {
      const z = -s / 2 + (i + 0.5) * (s / nz);
      const col = i % 2 ? DARK : YELLOW;
      add('barrier', -per, panelH / 2, z, 0.12, panelH, s / nz * 0.9, col);
      add('barrier', per, panelH / 2, z, 0.12, panelH, s / nz * 0.9, col);
    }
    // Hazard beacons on the four corners.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add('barrier', sx * per, 0.75, sz * per, 0.22, 1.5, 0.22, '#ff8a3d');
    }

    // Material stacks (delivered during prep): pallets, bricks, planks, pipes.
    const my = s / 2 + 2.2;
    add('material', -s * 0.42, 0.24, my, 1.7, 0.16, 1.1, WOOD);
    for (let i = 0; i < 3; i++) add('material', -s * 0.42, 0.42 + i * 0.24, my, 1.25, 0.22, 0.72, i % 2 ? BRICK : '#d27a5c');
    add('material', s * 0.42, 0.22, my, 1.8, 0.18, 1.0, '#8f6a49');
    for (let i = 0; i < 3; i++) add('material', s * 0.42, 0.4 + i * 0.17, my + (i - 1) * 0.14, 1.65, 0.14, 0.22, i % 2 ? WOOD : '#a58a66');
    for (let i = 0; i < 4; i++) add('material', s * 0.36 + i * 0.16, 0.3, s / 2 + 3.4, 0.13, 0.13, 2.3, i % 2 ? STEEL : '#7f8da0');

    // Rubble heap (cleaned away during the cleanup stage).
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.4;
      const r = (b.type === 'skyscraper' ? 0.42 : 0.34) * s;
      add('rubble', Math.cos(a) * r, 0.45 + (i % 3) * 0.3, Math.sin(a) * r * 0.75,
        1.2 + (i % 3) * 0.45, 0.8 + (i % 2) * 0.5, 1.0 + ((i + 1) % 3) * 0.4,
        i % 3 === 0 ? '#9c8e80' : i % 3 === 1 ? b.base : '#b4a696');
    }

    // Blueprint desk near the architect.
    const az = s / 2 + 3.3;
    add('blueprint', 0, 0.46, az, 1.5, 0.08, 0.82, '#6d7c93');
    add('blueprint', -0.62, 0.23, az, 0.09, 0.46, 0.09, '#44506a');
    add('blueprint', 0.62, 0.23, az, 0.09, 0.46, 0.09, '#44506a');
    add('blueprint', 0, 0.53, az, 0.95, 0.03, 0.56, CYAN, { emissive: true });

    // Scaffolding around all four sides. Each item stores its vertical span so
    // it can grow upwards during the scaffolding stage.
    const d = s / 2 + 0.55;
    const maxH = H + 1.4;
    const levels = Math.max(2, Math.ceil(maxH / 2.5));
    const polesPerSide = Math.max(3, Math.round(s / 2.3) + 1);
    for (const side of [-1, 1]) {
      for (let i = 0; i < polesPerSide; i++) {
        const t = -s / 2 + (i / (polesPerSide - 1)) * s;
        add('scaffold', t, maxH / 2, side * d, 0.085, maxH, 0.085, STEEL, { y0: 0, y1: maxH });
        add('scaffold', side * d, maxH / 2, t, 0.085, maxH, 0.085, STEEL, { y0: 0, y1: maxH });
      }
    }
    for (let l = 0; l <= levels; l++) {
      const y = Math.min(maxH, (l / levels) * maxH);
      const col = l % 2 ? '#8a97aa' : '#a8b3c4';
      add('scaffold', 0, y, -d, s + 0.3, 0.085, 0.085, col, { y0: y, y1: y });
      add('scaffold', 0, y, d, s + 0.3, 0.085, 0.085, col, { y0: y, y1: y });
      add('scaffold', -d, y, 0, 0.085, 0.085, s + 0.3, col, { y0: y, y1: y });
      add('scaffold', d, y, 0, 0.085, 0.085, s + 0.3, col, { y0: y, y1: y });
      if (l < levels) {
        const py = y + 1.1;
        const platformCol = '#c8a36a';
        add('scaffold', 0, py, -d, s, 0.08, 0.62, platformCol, { y0: py, y1: py, plat: true });
        add('scaffold', 0, py, d, s, 0.08, 0.62, platformCol, { y0: py, y1: py, plat: true });
        add('scaffold', -d, py, 0, 0.62, 0.08, s, platformCol, { y0: py, y1: py, plat: true });
        add('scaffold', d, py, 0, 0.62, 0.08, s, platformCol, { y0: py, y1: py, plat: true });
      }
    }

    const mesh = new THREE.InstancedMesh(this._propGeo, this._propMat.clone(), items.length);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const col = new THREE.Color();
    items.forEach((it, i) => mesh.setColorAt(i, col.set(it.color)));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = `ConstructionSite_${b.index}`;
    group.add(mesh);

    const label = makeLabelSprite();
    label.sprite.position.set(0, H + 4.4, 0);
    group.add(label.sprite);

    site.group = group;
    site.propMesh = mesh;
    site.items = items;
    site.label = label;
    site.propsKey = '';
    site.roofShown = false;
    this._refreshProps(site, true);
  }

  _refreshProps(site, force = false) {
    const stageId = site.stage?.id || 'analysis';
    const si = STAGE_INDEX[stageId] ?? 0;
    const p = site.progress;
    const maxScaffoldY = stageId === 'scaffolding' ? p * (site.building.H + 1.4) : (site.building.H + 1.4);
    const rubbleScale = stageId === 'cleanup' ? 1 - p : 1;
    const key = `${stageId}:${Math.round(p * 40)}`;
    if (!force && key === site.propsKey) return;
    site.propsKey = key;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const ZERO = new THREE.Vector3(0, 0, 0);
    const items = site.items;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let visible = true;
      let sx = it.sx, sy = it.sy, sz = it.sz, y = it.y;
      if (it.cat === 'material') {
        visible = si >= STAGE_INDEX.prep && si <= STAGE_INDEX.walls;
        if (visible && stageId === 'prep') {
          const k = clamp(p * 2.2, 0.001, 1);
          sx *= k; sy *= k; sz *= k;
        }
      } else if (it.cat === 'rubble') {
        visible = si <= STAGE_INDEX.cleanup && rubbleScale > 0.01;
        if (visible) { sx *= rubbleScale; sy *= rubbleScale; sz *= rubbleScale; y *= rubbleScale; }
      } else if (it.cat === 'scaffold') {
        visible = si >= STAGE_INDEX.scaffolding && si <= STAGE_INDEX.roof;
        if (visible) {
          const y0 = it.y0 ?? 0, y1 = it.y1 ?? maxScaffoldY;
          if (y0 > maxScaffoldY) visible = false;
          else if (it.y1 > it.y0) {
            // Vertical pole: clamp its top to the growth line.
            const top = Math.min(y1, maxScaffoldY);
            const ny = clamp(top - y0, 0, y1 - y0);
            if (ny <= 0.01) visible = false;
            else { sy = ny; y = y0 + ny / 2; }
          } else if (it.plat && y0 > maxScaffoldY) visible = false;
        }
      } else if (it.cat === 'blueprint') {
        visible = true;
      } else if (it.cat === 'barrier') {
        visible = true;
      }
      if (!visible) {
        m.compose(pos.set(0, -999, 0), q.identity(), scl.copy(ZERO));
      } else {
        m.compose(pos.set(it.x, y, it.z), q.identity(), scl.set(sx, sy, sz));
      }
      site.propMesh.setMatrixAt(i, m);
    }
    site.propMesh.instanceMatrix.needsUpdate = true;
  }

  _enterStage(site, index, force = false) {
    const b = site.building;
    const stage = RECON_STAGES[index];
    if (!stage) return;
    if (!force && site.stageIndex === index) return;
    site.stageIndex = index;
    site.stage = stage;
    site.propsKey = '';
    if (stage.id === 'cleanup') {
      this.city.clearDebrisNear(b.x, b.z, b.size * 0.95 + 3);
    }
    if (stage.id === 'foundation') {
      this.city.reconShowFoundation(b);
    }
    if (stage.id === 'roof') {
      // Complete every non-roof block at the start of the roof stage; the roof
      // slab and rooftop details land partway through.
      this.city.reconRevealUpTo(b, Infinity, false);
      site.roofShown = false;
    }
    if (stage.id === 'furniture') {
      // Roof and rooftop details must already be in place before interiors.
      if (!site.roofShown) { this.city.reconRevealUpTo(b, Infinity, true); site.roofShown = true; }
      this.city.reconSetFurniture(b, 0);
    }
    this._refreshProps(site, true);
    this.crowd.setConstructionStage?.(b, stage);
    if (site.label) {
      drawLabel(site.label, stage.label.toUpperCase(), `OBRA · ${b.name}`, '#58d8ff');
    }
    if (!force) this._toast(`${b.name}: ${stage.label}`);
  }

  _finish(site) {
    const b = site.building;
    this.city.reconFinish(b);
    if (site.group) {
      this.scene.remove(site.group);
      site.propMesh.dispose();
      site.propMesh.material.dispose();
      site.label.sprite.material.map.dispose();
      site.label.sprite.material.dispose();
    }
    this.crowd.releaseWorkers(site);
    this.crowd.onBuildingRestored(b);
    this.sites.splice(this.sites.indexOf(site), 1);
    this.completed++;
    this._toast(`${b.name} reconstruído por completo!`);
  }

  update(dt, gameHoursDelta) {
    this._scanTimer -= dt;
    if (this._scanTimer <= 0) {
      this._scanTimer = 0.45;
      this.scan();
    }
    this._tryStart();

    const camera = this.gp.camera ? this.gp.camera.position : null;
    for (let i = this.sites.length - 1; i >= 0; i--) {
      const site = this.sites[i];
      const b = site.building;

      // Live architect + builders are mandatory; a controlled or knocked-out
      // worker pauses the site until they are available again.
      const live = this.crowd.workersLive(site);
      site.stalled = !live;
      if (!live) {
        this.crowd.reattachWorkers(site);
        if (site.label && site.label.text !== 'AGUARDANDO EQUIPE') {
          drawLabel(site.label, 'AGUARDANDO EQUIPE', site.stage ? site.stage.label : 'Obra', '#ffb454');
        }
      } else {
        if (site.label && site.label.text === 'AGUARDANDO EQUIPE' && site.stage) {
          drawLabel(site.label, site.stage.label.toUpperCase(), `OBRA · ${b.name}`, '#58d8ff');
        }
        site.hours = Math.min(RECON_TOTAL_GAME_HOURS, site.hours + Math.max(0, gameHoursDelta));
      }

      const info = stageAt(site.hours);
      site.progress = info.progress;
      if (info.index !== site.stageIndex) {
        this._enterStage(site, info.index);
      }

      // Stage-specific progressive geometry.
      if (live) {
        if (info.stage.id === 'cleanup') {
          this._refreshProps(site);
        } else if (info.stage.id === 'walls') {
          this.city.reconRevealUpTo(b, info.progress * b.H);
        } else if (info.stage.id === 'roof') {
          if (!site.roofShown && info.progress >= 0.35) {
            this.city.reconRevealUpTo(b, Infinity, true);
            site.roofShown = true;
          }
        } else if (info.stage.id === 'furniture') {
          this.city.reconSetFurniture(b, info.progress);
        }
      }

      // Proximity-limited site ambience using the shared effect pools.
      if (camera) {
        const dist = Math.hypot(camera.x - b.x, camera.z - b.z);
        if (dist < 62) {
          site.fxTimer -= dt;
          if (site.fxTimer <= 0) {
            site.fxTimer = 0.75 + Math.random() * 0.5;
            const gy = this.city.heightAt(b.x, b.z) + 0.15;
            const st = info.stage.id;
            if (st === 'cleanup' || st === 'foundation' || st === 'walls') {
              const a = Math.random() * Math.PI * 2;
              const r = b.size * (0.2 + Math.random() * 0.35);
              this.fx.dustPuff(b.x + Math.cos(a) * r, gy, b.z + Math.sin(a) * r, 2, {
                radius: 1.8, life: 1.5, speed: 1.8, up: 1.1,
                color: st === 'foundation' ? 0xc9bda9 : 0xd8ccba,
              });
            } else if (st === 'roof' || st === 'furniture') {
              this.fx.sparkPuff(b.x + (Math.random() - 0.5) * b.size * 0.5, gy + 1.0 + Math.random() * 2.0, b.z + b.size * 0.4, 1, 0x9fe8ff);
            }
          }
          if (info.stage.id === 'analysis' || info.stage.id === 'prep') {
            site.ringTimer -= dt;
            if (site.ringTimer <= 0) {
              site.ringTimer = 1.7;
              const gy = this.city.heightAt(b.x, b.z) + 0.2;
              this.fx.spawnRing(b.x, gy, b.z, { r0: 0.8, r1: b.size * 0.95, dur: 1.1, color: info.stage.id === 'analysis' ? 0x58d8ff : 0xffd166 });
            }
          }
        }
      }

      if (site.hours >= RECON_TOTAL_GAME_HOURS - 1e-6) {
        this._finish(site);
      }
    }
  }

  // Instant Reconstruction cancels every staged site and releases its crew.
  cancelAll() {
    for (const site of this.sites) {
      if (site.group) {
        this.scene.remove(site.group);
        site.propMesh.dispose();
        site.propMesh.material.dispose();
        site.label.sprite.material.map.dispose();
        site.label.sprite.material.dispose();
      }
      const b = site.building;
      b.underConstruction = false;
      b._reconShown = null;
      b.furnitureReveal = 1;
      this.crowd.releaseWorkers(site);
    }
    for (const site of this.queue) {
      const b = site.building;
      b.underConstruction = false;
      b._reconShown = null;
      b.furnitureReveal = 1;
    }
    this.sites.length = 0;
    this.queue.length = 0;
  }

  // Progress every active site by a number of game hours (debug / automated
  // checks); workers must still be live for time to advance normally.
  advanceHours(hours) {
    for (const s of this.sites) s.hours = clamp(s.hours + hours, 0, RECON_TOTAL_GAME_HOURS);
  }
}
