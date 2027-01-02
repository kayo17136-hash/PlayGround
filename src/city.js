import * as THREE from '../vendor/three.module.js';
import { WORLD, BUILDINGS } from './config.js';
import { clamp, damp, smoothstep, TAU, GeoBuilder } from './utils.js';
import { makeCityMapTexture, makeSignAtlas, makeGlowTexture } from './city_map.js';
import { NavGraph } from './nav.js';
import { buildProps } from './props.js';
import { initFurniture, setFurnitureState } from './furniture.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _e = new THREE.Euler();

const SUBS = {
  hospital: 'Saúde 24 horas', skyscraper: 'Centro Empresarial', apartment: 'Moradia', apartment2: 'Moradia',
  bank: 'Banco · Câmbio', police: 'Polícia · 190', fire: 'Emergência · 193', clinic: 'Clínica · Exames',
  dealership: 'Veículos · Toyota', pharmacy: 'Farmácia · 24h', restaurant: 'Culinária Japonesa', market: 'Mercado · Hortifrúti',
  bookshop: 'Livraria & Café', cafe: 'Café & Confeitaria', fashion: 'Moda & Acessórios', electronics: 'Tecnologia & Games',
  house: 'Residência',
};

const AWNING_TYPES = new Set(['restaurant', 'market', 'bookshop', 'cafe', 'fashion', 'electronics', 'pharmacy', 'dealership', 'bank', 'clinic', 'hospital']);

const GROUND_SLAB_TOP = 0.16;

// Block kinds that belong to building interiors. They are only drawn while the
// camera is within WORLD.interiorRange units of their building.
const INTERIOR_KINDS = new Set(['floor', 'stair', 'rail', 'inner']);

// Stairwell geometry shared by every building with more than one floor.
// Two 1.2 m flights sit side by side in a U around a 1.2 m mid-floor landing.
const STAIR = {
  flightW: 1.2,
  landingD: 1.2,
  landingThick: 0.18,
  tread: 0.26,
  maxRise: 0.2,
  headroom: 2.4,
  backGap: 0.16,
  groundTop: GROUND_SLAB_TOP,
  railCenter: 0.95,
  postH: 1.0,
  postW: 0.055,
  railW: 0.065,
  railColor: '#4d5769',
};

export class City {
  constructor(scene, renderer, camera) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.blocks = [];
    this.windows = [];
    this.lightRecs = [];
    this.buildings = [];
    this.circles = [];
    this.colorCache = new Map();
    this.debris = [];
    this.debrisActive = 0;
    this.onCollapse = null;
    this.onExplosion = null;
    this.onDebrisLand = null;
    this.stats = { blocks: 0, windows: 0, buildings: 0 };
    this.signParts = [];
    this.windowFar = new Uint8Array(BUILDINGS.length);
    this.rebar = [];
    this.cracks = [];
    this.rebarCursor = 0;
    this.crackCursor = 0;
    this.rebarMax = 160;
    this.crackMax = 140;
    this._lastCullT = 0;

    this.initTerrain();
    this.initAtlas();
    this.initBuildings();
    buildProps(this);
    this.finalizeInstances(scene);
    this.initDamageDetails(scene);
    this.initDoors(scene);
    // Scaled indoor furniture shares three instanced draws and is culled by
    // the same proximity range as the interior shell.
    initFurniture(this);
    this.interiorRange = WORLD.interiorRange;
    this.interiorRevealRange = WORLD.interiorRevealRange ?? WORLD.interiorRange;
    this.initDebris();
    this.initInteriorCulling();
    for (const b of this.buildings) {
      const dOut = this.localToWorld(b, 0, b.size / 2 + 0.75);
      const dW = this.localToWorld(b, 0, b.size / 2);
      b.doorOut = { x: dOut.x, z: dOut.z };
      b.doorWorld = { x: dW.x, z: dW.z };
    }
    this.nav = new NavGraph().build(this);
    this.stats = { blocks: this.blocks.length, windows: this.windows.length, buildings: this.buildings.length, furniture: this.furniture ? this.furniture.items.length : 0 };
    this._nightApplied = -1;
    this.updateSky(1, 0, true);
  }

  col(hex) {
    let c = this.colorCache.get(hex);
    if (!c) { c = new THREE.Color(hex); this.colorCache.set(hex, c); }
    return c;
  }

  // ---------------------------------------------------------------- terrain
  initTerrain() {
    const SEG = 56;
    this.terrainSeg = SEG;
    const N = SEG + 1;
    this.terrainN = N;
    this.heights = new Float32Array(N * N);
    this.baseHeights = new Float32Array(N * N);
    const pos = new Float32Array(N * N * 3);
    const uv = new Float32Array(N * N * 2);
    const idx = [];
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const i = iz * N + ix;
        const x = -70 + (ix / SEG) * 140;
        const z = -70 + (iz / SEG) * 140;
        pos[i * 3] = x; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = z;
        uv[i * 2] = (x + 70) / 140;
        uv[i * 2 + 1] = (70 - z) / 140;
      }
    }
    for (let iz = 0; iz < SEG; iz++) {
      for (let ix = 0; ix < SEG; ix++) {
        const a = iz * N + ix, b = a + 1, c = a + N, d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const aniso = Math.min(8, this.renderer?.capabilities?.getMaxAnisotropy?.() || 4);
    this.mapTex = makeCityMapTexture(aniso);
    const mat = new THREE.MeshLambertMaterial({ map: this.mapTex });
    this.terrain = new THREE.Mesh(g, mat);
    this.terrain.frustumCulled = false;
    this.terrain.renderOrder = -1;
    this.scene.add(this.terrain);

    // Block sides only: one vertical quad per side (two triangles), no horizontal
    // top/bottom faces, so nothing is coplanar with the terrain, roads or
    // sidewalks (which are painted on the terrain). A tiny strip texture keeps
    // the original two-tone rim/slab colours while avoiding stacked side panels.
    // Every wall ends exactly at the 140 x 140 footprint limit.
    const THICK = WORLD.thickness;
    const RIM_H = 5.2;
    const H = WORLD.half;
    const rows = Math.round((THICK + RIM_H) * 10);       // 302 rows
    const split = Math.round(THICK * 10);                // 25 m dark slab below, 5.2 m rim above
    const sidePixels = new Uint8Array(rows * 4);
    for (let i = 0; i < rows; i++) {
      const topBand = i >= split;
      sidePixels[i * 4] = topBand ? 105 : 46;
      sidePixels[i * 4 + 1] = topBand ? 114 : 52;
      sidePixels[i * 4 + 2] = topBand ? 134 : 72;
      sidePixels[i * 4 + 3] = 255;
    }
    const sideTex = new THREE.DataTexture(sidePixels, 1, rows, THREE.RGBAFormat);
    sideTex.colorSpace = THREE.SRGBColorSpace;
    sideTex.magFilter = THREE.NearestFilter;
    sideTex.minFilter = THREE.NearestFilter;
    sideTex.generateMipmaps = false;
    sideTex.needsUpdate = true;
    const sideGeo = new GeoBuilder(false);
    const y0 = -(RIM_H + THICK), y1 = 0;
    sideGeo.quad([-H, y0, H], [H, y0, H], [H, y1, H], [-H, y1, H], [0, 0, 1]);
    sideGeo.quad([H, y0, -H], [-H, y0, -H], [-H, y1, -H], [H, y1, -H], [0, 0, -1]);
    sideGeo.quad([H, y0, H], [H, y0, -H], [H, y1, -H], [H, y1, H], [1, 0, 0]);
    sideGeo.quad([-H, y0, -H], [-H, y0, H], [-H, y1, H], [-H, y1, -H], [-1, 0, 0]);
    const sideMat = new THREE.MeshLambertMaterial({ map: sideTex });
    const blockSides = new THREE.Mesh(sideGeo.build(), sideMat);
    blockSides.name = 'BlockSides';
    this.scene.add(blockSides);
    this.blockSides = blockSides;
    this.slab = blockSides; // backward-compatible alias
  }

  heightAt(x, z) {
    const SEG = this.terrainSeg, N = this.terrainN;
    const fx = clamp((x + 70) / 140, 0, 0.99999) * SEG;
    const fz = clamp((z + 70) / 140, 0, 0.99999) * SEG;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const h = this.heights;
    const h00 = h[iz * N + ix], h10 = h[iz * N + ix + 1];
    const h01 = h[(iz + 1) * N + ix], h11 = h[(iz + 1) * N + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  raiseTerrain(wx, wz, delta, radius = 6.2) {
    const SEG = this.terrainSeg, N = this.terrainN;
    const h = this.heights, pos = this.terrain.geometry.attributes.position;
    const arr = pos.array;
    let changed = false;
    const ix0 = Math.max(0, Math.floor((wx - radius + 70) / 140 * SEG));
    const ix1 = Math.min(SEG, Math.ceil((wx + radius + 70) / 140 * SEG));
    const iz0 = Math.max(0, Math.floor((wz - radius + 70) / 140 * SEG));
    const iz1 = Math.min(SEG, Math.ceil((wz + radius + 70) / 140 * SEG));
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const i = iz * N + ix;
        const vx = -70 + (ix / SEG) * 140, vz = -70 + (iz / SEG) * 140;
        const d = Math.hypot(vx - wx, vz - wz);
        if (d >= radius) continue;
        let w = 1 - d / radius;
        w = w * w * (3 - 2 * w);
        // keep the central plaza and outer rim protected
        const plazaGuard = smoothstep(16.6, 21.0, Math.hypot(vx, vz));
        const edgeGuard = Math.min(1, (69.8 - Math.abs(vx)) / 2.4) * Math.min(1, (69.8 - Math.abs(vz)) / 2.4);
        const factor = w * plazaGuard * clamp(edgeGuard, 0, 1);
        if (factor <= 0.0001) continue;
        const nh = clamp(h[i] + delta * factor, -4.6, 6.4);
        if (nh !== h[i]) { h[i] = nh; changed = true; }
      }
    }
    if (!changed) return false;
    for (let i = 0; i < N * N; i++) arr[i * 3 + 1] = h[i];
    pos.needsUpdate = true;
    this.terrain.geometry.computeVertexNormals();
    // Buildings whose base gets undermined or buried collapse.
    if (this.debrisMesh) {
      for (const b of this.buildings) {
        if (!b.active) continue;
        if (Math.abs(this.heightAt(b.x, b.z)) > 0.7) this.collapseBuilding(b, { reason: 'terrain' });
      }
    }
    return true;
  }

  resetTerrain() {
    this.heights.fill(0);
    const N = this.terrainN;
    const arr = this.terrain.geometry.attributes.position.array;
    for (let i = 0; i < N * N; i++) arr[i * 3 + 1] = 0;
    this.terrain.geometry.attributes.position.needsUpdate = true;
    this.terrain.geometry.computeVertexNormals();
  }

  // ---------------------------------------------------------------- helpers
  localToWorld(b, lx, lz) {
    const s = Math.sin(b.yaw), c = Math.cos(b.yaw);
    return { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c };
  }

  initAtlas() {
    const items = BUILDINGS.map(b => ({ text: b.name, sub: SUBS[b.type] || 'Tokyo', bg: b.signBg, fg: b.signFg, icon: b.icon }));
    this.plazaSignIndex = items.length;
    items.push({ text: 'PRAÇA DA AURORA', sub: 'Fundada em 1987 · Tóquio', bg: '#2c4a44', fg: '#f6e7b8', icon: '✦' });
    this.atlas = makeSignAtlas(items, Math.min(8, this.renderer?.capabilities?.getMaxAnisotropy?.() || 4));
    this.signMat = new THREE.MeshBasicMaterial({ map: this.atlas.texture, side: THREE.FrontSide, toneMapped: false });
    this.plazaSignMat = new THREE.MeshBasicMaterial({ map: this.atlas.texture, side: THREE.DoubleSide, toneMapped: false });
    this.plazaSign = { mesh: null, index: this.plazaSignIndex };
  }

  makeSignQuad(builder, cx, cy, z, w, h, atlasIndex) {
    const [u0, v0, u1, v1] = this.atlas.uvRect(atlasIndex);
    builder.quad([cx - w / 2, cy - h / 2, z], [cx + w / 2, cy - h / 2, z], [cx + w / 2, cy + h / 2, z], [cx - w / 2, cy + h / 2, z], [0, 0, 1], [1, 1, 1], [u0, v0, u1, v1]);
    // Thin back plate so the sign stays solid (and readable) from behind.
    this.makeSignQuadBack(builder, cx, cy, z - 0.03, w, h, atlasIndex);
  }

  makeSignQuadBack(builder, cx, cy, z, w, h, atlasIndex) {
    const [u0, v0, u1, v1] = this.atlas.uvRect(atlasIndex);
    builder.quad([cx + w / 2, cy - h / 2, z], [cx - w / 2, cy - h / 2, z], [cx - w / 2, cy + h / 2, z], [cx + w / 2, cy + h / 2, z], [0, 0, -1], [1, 1, 1], [u0, v0, u1, v1]);
  }

  // ---------------------------------------------------------------- buildings
  initBuildings() {
    this.atlasItems = BUILDINGS;
    BUILDINGS.forEach((spec, idx) => {
      const b = {
        ...spec, index: idx,
        blockIds: [], windowIds: [], lightIds: [],
        active: true, collapsed: false, removed: 0,
        colliders: [], matrix: new THREE.Matrix4(),
        cos: Math.cos(spec.yaw), sin: Math.sin(spec.yaw),
      };
      b.matrix.makeRotationY(b.yaw).setPosition(b.x, 0, b.z);
      b.H = b.groundH + (b.floors - 1) * b.upperH;
      const band = b.type === 'house' ? 0.85 : 1.15;
      b.doorH = b.groundH - band;
      b.t = 0.38;
      this.generateBuilding(b);
      this.buildings.push(b);
    });
  }

  addBlock(b, lx, ly, lz, sx, sy, sz, colorIn, kind = 'wall', rx = 0) {
    const color = typeof colorIn === 'string' ? this.col(colorIn) : colorIn;
    const quat = rx ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx) : new THREE.Quaternion();
    const local = new THREE.Matrix4().compose(new THREE.Vector3(lx, ly, lz), quat, new THREE.Vector3(sx, sy, sz));
    const baseMatrix = new THREE.Matrix4().multiplyMatrices(b.matrix, local);
    const world = new THREE.Vector3(lx, ly, lz).applyMatrix4(b.matrix);
    const id = this.blocks.length;
    const rec = {
      id, building: b.index, lp: new THREE.Vector3(lx, ly, lz), ls: new THREE.Vector3(sx, sy, sz),
      color, kind, alive: true, baseMatrix, world, soot: 0,
    };
    this.blocks.push(rec);
    b.blockIds.push(id);
    return id;
  }

  addFreeBlock(x, y, z, sx, sy, sz, colorIn, rotY = 0) {
    const color = typeof colorIn === 'string' ? this.col(colorIn) : colorIn;
    const baseMatrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(sx, sy, sz));
    const id = this.blocks.length;
    const rec = { id, building: -1, lp: new THREE.Vector3(x, y, z), ls: new THREE.Vector3(sx, sy, sz), color, kind: 'deco', alive: true, baseMatrix, world: new THREE.Vector3(x, y, z), soot: 0 };
    this.blocks.push(rec);
    return id;
  }

  addWallSpan(b, side, u0, u1, y0, y1, color, nu, ny, kind = 'wall') {
    const t = b.t, s = b.size, uw = u1 - u0, h = y1 - y0;
    if (uw < 0.08 || h < 0.08) return;
    nu = Math.max(1, Math.round(nu)); ny = Math.max(1, Math.round(ny));
    for (let iy = 0; iy < ny; iy++) {
      for (let iu = 0; iu < nu; iu++) {
        const a = u0 + (iu / nu) * uw, c = u0 + ((iu + 1) / nu) * uw;
        const ya = y0 + (iy / ny) * h, yc = y0 + ((iy + 1) / ny) * h;
        const uc = (a + c) / 2, yc2 = (ya + yc) / 2, W = c - a, H = yc - ya;
        if (side === 'front') this.addBlock(b, uc, yc2, s / 2 - t / 2, W, H, t, color, kind);
        else if (side === 'back') this.addBlock(b, uc, yc2, -s / 2 + t / 2, W, H, t, color, kind);
        else if (side === 'right') this.addBlock(b, s / 2 - t / 2, yc2, uc, t, H, W, color, kind);
        else this.addBlock(b, -s / 2 + t / 2, yc2, uc, t, H, W, color, kind);
      }
    }
  }

  addWindow(b, side, u, y, w, h, chance = 0.6, coolChance = 0.16) {
    const s = b.size;
    let lp, ls;
    if (side === 'front') { lp = [u, y, s / 2 + 0.05]; ls = [w, h, 0.14]; }
    else if (side === 'back') { lp = [u, y, -(s / 2 + 0.05)]; ls = [w, h, 0.14]; }
    else if (side === 'right') { lp = [s / 2 + 0.05, y, u]; ls = [0.14, h, w]; }
    else { lp = [-(s / 2 + 0.05), y, u]; ls = [0.14, h, w]; }
    const local = new THREE.Matrix4().compose(new THREE.Vector3(...lp), new THREE.Quaternion(), new THREE.Vector3(...ls));
    const baseMatrix = new THREE.Matrix4().multiplyMatrices(b.matrix, local);
    const world = new THREE.Vector3(...lp).applyMatrix4(b.matrix);
    const r = Math.abs(Math.sin((b.index + 1) * 12.9898 + u * 78.233 + y * 37.719 + side.length * 3.17) * 43758.5453) % 1;
    const cool = r > 1 - coolChance;
    const glass = this.col(b.win);
    const lit = this.col(cool ? '#d6ebff' : '#ffd485');
    const rec = { building: b.index, lp: new THREE.Vector3(...lp), ls: new THREE.Vector3(...ls), glass, lit, on: r < chance * 0.82 + 0.2, baseMatrix, world, hidden: false };
    const id = this.windows.length;
    this.windows.push(rec);
    b.windowIds.push(id);
  }

  addLight(b, lp, ls, colorHex) {
    const local = new THREE.Matrix4().compose(new THREE.Vector3(...lp), new THREE.Quaternion(), new THREE.Vector3(...ls));
    const baseMatrix = new THREE.Matrix4().multiplyMatrices(b.matrix, local);
    const rec = { building: b.index, color: this.col(colorHex), baseMatrix, hidden: false };
    const id = this.lightRecs.length;
    this.lightRecs.push(rec);
    b.lightIds.push(id);
  }

  // One U-shaped stairwell in the back-right inside corner. Both flights share
  // the same footprint on every storey: left flight climbs toward the back
  // wall to the mid-height landing, right flight returns to the upper floor.
  buildStairs(b, levels, innerMin, innerMax) {
    const floors = b.floors;
    if (floors <= 1) { b.stairwell = null; return; }
    const FW = STAIR.flightW, LD = STAIR.landingD, TREAD = STAIR.tread;
    const x1 = innerMax, x0 = x1 - FW * 2;
    const z0 = innerMin + STAIR.backGap;
    let maxHalf = 0;
    for (let k = 0; k < floors - 1; k++) {
      const baseY = k === 0 ? STAIR.groundTop : levels[k];
      maxHalf = Math.max(maxHalf, (levels[k + 1] - baseY) / 2);
    }
    const steps = Math.max(1, Math.ceil(maxHalf / STAIR.maxRise - 1e-6));
    const flightDepth = steps * TREAD;
    const zLand = z0 + LD;
    const z1 = zLand + flightDepth;
    const stairDepth = z1 - z0;
    const railCol = STAIR.railColor;
    const runs = [];
    const ramps = [];
    const addFlightRail = (xEdge, lowY, highY, lowAtZ1) => {
      const angle = Math.atan2(highY - lowY, flightDepth) * (lowAtZ1 ? 1 : -1);
      const length = Math.hypot(flightDepth, highY - lowY) + 0.04;
      const avgY = (lowY + highY) / 2;
      const zMid = (zLand + z1) / 2;
      this.addBlock(b, xEdge, avgY + STAIR.railCenter, zMid, STAIR.railW, STAIR.railW, length, railCol, 'rail', angle);
      for (const f of [0.06, 0.94]) {
        const z = lowAtZ1 ? z1 - f * flightDepth : zLand + f * flightDepth;
        const ySurf = lowY + f * (highY - lowY);
        const bottom = ySurf - 0.15, top = ySurf + STAIR.railCenter + 0.05;
        this.addBlock(b, xEdge, (bottom + top) / 2, z, STAIR.postW, top - bottom, STAIR.postW, railCol, 'rail');
      }
    };
    for (let k = 0; k < floors - 1; k++) {
      const baseY = k === 0 ? STAIR.groundTop : levels[k];
      const topY = levels[k + 1];
      const half = (topY - baseY) / 2;
      const midY = baseY + half;
      const rise = half / steps;
      const xL0 = x0, xL1 = x0 + FW, xR0 = xL1, xR1 = x1;
      // mid-height landing against the back wall
      this.addBlock(b, (x0 + x1) / 2, midY - STAIR.landingThick / 2, (z0 + zLand) / 2,
        x1 - x0, STAIR.landingThick, LD, b.floor, 'stair');
      // two side-by-side flights, each exactly half a storey high
      for (let i = 1; i <= steps; i++) {
        const top = baseY + rise * i;
        const zcL = z1 - (i - 0.5) * TREAD;
        this.addBlock(b, (xL0 + xL1) / 2, (baseY + top) / 2, zcL, FW, top - baseY, TREAD, b.inner, 'stair');
        const top2 = midY + rise * i;
        const zcR = zLand + (i - 0.5) * TREAD;
        this.addBlock(b, (xR0 + xR1) / 2, (midY + top2) / 2, zcR, FW, top2 - midY, TREAD, b.inner, 'stair');
      }
      // rails: both sides of both flights + outer landing edges
      const post = STAIR.postW / 2;
      addFlightRail(xL0 + post, baseY, midY, true);
      addFlightRail(xL1 - post, baseY, midY, true);
      addFlightRail(xR0 + post, midY, topY, false);
      addFlightRail(xR1 - post, midY, topY, false);
      for (const xEdge of [xL0 + post, xR1 - post]) {
        this.addBlock(b, xEdge, midY + STAIR.railCenter, (z0 + zLand) / 2, STAIR.railW, STAIR.railW, LD, railCol, 'rail');
        for (const zPost of [z0 + post, zLand - post]) {
          this.addBlock(b, xEdge, midY + STAIR.postH / 2, zPost, STAIR.postW, STAIR.postH, STAIR.postW, railCol, 'rail');
        }
      }
      const flightL = {
        side: 'left', index: 0, x0: xL0, x1: xL1, z0: zLand, z1, yLow: baseY, yHigh: midY,
        height: half, width: FW, steps, rise, tread: TREAD, lowAt: 'z1',
      };
      const flightR = {
        side: 'right', index: 1, x0: xR0, x1: xR1, z0: zLand, z1, yLow: midY, yHigh: topY,
        height: half, width: FW, steps, rise, tread: TREAD, lowAt: 'z0',
      };
      runs.push({
        floor: k, baseY, midY, topY, half, steps, rise, tread: TREAD,
        footprint: { x0, x1, z0, z1, width: FW * 2, depth: stairDepth },
        landing: { x0, x1, z0, z1: zLand, y: midY, thickness: STAIR.landingThick },
        flights: [flightL, flightR],
      });
      ramps.push(
        { kind: 'flight', side: 'left', run: k, x0: xL0, x1: xL1, z0: zLand, z1, yLow: baseY, yHigh: midY, lowAt: 'z1' },
        { kind: 'flight', side: 'right', run: k, x0: xR0, x1: xR1, z0: zLand, z1, yLow: midY, yHigh: topY, lowAt: 'z0' },
        { kind: 'landing', side: 'landing', run: k, x0, x1, z0, z1: zLand, yLow: midY, yHigh: midY, lowAt: null },
      );
    }
    // guards on every upper floor around the open well
    for (let k = 1; k < floors; k++) {
      const y = levels[k];
      const gx = x0 - 0.04;
      this.addBlock(b, gx, y + STAIR.railCenter, (z0 + z1) / 2, STAIR.railW, STAIR.railW, stairDepth, railCol, 'rail');
      for (const f of [0.03, 0.5, 0.97]) {
        this.addBlock(b, gx, y + STAIR.postH / 2, z0 + f * stairDepth, STAIR.postW, STAIR.postH, STAIR.postW, railCol, 'rail');
      }
      if (k === floors - 1) {
        // top storey has no further flight: guard the empty left-lane front edge
        const gz = z1 + 0.04;
        this.addBlock(b, x0 + FW / 2, y + STAIR.railCenter, gz, FW, STAIR.railW, STAIR.railW, railCol, 'rail');
        for (const px of [x0 + STAIR.postW / 2, x0 + FW - STAIR.postW / 2]) {
          this.addBlock(b, px, y + STAIR.postH / 2, gz, STAIR.postW, STAIR.postH, STAIR.postW, railCol, 'rail');
        }
      }
    }
    b.stairwell = {
      corner: 'back-right',
      flightWidth: FW,
      width: FW * 2,
      depth: stairDepth,
      landingDepth: LD,
      steps,
      maxRise: STAIR.maxRise,
      requiredHeadroom: STAIR.headroom,
      minHeadroom: b.H - levels[floors - 1],
      footprint: { x0, x1, z0, z1, width: FW * 2, depth: stairDepth },
      landingZ: zLand,
      flightZ0: zLand,
      flightZ1: z1,
      runs,
      ramps,
    };
    b.ramps = ramps;
    b.stairs = b.stairwell;
  }

  generateBuilding(b) {
    const s = b.size, t = b.t, floors = b.floors, gH = b.groundH, uH = b.upperH, H = b.H;
    const levels = [];
    for (let k = 0; k < floors; k++) levels.push(k === 0 ? 0 : gH + (k - 1) * uH);
    levels.push(H);
    b.levels = levels;
    const base = b.base, accent = b.accent, trim = b.trim, roof = b.roof;
    const doorW = b.doorW, doorH = b.doorH;

    // ---- exterior walls
    for (let k = 0; k < floors; k++) {
      const y0 = levels[k], y1 = levels[k + 1], fh = y1 - y0;
      const ny = (k === 0 || floors <= 3) ? (fh > 2.4 ? 2 : 1) : 1;
      if (k === 0) {
        this.addWallSpan(b, 'front', -s / 2, -doorW / 2, y0, y1, base, 1, 2);
        this.addWallSpan(b, 'front', doorW / 2, s / 2, y0, y1, base, 1, 2);
        this.addWallSpan(b, 'front', -doorW / 2, doorW / 2, doorH, y1, base, 1, 1, 'lintel');
      } else {
        this.addWallSpan(b, 'front', -s / 2, s / 2, y0, y1, base, 2, ny);
      }
      this.addWallSpan(b, 'back', -s / 2, s / 2, y0, y1, base, 2, ny);
      this.addWallSpan(b, 'left', -s / 2, s / 2, y0, y1, base, 2, ny);
      this.addWallSpan(b, 'right', -s / 2, s / 2, y0, y1, base, 2, ny);
      // corner pilasters
      const pilCol = b.type === 'skyscraper' ? accent : trim;
      const px = s / 2 - 0.04;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        this.addBlock(b, sx * px, (y0 + y1) / 2, sz * px, 0.36, fh - 0.02, 0.36, pilCol, 'trim');
      }
    }
    // subtle vertical colour variation bands on the facade (skyscraper neon edges)
    if (b.type === 'skyscraper') {
      for (let k = 2; k < floors; k += 3) {
        const y = levels[k];
        this.addBlock(b, 0, y, s / 2 + 0.03, s + 0.16, 0.14, 0.12, accent, 'trim');
        this.addBlock(b, 0, y, -s / 2 - 0.03, s + 0.16, 0.14, 0.12, accent, 'trim');
        this.addBlock(b, s / 2 + 0.03, y, 0, 0.12, 0.14, s + 0.16, accent, 'trim');
        this.addBlock(b, -s / 2 - 0.03, y, 0, 0.12, 0.14, s + 0.16, accent, 'trim');
      }
    }

    // ---- plinth + base trims
    const darkBase = new THREE.Color(base).multiplyScalar(0.72);
    this.addBlock(b, -(s + doorW) / 4, 0.24, s / 2 + 0.035, (s - doorW) / 2, 0.48, 0.11, darkBase, 'trim');
    this.addBlock(b, (s + doorW) / 4, 0.24, s / 2 + 0.035, (s - doorW) / 2, 0.48, 0.11, darkBase, 'trim');
    this.addBlock(b, 0, 0.24, -s / 2 - 0.035, s, 0.48, 0.11, darkBase, 'trim');
    this.addBlock(b, -s / 2 - 0.035, 0.24, 0, 0.11, 0.48, s, darkBase, 'trim');
    this.addBlock(b, s / 2 + 0.035, 0.24, 0, 0.11, 0.48, s, darkBase, 'trim');

    // door frame
    for (const sx of [-1, 1]) this.addBlock(b, sx * (doorW / 2 + 0.09), doorH / 2, s / 2 + 0.045, 0.22, doorH, 0.18, accent, 'trim');
    this.addBlock(b, 0, doorH - 0.07, s / 2 + 0.06, doorW + 0.44, 0.14, 0.22, accent, 'trim');

    // belt course at ground-floor line
    this.addBlock(b, 0, gH, s / 2 + 0.055, s + 0.2, 0.15, 0.14, trim, 'trim');
    this.addBlock(b, 0, gH, -s / 2 - 0.055, s + 0.2, 0.15, 0.14, trim, 'trim');
    this.addBlock(b, s / 2 + 0.055, gH, 0, 0.14, 0.15, s + 0.2, trim, 'trim');
    this.addBlock(b, -s / 2 - 0.055, gH, 0, 0.14, 0.15, s + 0.2, trim, 'trim');

    // awning
    if (AWNING_TYPES.has(b.type)) {
      this.addBlock(b, 0, doorH + 0.04, s / 2 + 0.58, doorW + 1.1, 0.13, 1.2, accent, 'trim');
      this.addBlock(b, -(doorW / 2 + 0.5), doorH - 0.2, s / 2 + 1.1, 0.1, 0.5, 0.1, trim, 'detail');
      this.addBlock(b, (doorW / 2 + 0.5), doorH - 0.2, s / 2 + 1.1, 0.1, 0.5, 0.1, trim, 'detail');
    }

    // ---- interior
    const innerMin = -(s / 2 - t), innerMax = s / 2 - t, innerW = innerMax - innerMin;
    this.addBlock(b, 0, GROUND_SLAB_TOP / 2, 0, innerW, GROUND_SLAB_TOP, innerW, b.floor, 'floor');
    this.buildStairs(b, levels, innerMin, innerMax);
    for (let k = 1; k < floors; k++) {
      const by = levels[k] - 0.1;
      const fp = b.stairwell.footprint;
      // slab left of the stair opening
      const wA = fp.x0 - innerMin;
      this.addBlock(b, (innerMin + fp.x0) / 2, by, (innerMin + innerMax) / 2, wA, 0.2, innerW, b.floor, 'floor');
      // slab in front of the stair opening
      const dA = innerMax - fp.z1;
      if (dA > 0.01) this.addBlock(b, (fp.x0 + innerMax) / 2, by, (fp.z1 + innerMax) / 2, fp.x1 - fp.x0, 0.2, dA, b.floor, 'floor');
      // narrow strip behind the landing up to the back wall
      const dB = fp.z0 - innerMin;
      if (dB > 0.01) this.addBlock(b, (fp.x0 + innerMax) / 2, by, (innerMin + fp.z0) / 2, fp.x1 - fp.x0, 0.2, dB, b.floor, 'floor');
    }
    // accent walls + ceiling lights
    for (let k = 0; k < floors; k++) {
      const y0 = levels[k], y1 = levels[k + 1];
      this.addBlock(b, 0, (y0 + y1) / 2 + 0.1, innerMin + 0.05, innerW - 1.1, (y1 - y0) - 0.95, 0.08, b.inner, 'inner');
      this.addLight(b, [0, y1 - 0.14, 0.55], [1.7, 0.08, 0.55], '#ffe2ab');
      if (floors > 3 && k % 2 === 0) this.addLight(b, [0, y1 - 0.14, -innerW * 0.25], [1.2, 0.08, 0.45], '#ffe2ab');
    }

    // ---- windows
    this.addWindows(b, levels, innerMin, innerMax);

    // ---- roof
    const roofTop = H + 0.42;
    this.addBlock(b, 0, H + 0.21, 0, s + 0.5, 0.42, s + 0.5, roof, 'roof');
    const parapetCol = b.type === 'skyscraper' ? accent : trim;
    this.addBlock(b, 0, roofTop + 0.2, s / 2 - 0.02, s + 0.44, 0.4, 0.24, parapetCol, 'detail');
    this.addBlock(b, 0, roofTop + 0.2, -s / 2 + 0.02, s + 0.44, 0.4, 0.24, parapetCol, 'detail');
    this.addBlock(b, s / 2 - 0.02, roofTop + 0.2, 0, 0.24, 0.4, s + 0.44, parapetCol, 'detail');
    this.addBlock(b, -s / 2 + 0.02, roofTop + 0.2, 0, 0.24, 0.4, s + 0.44, parapetCol, 'detail');
    b.roofTop = roofTop;

    if (b.type === 'skyscraper') {
      this.addBlock(b, 0, roofTop + 0.55, 0, s * 0.52, 0.7, s * 0.52, b.base, 'detail');
      this.addBlock(b, 0, roofTop + 0.95, 0, s * 0.34, 0.25, s * 0.34, accent, 'detail');
      this.addBlock(b, 0, roofTop + 3.0, 0, 0.28, 4.4, 0.28, trim, 'detail');
      this.addBlock(b, 0, roofTop + 5.4, 0, 0.62, 0.62, 0.62, accent, 'detail');
    } else if (b.type === 'apartment' || b.type === 'apartment2') {
      this.addBlock(b, s * 0.16, roofTop + 1.1, -s * 0.12, 1.9, 2.0, 1.9, '#d7dde7', 'detail');
      this.addBlock(b, s * 0.16, roofTop + 0.25, -s * 0.12, 2.2, 0.5, 2.2, '#7d8797', 'detail');
      this.addBlock(b, -s * 0.2, roofTop + 0.55, s * 0.12, 1.5, 0.9, 1.1, '#aeb6c4', 'detail');
    } else {
      this.addBlock(b, s * 0.2, roofTop + 0.45, -s * 0.18, 1.5, 0.85, 1.0, '#aeb6c2', 'detail');
      if (b.floors >= 3) this.addBlock(b, -s * 0.22, roofTop + 0.4, s * 0.13, 1.0, 0.75, 1.0, '#98a2b2', 'detail');
      if (b.type === 'house') this.addBlock(b, -s * 0.16, roofTop + 0.48, -s * 0.14, 1.05, 0.9, 1.2, b.accent, 'detail');
    }

    // ---- signs (one mesh per building: ground sign + optional rooftop billboard)
    const signGeo = new GeoBuilder(false);
    const groundW = b.type === 'house' ? 2.85 : (b.type === 'skyscraper' ? 5.2 : 4.65);
    const groundH = Math.min(groundW / 4, gH - doorH - 0.03);
    const groundCY = doorH + (gH - doorH) / 2 + 0.01;
    this.makeSignQuad(signGeo, 0, groundCY, s / 2 + 0.15, groundW, groundH, b.index);
    b.signY = groundCY;
    if (b.billboard) {
      const bw = Math.min(s * 0.9, b.type === 'skyscraper' ? 9.8 : 8.6), bh = bw / 4;
      const yBottom = H + 1.5, yTop = yBottom + bh, cy = (yBottom + yTop) / 2;
      this.makeSignQuad(signGeo, 0, cy, s / 2 + 0.08, bw, bh, b.index);
      b.billboardBox = { bw, bh, yBottom, yTop };
      for (const px of [-bw * 0.32, bw * 0.32]) {
        this.addBlock(b, px, (roofTop + yTop) / 2, s / 2 - 0.3, 0.2, yTop - roofTop, 0.2, '#252c3c', 'detail');
      }
      this.addBlock(b, 0, yBottom - 0.08, s / 2 - 0.03, bw + 0.2, 0.16, 0.16, '#252c3c', 'detail');
      // Back-facing twin so the rooftop billboard reads from both sides of the block.
      this.makeSignQuadBack(signGeo, 0, cy, -(s / 2 + 0.08), bw, bh, b.index);
      for (const px of [-bw * 0.32, bw * 0.32]) {
        this.addBlock(b, px, (roofTop + yTop) / 2, -(s / 2 - 0.3), 0.2, yTop - roofTop, 0.2, '#252c3c', 'detail');
      }
      this.addBlock(b, 0, yBottom - 0.08, -(s / 2 - 0.03), bw + 0.2, 0.16, 0.16, '#252c3c', 'detail');
    }
    if (b.type === 'hospital') {
      // glowing rooftop cross made of blocks
      this.addBlock(b, -s * 0.27, roofTop + 1.0, s * 0.12, 0.42, 1.8, 0.25, '#f24b4b', 'detail');
      this.addBlock(b, -s * 0.27, roofTop + 1.0, s * 0.12, 1.5, 0.42, 0.25, '#f24b4b', 'detail');
    }
    const signGeometry = signGeo.build();
    // Bake the building transform so every sign/plaque can share one material
    // and one merged draw call (still tracked per building for collapse/rebuild).
    signGeometry.applyMatrix4(b.matrix);
    this.signParts.push({ geo: signGeometry, building: b });

    // ---- wall colliders (door stays open)
    b.colliders = [
      { x: -(s + doorW) / 4, z: s / 2 - t / 2, hx: (s - doorW) / 4, hz: t / 2 },
      { x: (s + doorW) / 4, z: s / 2 - t / 2, hx: (s - doorW) / 4, hz: t / 2 },
      { x: 0, z: -s / 2 + t / 2, hx: s / 2, hz: t / 2 },
      { x: -s / 2 + t / 2, z: 0, hx: t / 2, hz: s / 2 },
      { x: s / 2 - t / 2, z: 0, hx: t / 2, hz: s / 2 },
    ];
    b.totalBlocks = b.blockIds.length;
    b.workSlots = this.makeWorkSlots(b);
  }

  addWindows(b, levels, innerMin, innerMax) {
    const s = b.size, floors = b.floors, style = b.winStyle;
    const chance = (b.type === 'house' || b.type === 'apartment' || b.type === 'apartment2') ? 0.62 : 0.68;
    const cool = (b.type === 'hospital' || b.type === 'clinic' || b.type === 'bank' || b.type === 'skyscraper') ? 0.55 : 0.1;
    if (style === 'ribbon') {
      for (let k = 0; k < floors; k++) {
        const y0 = levels[k], y1 = levels[k + 1];
        const h = k === 0 ? 2.0 : 1.6;
        const cy = y0 + (k === 0 ? 1.72 : (y1 - y0) * 0.55);
        const sw = s * 0.34, uc = s * 0.25;
        for (const side of ['front', 'back', 'left', 'right']) {
          if (k === 0 && side === 'front') continue;
          for (const sg of [-1, 1]) this.addWindow(b, side, sg * uc, cy, sw, h, chance + 0.08, cool);
        }
        if (k === 0) {
          const wW = s / 2 - b.doorW / 2 - 0.95;
          if (wW > 0.6) for (const sg of [-1, 1]) this.addWindow(b, 'front', sg * (b.doorW / 2 + 0.45 + wW / 2), 1.8, wW, 2.2, 0.85, 0.65);
        }
      }
      return;
    }
    if (style === 'storefront') {
      for (let k = 0; k < floors; k++) {
        const y0 = levels[k], y1 = levels[k + 1], fh = y1 - y0;
        const upper = k > 0;
        const nFB = upper ? 3 : 2, nSide = 2;
        const usableW = s - 2.1, usableS = s - 2.2;
        for (const side of ['front', 'back']) {
          if (k === 0 && side === 'front') continue;
          for (let i = 0; i < nFB; i++) {
            const u = -usableW / 2 + (i + 0.5) * usableW / nFB;
            if (k === 0) this.addWindow(b, side, u, 1.78, 1.3, Math.min(1.85, fh - 1.8), chance, cool);
            else this.addWindow(b, side, u, y0 + fh * 0.55, 1.3, 1.45, chance, cool);
          }
        }
        for (const side of ['left', 'right']) {
          for (let i = 0; i < nSide; i++) {
            const u = -usableS / 2 + (i + 0.5) * usableS / nSide;
            if (k === 0) this.addWindow(b, side, u, 1.78, 1.35, Math.min(1.85, fh - 1.8), chance, cool);
            else this.addWindow(b, side, u, y0 + fh * 0.55, 1.3, 1.45, chance, cool);
          }
        }
        if (k === 0) {
          const avail = s / 2 - b.doorW / 2 - 0.6;
          if (avail > 0.75) {
            const h = Math.min(fh - 1.9, 2.0);
            for (const sg of [-1, 1]) this.addWindow(b, 'front', sg * (b.doorW / 2 + 0.35 + avail / 2), 0.62 + h / 2, avail, h, 0.92, 0.35);
          }
        }
      }
      return;
    }
    if (style === 'house') {
      for (let k = 0; k < floors; k++) {
        const y0 = levels[k], y1 = levels[k + 1], fh = y1 - y0;
        const cy = y0 + (k === 0 ? 1.52 : fh * 0.53);
        // front
        for (const sg of [-1, 1]) {
          const u = sg * s * 0.28;
          if (k === 0 && Math.abs(u) < b.doorW / 2 + 0.72) continue;
          this.addWindow(b, 'front', u, cy, 1.02, 1.15, chance, cool);
        }
        // back
        for (const sg of [-1, 1]) this.addWindow(b, 'back', sg * s * 0.24, cy, 1.05, 1.15, chance, cool);
        // sides
        for (const side of ['left', 'right']) {
          this.addWindow(b, side, s * 0.13, cy, 1.05, 1.15, chance, cool);
          if (k > 0) this.addWindow(b, side, -s * 0.16, cy, 0.95, 1.1, chance, cool);
        }
      }
      return;
    }
    // grid (hospital, apartments, bank, police, clinic, etc.)
    const big = s >= 12.2;
    for (let k = 0; k < floors; k++) {
      const y0 = levels[k], y1 = levels[k + 1], fh = y1 - y0;
      const wW = b.type === 'hospital' ? 1.32 : 1.12, wH = k === 0 ? 1.4 : 1.55;
      const cy = y0 + (k === 0 ? 1.82 : fh * 0.55);
      const nFB = big ? 4 : 3, nSide = big ? 3 : 2;
      const usableW = s - 2.15, usableS = s - 2.2;
      for (const side of ['front', 'back']) {
        for (let i = 0; i < nFB; i++) {
          const u = -usableW / 2 + (i + 0.5) * usableW / nFB;
          if (k === 0 && side === 'front' && Math.abs(u) < b.doorW / 2 + wW / 2 + 0.35) continue;
          this.addWindow(b, side, u, cy, wW, wH, chance, cool);
        }
      }
      for (const side of ['left', 'right']) {
        for (let i = 0; i < nSide; i++) {
          const u = -usableS / 2 + (i + 0.5) * usableS / nSide;
          this.addWindow(b, side, u, cy, wW, wH, chance, cool);
        }
      }
    }
  }

  // Interior standing positions for workers and for the player walking through doors.
  makeWorkSlots(b) {
    const s = b.size, t = b.t, innerMin = -(s / 2 - t) + 0.8, innerMax = s / 2 - t - 0.8;
    const slots = [];
    // rows in front area, avoiding the staircase in the back-right corner
    const colsFB = Math.max(2, Math.floor((innerMax - innerMin) / 1.55));
    const rows = Math.max(2, Math.min(3, Math.floor((s - 4.4) / 1.6)));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < colsFB; c++) {
        if (r === 0 && c >= colsFB - 2) continue; // stair corner
        const x = innerMin + (c + 0.5) * (innerMax - innerMin) / colsFB;
        const z = innerMax - 1.1 - r * 1.55;
        if (z < innerMin + 0.9) continue;
        slots.push({ lx: x, lz: z, yaw: Math.atan2(-x, -z) });
      }
    }
    if (!slots.length) slots.push({ lx: 0, lz: 0.5, yaw: 0 });
    return slots;
  }

  finalizeSigns(scene) {
    const parts = this.signParts;
    let total = 0;
    for (const part of parts) {
      let g = part.geo;
      if (g.index) { const ng = g.toNonIndexed(); g.dispose(); g = ng; part.geo = g; }
      total += g.attributes.position.count;
    }
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    let offset = 0;
    for (const part of parts) {
      const g = part.geo;
      const count = g.attributes.position.count;
      const p = g.attributes.position.array;
      pos.set(p, offset * 3);
      nor.set(g.attributes.normal.array, offset * 3);
      uv.set(g.attributes.uv.array, offset * 2);
      if (part.building) {
        const b = part.building;
        b.signRange = { start: offset, count };
        b.signPositions = p.slice();
        b.signVisible = true;
      }
      offset += count;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    this.signMesh = new THREE.Mesh(geo, this.signMat);
    this.signMesh.name = 'BuildingSigns';
    this.signMesh.frustumCulled = false;
    this.signMesh.renderOrder = 1;
    scene.add(this.signMesh);
    this.signParts = [];
  }

  setSignVisible(b, visible) {
    if (!this.signMesh || !b.signRange || b.signVisible === visible) return;
    b.signVisible = visible;
    const attr = this.signMesh.geometry.attributes.position;
    const arr = attr.array;
    const start = b.signRange.start * 3;
    const end = (b.signRange.start + b.signRange.count) * 3;
    if (visible) arr.set(b.signPositions, start);
    else arr.fill(0, start, end);
    attr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- instances
  finalizeInstances(scene) {
    this.finalizeSigns(scene);

    const blockGeo = new THREE.BoxGeometry(1, 1, 1);
    const blockMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.blockMesh = new THREE.InstancedMesh(blockGeo, blockMat, this.blocks.length);
    this.blockMesh.frustumCulled = false;
    this.blocks.forEach((rec, i) => {
      this.blockMesh.setMatrixAt(i, rec.baseMatrix);
      this.blockMesh.setColorAt(i, rec.color);
    });
    this.blockMesh.instanceMatrix.needsUpdate = true;
    if (this.blockMesh.instanceColor) this.blockMesh.instanceColor.needsUpdate = true;
    scene.add(this.blockMesh);

    const winMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.windowMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), winMat, this.windows.length);
    this.windowMesh.frustumCulled = false;
    this.windows.forEach((rec, i) => {
      this.windowMesh.setMatrixAt(i, rec.baseMatrix);
      this.windowMesh.setColorAt(i, rec.glass);
    });
    this.windowMesh.instanceMatrix.needsUpdate = true;
    if (this.windowMesh.instanceColor) this.windowMesh.instanceColor.needsUpdate = true;
    scene.add(this.windowMesh);

    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.lightMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lightMat, this.lightRecs.length);
    this.lightMesh.frustumCulled = false;
    this.lightRecs.forEach((rec, i) => {
      this.lightMesh.setMatrixAt(i, rec.baseMatrix);
      this.lightMesh.setColorAt(i, rec.color);
    });
    this.lightMesh.instanceMatrix.needsUpdate = true;
    if (this.lightMesh.instanceColor) this.lightMesh.instanceColor.needsUpdate = true;
    scene.add(this.lightMesh);
  }

  // -------------------------------------------------------------- doors
  // Closed door leaves conceal the open doorway while the camera is far away;
  // they swing inward as the building reveals its interior at 18 units.
  initDoors(scene) {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.doorMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, this.buildings.length);
    this.doorMesh.frustumCulled = false;
    this.doorMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.buildings.forEach((b, i) => {
      this.doorMesh.setMatrixAt(i, ZERO);
      _c.set(b.accent).multiplyScalar(0.72);
      this.doorMesh.setColorAt(i, _c);
    });
    this.doorMesh.instanceMatrix.needsUpdate = true;
    if (this.doorMesh.instanceColor) this.doorMesh.instanceColor.needsUpdate = true;
    scene.add(this.doorMesh);
  }

  _doorMatrix(b, angle, out) {
    const w = Math.max(0.4, b.doorW - 0.14);
    const h = Math.max(0.5, b.doorH - 0.05);
    const hx = -b.doorW / 2 + 0.07;
    const hz = b.size / 2 - 0.12;
    _q.setFromEuler(new THREE.Euler(0, angle, 0));
    _v.set(hx + Math.cos(angle) * w * 0.5, h * 0.5 + 0.02, hz - Math.sin(angle) * w * 0.5);
    _m.compose(_v, _q, new THREE.Vector3(w, h, 0.12));
    out.multiplyMatrices(b.matrix, _m);
    return out;
  }

  _setDoor(b, angle) {
    if (!this.doorMesh) return false;
    const g = this.interiorGroups && this.interiorGroups[b.index];
    if (!b.active || b.underConstruction) {
      if (g && g.doorShown === false) return false;
      if (g) g.doorShown = false;
      this.doorMesh.setMatrixAt(b.index, ZERO);
      return true;
    }
    if (g && g.doorShown === true) return false;
    if (g) g.doorShown = true;
    this._doorMatrix(b, angle, _m);
    this.doorMesh.setMatrixAt(b.index, _m);
    return true;
  }

  // ------------------------------------------------------ damage details
  initDamageDetails(scene) {
    // Bent rebar rods (pooled torus arcs) and facade cracks on damaged blocks.
    const rebarGeo = new THREE.TorusGeometry(0.34, 0.032, 4, 7, Math.PI * 0.88);
    const rebarMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.rebarMesh = new THREE.InstancedMesh(rebarGeo, rebarMat, this.rebarMax);
    this.rebarMesh.frustumCulled = false;
    this.rebarMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rebar.length = 0;
    for (let i = 0; i < this.rebarMax; i++) {
      this.rebar.push({ active: false, building: -1 });
      this.rebarMesh.setMatrixAt(i, ZERO);
      this.rebarMesh.setColorAt(i, _c.set(0x6b4433));
    }
    this.rebarMesh.instanceMatrix.needsUpdate = true;
    if (this.rebarMesh.instanceColor) this.rebarMesh.instanceColor.needsUpdate = true;
    scene.add(this.rebarMesh);

    const crackGeo = new THREE.BoxGeometry(0.06, 1, 0.045);
    const crackMat = new THREE.MeshBasicMaterial({ color: 0x17120f, toneMapped: false });
    this.crackMesh = new THREE.InstancedMesh(crackGeo, crackMat, this.crackMax);
    this.crackMesh.frustumCulled = false;
    this.crackMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cracks.length = 0;
    for (let i = 0; i < this.crackMax; i++) {
      this.cracks.push({ active: false, building: -1 });
      this.crackMesh.setMatrixAt(i, ZERO);
    }
    this.crackMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.crackMesh);
  }

  _applyBlockTint(rec) {
    if (!this.blockMesh || rec.id == null) return;
    _c.copy(rec.color);
    const soot = clamp(rec.soot || 0, 0, 1);
    if (soot > 0) _c.multiplyScalar(1 - soot * 0.62);
    this.blockMesh.setColorAt(rec.id, _c);
  }

  spawnRebar(bIndex, x, y, z, scaleLen = 1) {
    const idx = this.rebarCursor;
    this.rebarCursor = (this.rebarCursor + 1) % this.rebarMax;
    const rec = this.rebar[idx];
    rec.active = true; rec.building = bIndex;
    _e.set((Math.random() - 0.5) * 2.4, Math.random() * TAU, (Math.random() - 0.5) * 2.4);
    _q.setFromEuler(_e);
    const len = clamp(scaleLen * (0.45 + Math.random() * 0.65), 0.28, 1.25);
    _v.set(x, y, z);
    _s.set(len * (0.7 + Math.random() * 0.35), len, len * (0.7 + Math.random() * 0.35));
    _m.compose(_v, _q, _s);
    this.rebarMesh.setMatrixAt(idx, _m);
    _c.setHex(Math.random() < 0.5 ? 0x6b4433 : 0x80523b);
    this.rebarMesh.setColorAt(idx, _c);
    if (this.rebarMesh.instanceColor) this.rebarMesh.instanceColor.needsUpdate = true;
    this.rebarMesh.instanceMatrix.needsUpdate = true;
  }

  spawnCrackOnBlock(b, rec, blast) {
    const s = b.size, t = b.t;
    const lp = rec.lp, ls = rec.ls;
    let nx = 0, nz = 0;
    const sideX = Math.abs(Math.abs(lp.x) - (s / 2 - t / 2)) < 0.35;
    const sideZ = Math.abs(Math.abs(lp.z) - (s / 2 - t / 2)) < 0.35;
    if (sideX && (!sideZ || Math.abs(lp.x) > Math.abs(lp.z))) nx = Math.sign(lp.x) || 1;
    else if (sideZ) nz = Math.sign(lp.z) || 1;
    else return false;
    // Pick the face closest to the blast.
    if (nx) nx = Math.sign((blast.x - rec.world.x) * b.cos - (blast.z - rec.world.z) * b.sin) || nx;
    else nz = Math.sign((blast.x - rec.world.x) * b.sin + (blast.z - rec.world.z) * b.cos) || nz;
    const lx = lp.x + nx * (ls.x * 0.5 + 0.03);
    const lz = lp.z + nz * (ls.z * 0.5 + 0.03);
    const ly = lp.y + (Math.random() - 0.5) * ls.y * 0.55;
    _v.set(lx, ly, lz).applyMatrix4(b.matrix);
    const tilt = (Math.random() - 0.5) * 0.9;
    _q.setFromEuler(new THREE.Euler(0, b.yaw + (nx ? Math.PI / 2 : 0), tilt, 'YXZ'));
    _s.set(0.65 + Math.random() * 0.55, clamp(ls.y * (0.45 + Math.random() * 0.55), 0.4, 1.8), 1);
    _m.compose(_v, _q, _s);
    const idx = this.crackCursor;
    this.crackCursor = (this.crackCursor + 1) % this.crackMax;
    this.cracks[idx].active = true;
    this.cracks[idx].building = b.index;
    this.crackMesh.setMatrixAt(idx, _m);
    this.crackMesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  clearDamageDetailsForBuilding(bIndex) {
    let rd = false, cd = false;
    for (let i = 0; i < this.rebar.length; i++) {
      if (!this.rebar[i].active || this.rebar[i].building !== bIndex) continue;
      this.rebar[i].active = false; this.rebar[i].building = -1;
      this.rebarMesh.setMatrixAt(i, ZERO); rd = true;
    }
    for (let i = 0; i < this.cracks.length; i++) {
      if (!this.cracks[i].active || this.cracks[i].building !== bIndex) continue;
      this.cracks[i].active = false; this.cracks[i].building = -1;
      this.crackMesh.setMatrixAt(i, ZERO); cd = true;
    }
    if (rd) this.rebarMesh.instanceMatrix.needsUpdate = true;
    if (cd) this.crackMesh.instanceMatrix.needsUpdate = true;
  }

  clearAllDamageDetails() {
    for (let i = 0; i < this.rebar.length; i++) {
      this.rebar[i].active = false; this.rebar[i].building = -1;
      this.rebarMesh.setMatrixAt(i, ZERO);
    }
    for (let i = 0; i < this.cracks.length; i++) {
      this.cracks[i].active = false; this.cracks[i].building = -1;
      this.crackMesh.setMatrixAt(i, ZERO);
    }
    this.rebarMesh.instanceMatrix.needsUpdate = true;
    this.crackMesh.instanceMatrix.needsUpdate = true;
  }

  resetDamageForBuilding(b) {
    for (const id of b.blockIds) {
      const rec = this.blocks[id];
      if (rec.soot) { rec.soot = 0; this._applyBlockTint(rec); }
    }
    if (this.blockMesh && this.blockMesh.instanceColor) this.blockMesh.instanceColor.needsUpdate = true;
    this.clearDamageDetailsForBuilding(b.index);
    b.damage = 0;
  }

  // ------------------------------------------------------- interior culling
  // Interior geometry (slabs, stairs, rails, inner walls, ceiling lights) is
  // grouped per building and skipped entirely beyond WORLD.interiorRange.
  initInteriorCulling() {
    this.interiorRange = WORLD.interiorRange;
    this.interiorRevealRange = WORLD.interiorRevealRange ?? WORLD.interiorRange;
    this.interiorGroups = this.buildings.map(b => ({
      b,
      blocks: b.blockIds.filter(id => INTERIOR_KINDS.has(this.blocks[id].kind)),
      lights: b.lightIds.slice(),
      hidden: null,
      doorOpen: 0,
      doorTarget: 0,
      doorShown: null,
      doorDirty: false,
      doorMatSet: false,
      windowsDim: null,
    }));
    this.updateInteriorCulling(this.camera ? this.camera.position : null, 1);
  }

  invalidateInteriorCulling() {
    if (!this.interiorGroups) return;
    for (const g of this.interiorGroups) {
      g.hidden = null;
      g.prevHidden = null;
      g.doorTarget = null;
      g.doorShown = null;
      g.doorDirty = true;
      g.windowsDim = null;
    }
  }

  _applyWindowColor(wid) {
    const w = this.windows[wid];
    const night = this._night || 0;
    const litF = smoothstep(0.22, 0.72, night);
    const t = litF * (w.on ? 1 : 0.02);
    _c.copy(w.glass).lerp(w.lit, t);
    if (litF > 0 && !w.on) _c.multiplyScalar(1 - litF * 0.35);
    // Far windows read as dark unlit glass so interiors stay concealed.
    if (this.windowFar[w.building]) _c.multiplyScalar(0.38);
    this.windowMesh.setColorAt(wid, _c);
  }

  updateInteriorCulling(camPos, forceDt = 0) {
    if (!this.interiorGroups || !camPos) return;
    const hideR = this.interiorRange;
    const revealR = this.interiorRevealRange;
    const hide2 = hideR * hideR, reveal2 = revealR * revealR;
    const now = (typeof performance !== 'undefined' ? performance.now() : 0);
    const dt = forceDt || (this._lastCullT ? Math.min(0.12, Math.max(0, (now - this._lastCullT) / 1000)) : 0.016);
    this._lastCullT = now;
    let blocksDirty = false, lightsDirty = false, doorsDirty = false, winDirty = false;
    for (const g of this.interiorGroups) {
      const b = g.b;
      // Buildings being rebuilt are driven by the reconstruction stage visuals.
      if (b.underConstruction) {
        if (g.doorShown !== false) { g.doorShown = false; this.doorMesh.setMatrixAt(b.index, ZERO); doorsDirty = true; }
        g.doorTarget = 0; g.doorOpen = 0; g.doorDirty = false; g.doorMatSet = false;
        continue;
      }
      const dx = camPos.x - b.x, dy = camPos.y - b.H * 0.5, dz = camPos.z - b.z;
      const dist2 = dx * dx + dy * dy + dz * dz;
      // Hysteresis: reveal at <= 18 units, hide again only beyond 20 units.
      let hide = g.hidden;
      if (hide === null) hide = !b.active || dist2 > hide2;
      else if (hide) { if (dist2 <= reveal2) hide = false; }
      else if (dist2 > hide2) hide = true;
      if (!b.active) hide = true;
      g.hidden = hide;

      // Furniture follows the same proximity rule (and reveal progress).
      const showFurniture = !hide && b.active !== false;
      setFurnitureState(this, b, showFurniture, b.furnitureReveal ?? 1);

      if (g.windowsDim !== hide) {
        g.windowsDim = hide;
        const far = hide ? 1 : 0;
        if (this.windowFar[b.index] !== far) {
          this.windowFar[b.index] = far;
          for (const wid of b.windowIds) { this._applyWindowColor(wid); winDirty = true; }
        }
      }

      // Interior blocks and ceiling lights only need work on state change.
      if (g.prevHidden !== hide) {
        g.prevHidden = hide;
        for (const id of g.blocks) {
          const rec = this.blocks[id];
          this.blockMesh.setMatrixAt(id, (!hide && rec.alive) ? rec.baseMatrix : ZERO);
        }
        if (g.blocks.length) blocksDirty = true;
        for (const lid of g.lights) {
          const rec = this.lightRecs[lid];
          this.lightMesh.setMatrixAt(lid, (!hide && !rec.hidden) ? rec.baseMatrix : ZERO);
        }
        if (g.lights.length) lightsDirty = true;
      }

      // Collapsed buildings keep no door leaf at all.
      if (!b.active) {
        if (g.doorShown !== false) {
          g.doorShown = false; g.doorTarget = 0; g.doorOpen = 0;
          g.doorDirty = false; g.doorMatSet = false;
          this.doorMesh.setMatrixAt(b.index, ZERO); doorsDirty = true;
        }
        continue;
      }
      // Door leaf closes for far interiors and swings open at reveal range.
      const doorTarget = hide ? 0 : 1;
      if (!g.doorShown) { g.doorShown = true; g.doorDirty = true; }
      if (g.doorTarget !== doorTarget) {
        g.doorTarget = doorTarget;
        g.doorDirty = true;
      }
      const next = forceDt ? doorTarget : damp(g.doorOpen, doorTarget, 10, dt);
      if (Math.abs(next - g.doorOpen) > 0.001 || g.doorDirty || !g.doorMatSet) {
        g.doorOpen = Math.abs(next - doorTarget) < 0.002 ? doorTarget : next;
        this._doorMatrix(b, g.doorOpen * 1.42, _m);
        this.doorMesh.setMatrixAt(b.index, _m);
        doorsDirty = true;
        g.doorMatSet = true;
        g.doorDirty = Math.abs(g.doorOpen - doorTarget) > 0.002;
      }
    }
    if (blocksDirty) this.blockMesh.instanceMatrix.needsUpdate = true;
    if (lightsDirty) this.lightMesh.instanceMatrix.needsUpdate = true;
    if (doorsDirty && this.doorMesh) this.doorMesh.instanceMatrix.needsUpdate = true;
    if (winDirty && this.windowMesh.instanceColor) this.windowMesh.instanceColor.needsUpdate = true;
  }

  initDebris() {
    // Each pooled piece has two rigid layers sharing one transform: an
    // irregular raw concrete chunk plus a broken exterior facade shard, so
    // freshly blasted rubble exposes a grey concrete interior.
    const chunkGeo = new THREE.DodecahedronGeometry(0.62, 0);
    const pa = chunkGeo.attributes.position;
    const cCol = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const f = 0.78 + Math.abs(Math.sin(x * 17.3 + y * 9.7 + z * 13.1)) * 0.38;
      const sy = 0.78 + Math.abs(Math.cos(x * 8.1 + z * 11.3)) * 0.26;
      pa.setXYZ(i, x * f, y * f * sy, z * f * (0.88 + Math.abs(Math.sin(y * 12.7 + x * 5.3)) * 0.24));
      const face = Math.floor(i / 3);
      const facet = 0.84 + Math.abs(Math.sin(face * 12.9898 + 4.1414)) * 0.34;
      const m = (0.26 + Math.abs(Math.sin(x * 23.1 + y * 15.7 + z * 19.3)) * 0.16) * facet;
      cCol[i * 3] = m * 1.02; cCol[i * 3 + 1] = m * 0.99; cCol[i * 3 + 2] = m * 0.93;
    }
    pa.needsUpdate = true;
    chunkGeo.setAttribute('color', new THREE.BufferAttribute(cCol, 3));
    chunkGeo.computeVertexNormals();
    const concreteMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    this.debrisMesh = new THREE.InstancedMesh(chunkGeo, concreteMat, WORLD.maxDebris);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const facadeGeo = new THREE.BoxGeometry(1.18, 1.02, 0.2, 3, 3, 1);
    const fp = facadeGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i), y = fp.getY(i), z = fp.getZ(i);
      const chipX = Math.abs(x) > 0.52 && Math.abs(y) > 0.45 ? 0.12 * Math.sign(x) : 0;
      const chipY = Math.abs(x) > 0.52 && Math.abs(y) > 0.45 ? 0.12 * Math.sign(y) : 0;
      const wobble = Math.sin(x * 9.4 + y * 12.1 + z * 7.7) * 0.045;
      fp.setXYZ(
        i,
        x - chipX + wobble * 0.5,
        y - chipY + Math.cos(y * 10.2 + x * 5.7) * 0.035,
        z + 0.53 + Math.sin(x * 7.3 + y * 8.9) * 0.03,
      );
    }
    fp.needsUpdate = true;
    facadeGeo.computeVertexNormals();
    const facadeMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.debrisFacadeMesh = new THREE.InstancedMesh(facadeGeo, facadeMat, WORLD.maxDebris);
    this.debrisFacadeMesh.frustumCulled = false;
    this.debrisFacadeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < WORLD.maxDebris; i++) {
      this.debrisMesh.setMatrixAt(i, ZERO);
      this.debrisMesh.setColorAt(i, _c.setRGB(1, 0.99, 0.96));
      this.debrisFacadeMesh.setMatrixAt(i, ZERO);
      this.debrisFacadeMesh.setColorAt(i, _c.set(0xffffff));
      this.debris.push({
        active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(),
        axis: new THREE.Vector3(1, 0, 0), ang: 0, scale: new THREE.Vector3(1, 1, 1), color: new THREE.Color(),
        concrete: new THREE.Color(1, 0.99, 0.96), life: 0, maxLife: 8, grounded: false, landed: false, rubble: false,
      });
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.debrisFacadeMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.debrisMesh);
    this.scene.add(this.debrisFacadeMesh);
  }

  spawnDebris(x, y, z, color, size = 0.8, vx = 0, vy = 5, vz = 0, life = 9) {
    if (this.debrisActive >= WORLD.maxDebris) return false;
    const slot = this.debris.find(d => !d.active);
    if (!slot) return false;
    const r = () => Math.random();
    slot.active = true; slot.life = life + r() * 2; slot.maxLife = slot.life;
    slot.pos.set(x, Math.max(y, this.heightAt(x, z) + 0.45), z);
    slot.vel.set(vx + (r() - 0.5) * 3.5, vy + r() * 4.5, vz + (r() - 0.5) * 3.5);
    slot.quat.set(r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    slot.axis.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    slot.ang = 3 + r() * 9;
    const s = clamp(size, 0.35, 1.5);
    slot.scale.set(s * (0.7 + r() * 0.5), s * (0.55 + r() * 0.65), s * (0.7 + r() * 0.5));
    slot.color.copy(color);
    const cv = 0.82 + r() * 0.28;
    slot.concrete.setRGB(cv * 1.02, cv * 0.99, cv * 0.93);
    slot.grounded = false;
    slot.landed = false;
    slot.rubble = false;
    const idx = this.debris.indexOf(slot);
    this.debrisMesh.setColorAt(idx, slot.concrete);
    this.debrisFacadeMesh.setColorAt(idx, slot.color);
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    if (this.debrisFacadeMesh.instanceColor) this.debrisFacadeMesh.instanceColor.needsUpdate = true;
    this.debrisActive++;
    return true;
  }

  updateDebris(dt) {
    if (!this.debrisMesh) return;
    const dm = this.debrisMesh, fm = this.debrisFacadeMesh;
    let dirty = false;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false; this.debrisActive--; dm.setMatrixAt(i, ZERO); fm.setMatrixAt(i, ZERO); dirty = true; continue;
      }
      const restGround = this.heightAt(d.pos.x, d.pos.z) + d.scale.y * (d.grounded ? 0.36 : 0.48);
      if (!d.grounded) {
        d.vel.y -= 26 * dt;
        d.pos.x += d.vel.x * dt; d.pos.y += d.vel.y * dt; d.pos.z += d.vel.z * dt;
        if (d.pos.y <= restGround) {
          d.pos.y = restGround;
          if (!d.landed) {
            d.landed = true;
            if (this.onDebrisLand && d.vel.y < -2.5) this.onDebrisLand(d.pos.x, d.pos.y, d.pos.z, d.scale.y);
          }
          if (d.vel.y < 0) d.vel.y = -d.vel.y * 0.36;
          d.vel.x *= 0.68; d.vel.z *= 0.68; d.ang *= 0.58;
          if (Math.abs(d.vel.y) < 0.9 && Math.hypot(d.vel.x, d.vel.z) < 0.6) { d.grounded = true; d.rubble = true; }
        }
        if (Math.abs(d.pos.x) > 69) { d.pos.x = Math.sign(d.pos.x) * 69; d.vel.x *= -0.5; }
        if (Math.abs(d.pos.z) > 69) { d.pos.z = Math.sign(d.pos.z) * 69; d.vel.z *= -0.5; }
        _q.setFromAxisAngle(d.axis, d.ang * dt);
        d.quat.premultiply(_q).normalize();
      } else if (d.rubble) {
        // Settled rubble rests slightly embedded on the ground.
        d.pos.y = restGround;
      }
      const fade = d.life < 1.5 ? clamp(d.life / 1.5, 0, 1) : 1;
      _v.copy(d.scale).multiplyScalar(fade);
      if (d.rubble) _v.y *= 0.82;
      _m.compose(d.pos, d.quat, _v);
      dm.setMatrixAt(i, _m);
      fm.setMatrixAt(i, _m);
      dirty = true;
    }
    if (dirty) {
      dm.instanceMatrix.needsUpdate = true;
      fm.instanceMatrix.needsUpdate = true;
    }
  }

  clearDebris() {
    for (let i = 0; i < this.debris.length; i++) {
      if (this.debris[i].active) {
        this.debris[i].active = false;
        this.debrisMesh.setMatrixAt(i, ZERO);
        this.debrisFacadeMesh.setMatrixAt(i, ZERO);
      }
    }
    this.debrisActive = 0;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    this.debrisFacadeMesh.instanceMatrix.needsUpdate = true;
  }

  clearDebrisNear(x, z, radius) {
    let dirty = false;
    const r2 = radius * radius;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      const dx = d.pos.x - x, dz = d.pos.z - z;
      if (dx * dx + dz * dz > r2) continue;
      d.active = false;
      this.debrisActive = Math.max(0, this.debrisActive - 1);
      this.debrisMesh.setMatrixAt(i, ZERO);
      this.debrisFacadeMesh.setMatrixAt(i, ZERO);
      dirty = true;
    }
    if (dirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
      this.debrisFacadeMesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- damage
  hideBlock(rec, id) {
    this.blockMesh.setMatrixAt(id, ZERO);
    rec.alive = false;
  }

  collapseBuilding(b, opts = {}) {
    if (!b.active || b.underConstruction) return false;
    b.active = false; b.collapsed = true;
    b.furnitureReveal = 0;
    setFurnitureState(this, b, false);
    if (opts.keepDetails !== true) this.clearDamageDetailsForBuilding(b.index);
    const g = this.interiorGroups && this.interiorGroups[b.index];
    if (g) { g.hidden = null; g.prevHidden = null; g.windowsDim = null; g.doorShown = false; }
    if (this.doorMesh) { this.doorMesh.setMatrixAt(b.index, ZERO); this.doorMesh.instanceMatrix.needsUpdate = true; }
    for (const id of b.blockIds) {
      const rec = this.blocks[id];
      if (rec.alive) { rec.alive = false; this.blockMesh.setMatrixAt(id, ZERO); b.removed++; }
    }
    for (const wid of b.windowIds) {
      const w = this.windows[wid];
      if (!w.hidden) { w.hidden = true; this.windowMesh.setMatrixAt(wid, ZERO); }
    }
    for (const lid of b.lightIds) {
      const l = this.lightRecs[lid];
      l.hidden = true; this.lightMesh.setMatrixAt(lid, ZERO);
    }
    this.setSignVisible(b, false);
    this.blockMesh.instanceMatrix.needsUpdate = true;
    this.windowMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;

    // spawn a handful of chunky blocks from the collapse
    const src = opts.source || null;
    const ids = b.blockIds;
    const budget = Math.max(0, WORLD.maxDebris - this.debrisActive);
    const count = Math.min(budget, src ? 10 : 7, 12);
    const pool = [];
    if (src) {
      for (const id of ids) {
        const rec = this.blocks[id];
        if (rec.kind === 'wall' || rec.kind === 'floor' || rec.kind === 'roof') {
          if (Math.hypot(rec.world.x - src.x, rec.world.z - src.z) < 5) pool.push(rec);
        }
      }
    }
    if (pool.length < count) {
      pool.length = 0;
      for (let i = 0; i < ids.length; i += Math.max(1, Math.floor(ids.length / 24))) pool.push(this.blocks[ids[i]]);
    }
    for (let i = 0; i < count && i < pool.length; i++) {
      const rec = pool[Math.floor((i + 0.5) / count * pool.length)];
      const sc = clamp(Math.max(rec.ls.x, rec.ls.y, rec.ls.z) * 0.36, 0.45, 1.35);
      let vx = (Math.random() - 0.5) * 7, vy = 3 + Math.random() * 5, vz = (Math.random() - 0.5) * 7;
      if (src) {
        const dx = rec.world.x - src.x, dz = rec.world.z - src.z, dl = Math.hypot(dx, dz) || 1;
        vx += dx / dl * 5; vz += dz / dl * 5; vy += 2;
      }
      this.spawnDebris(rec.world.x, rec.world.y, rec.world.z, rec.color, sc, vx, vy, vz, 9 + Math.random() * 3);
    }
    if (this.onCollapse) this.onCollapse(b, opts);
    return true;
  }

  // Remove block panels inside a sphere. power 0..1 controls probability.
  damageArea(cx, cy, cz, radius, power = 1, opts = {}) {
    const collapseAt = opts.collapseAt ?? 0.27;
    const freeDebris = opts.debris !== false;
    const dropped = [];
    const blast = _v.set(cx, cy, cz);
    const touched = [];
    let colorDirty = false, rebarCount = 0, crackCount = 0;
    for (const b of this.buildings) {
      if (!b.active) continue;
      const reach = radius + b.size * 0.75 + 2;
      if (Math.hypot(b.x - cx, b.z - cz) > reach) continue;
      let removedHere = 0;
      let newly = [];
      const survivors = [];
      const sootReach = radius * 1.55;
      for (const id of b.blockIds) {
        const rec = this.blocks[id];
        if (!rec.alive) continue;
        const d = rec.world.distanceTo(blast);
        if (d <= radius) {
          if (power < 1 && Math.random() > power) { survivors.push([rec, d]); continue; }
          this.hideBlock(rec, id);
          b.removed++; removedHere++;
          newly.push(rec);
          if (freeDebris && dropped.length < 14 && this.debrisActive + dropped.length < WORLD.maxDebris) {
            if (rec.kind !== 'detail' && (rec.kind !== 'trim' || Math.random() < 0.45)) dropped.push(rec);
          }
        } else if (d <= sootReach) {
          survivors.push([rec, d]);
        }
      }
      if (removedHere > 0) {
        // Progressive soot scorches surviving panels around the impact.
        for (const [rec, d] of survivors) {
          if (rec.kind === 'detail' && Math.random() < 0.4) continue;
          const f = clamp(1 - d / sootReach, 0, 1);
          const add = (0.22 + f * 0.62) * (0.55 + 0.45 * Math.abs(power));
          if (add > rec.soot) {
            rec.soot = clamp(add, 0, 0.95);
            this._applyBlockTint(rec);
            colorDirty = true;
          }
        }
        // Bent rebar protrudes from freshly broken edges.
        for (const rec of newly) {
          if (rebarCount >= 9) break;
          if (rec.kind === 'detail' || rec.kind === 'trim') continue;
          if (Math.random() > 0.42 + Math.min(0.3, power * 0.3)) continue;
          const n = 1 + (Math.random() < 0.45 ? 1 : 0);
          for (let k = 0; k < n && rebarCount < 9; k++) {
            const px = rec.world.x + (Math.random() - 0.5) * rec.ls.x * 0.7;
            const py = rec.world.y + (Math.random() - 0.5) * rec.ls.y * 0.7;
            const pz = rec.world.z + (Math.random() - 0.5) * rec.ls.z * 0.7;
            this.spawnRebar(b.index, px, py, pz, 0.65 + Math.random() * 0.5);
            rebarCount++;
          }
        }
        // Jagged cracks propagate across nearby surviving wall panels.
        let tries = 0;
        for (const [rec, d] of survivors) {
          if (crackCount >= 9 || tries++ > 60) break;
          if (rec.kind !== 'wall' && rec.kind !== 'lintel' && rec.kind !== 'inner') continue;
          if (Math.random() > 0.36) continue;
          if (this.spawnCrackOnBlock(b, rec, blast)) crackCount++;
        }
        b.damage = clamp((b.damage || 0) + removedHere / (b.blockIds.length || 1), 0, 1);
        // remove window panes around destroyed panels
        for (const wid of b.windowIds) {
          const w = this.windows[wid];
          if (w.hidden) continue;
          for (const rec of newly) {
            if (w.world.distanceTo(rec.world) < 2.9) {
              w.hidden = true; this.windowMesh.setMatrixAt(wid, ZERO); break;
            }
          }
        }
        touched.push(b);
        if (b.removed / b.blockIds.length >= collapseAt) {
          this.collapseBuilding(b, { source: { x: cx, y: cy, z: cz }, keepDetails: true });
        }
      }
    }
    if (dropped.length) {
      for (const rec of dropped) {
        const sc = clamp(Math.max(rec.ls.x, rec.ls.y, rec.ls.z) * 0.42, 0.42, 1.25);
        const dx = rec.world.x - cx, dz = rec.world.z - cz, dl = Math.hypot(dx, dz) || 1;
        this.spawnDebris(rec.world.x, rec.world.y, rec.world.z, rec.color, sc, dx / dl * 6, 5 + Math.random() * 6, dz / dl * 6, 8 + Math.random() * 3);
      }
    }
    if (colorDirty && this.blockMesh.instanceColor) this.blockMesh.instanceColor.needsUpdate = true;
    if (touched.length) {
      this.blockMesh.instanceMatrix.needsUpdate = true;
      this.windowMesh.instanceMatrix.needsUpdate = true;
      this.lightMesh.instanceMatrix.needsUpdate = true;
    }
    return touched.length;
  }

  rebuild() {
    for (let i = 0; i < this.blocks.length; i++) {
      const rec = this.blocks[i];
      if (!rec.alive) { rec.alive = true; this.blockMesh.setMatrixAt(i, rec.baseMatrix); }
      if (rec.soot) { rec.soot = 0; this._applyBlockTint(rec); }
    }
    if (this.blockMesh.instanceColor) this.blockMesh.instanceColor.needsUpdate = true;
    this.clearAllDamageDetails();
    for (const b of this.buildings) {
      b.active = true; b.collapsed = false; b.removed = 0; b.underConstruction = false; b.damage = 0;
      b.furnitureReveal = 1;
      this.setSignVisible(b, true);
      for (const wid of b.windowIds) {
        const w = this.windows[wid];
        if (w.hidden || this.windowMesh.getMatrixAt === undefined) {
          w.hidden = false; this.windowMesh.setMatrixAt(wid, w.baseMatrix);
        }
      }
      for (const lid of b.lightIds) {
        const l = this.lightRecs[lid];
        if (l.hidden) { l.hidden = false; this.lightMesh.setMatrixAt(lid, l.baseMatrix); }
      }
      setFurnitureState(this, b, true, 1);
    }
    this.blockMesh.instanceMatrix.needsUpdate = true;
    this.windowMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;
    this.clearDebris();
    this.resetTerrain();
    this.updateSky(1, this._night || 0, true);
    this.invalidateInteriorCulling();
    this.updateInteriorCulling(this.camera ? this.camera.position : null);
  }

  // ------------------------------------------------- staged reconstruction art
  // These helpers let the reconstruction controller reveal a damaged building
  // piece by piece while leaving the exact original matrices untouched.
  reconBegin(b) {
    b.underConstruction = true;
    b.furnitureReveal = 0;
    b._reconShown = new Set();
    setFurnitureState(this, b, false);
    this.resetDamageForBuilding(b);
    const dg = this.interiorGroups && this.interiorGroups[b.index];
    if (dg) { dg.doorShown = false; dg.doorTarget = 0; dg.doorOpen = 0; }
    if (this.doorMesh) { this.doorMesh.setMatrixAt(b.index, ZERO); this.doorMesh.instanceMatrix.needsUpdate = true; }
    for (const id of b.blockIds) {
      this.blockMesh.setMatrixAt(id, ZERO);
    }
    for (const wid of b.windowIds) {
      this.windows[wid].hidden = true;
      this.windowMesh.setMatrixAt(wid, ZERO);
    }
    for (const lid of b.lightIds) {
      this.lightRecs[lid].hidden = true;
      this.lightMesh.setMatrixAt(lid, ZERO);
    }
    this.setSignVisible(b, false);
    this.blockMesh.instanceMatrix.needsUpdate = true;
    this.windowMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;
  }

  reconShowFoundation(b) {
    let dirty = false;
    const shown = b._reconShown;
    for (const id of b.blockIds) {
      const rec = this.blocks[id];
      const isSlab = rec.kind === 'floor' && rec.lp.y < 0.45;
      if (isSlab && !shown.has(id)) {
        shown.add(id);
        this.blockMesh.setMatrixAt(id, rec.baseMatrix);
        dirty = true;
      }
    }
    if (dirty) this.blockMesh.instanceMatrix.needsUpdate = true;
  }

  reconRevealUpTo(b, maxY, includeRoof = false) {
    let dirty = false, winDirty = false, lightDirty = false;
    const shown = b._reconShown;
    for (const id of b.blockIds) {
      if (shown.has(id)) continue;
      const rec = this.blocks[id];
      const isRoofPiece = rec.kind === 'roof' || rec.lp.y > b.H + 0.02;
      if (includeRoof ? true : (!isRoofPiece && rec.lp.y <= maxY)) {
        shown.add(id);
        this.blockMesh.setMatrixAt(id, rec.baseMatrix);
        dirty = true;
      }
    }
    for (const wid of b.windowIds) {
      const w = this.windows[wid];
      if (w.hidden && (includeRoof || w.lp.y <= maxY)) {
        w.hidden = false;
        this.windowMesh.setMatrixAt(wid, w.baseMatrix);
        winDirty = true;
      }
    }
    for (const lid of b.lightIds) {
      const l = this.lightRecs[lid];
      if (!l.hidden) continue;
      const ly = l.baseMatrix.elements[13];
      const localY = ly - (b.worldBaseY ?? 0);
      if (includeRoof || localY <= maxY) {
        l.hidden = false;
        this.lightMesh.setMatrixAt(lid, l.baseMatrix);
        lightDirty = true;
      }
    }
    if (includeRoof) this.setSignVisible(b, true);
    if (dirty) this.blockMesh.instanceMatrix.needsUpdate = true;
    if (winDirty) this.windowMesh.instanceMatrix.needsUpdate = true;
    if (lightDirty) this.lightMesh.instanceMatrix.needsUpdate = true;
  }

  reconSetFurniture(b, reveal) {
    b.furnitureReveal = clamp(reveal, 0, 1);
    setFurnitureState(this, b, b.furnitureReveal > 0.001, b.furnitureReveal);
  }

  reconFinish(b) {
    b.underConstruction = false;
    b.active = true;
    b.collapsed = false;
    b.removed = 0;
    b.damage = 0;
    b.furnitureReveal = 1;
    b._reconShown = null;
    this.resetDamageForBuilding(b);
    for (const id of b.blockIds) {
      const rec = this.blocks[id];
      if (rec.soot) { rec.soot = 0; this._applyBlockTint(rec); }
    }
    if (this.blockMesh.instanceColor) this.blockMesh.instanceColor.needsUpdate = true;
    for (const id of b.blockIds) {
      const rec = this.blocks[id];
      rec.alive = true;
      this.blockMesh.setMatrixAt(id, rec.baseMatrix);
    }
    for (const wid of b.windowIds) {
      const w = this.windows[wid];
      w.hidden = false;
      this.windowMesh.setMatrixAt(wid, w.baseMatrix);
    }
    for (const lid of b.lightIds) {
      const l = this.lightRecs[lid];
      l.hidden = false;
      this.lightMesh.setMatrixAt(lid, l.baseMatrix);
    }
    this.setSignVisible(b, true);
    b.removed = 0;
    this.blockMesh.instanceMatrix.needsUpdate = true;
    this.windowMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;
    this.invalidateInteriorCulling();
    // Position is preserved exactly by baseMatrix; furniture returns to full.
    setFurnitureState(this, b, true, 1);
    this.updateInteriorCulling(this.camera ? this.camera.position : null);
  }

  reconReleaseBlock(b, id) {
    // During staged reconstruction workers "clear" rubble by hiding stray
    // debris blocks of this site (visual only; restoration still uses baseMatrix).
    if (b.underConstruction) this.blockMesh.setMatrixAt(id, ZERO);
  }

  // Restore windows/lights that might have been hidden while iterating.
  restoreAllWindows() {
    this.windows.forEach((w, i) => { w.hidden = false; this.windowMesh.setMatrixAt(i, w.baseMatrix); });
    this.lightRecs.forEach((l, i) => { l.hidden = false; this.lightMesh.setMatrixAt(i, l.baseMatrix); });
    this.windowMesh.instanceMatrix.needsUpdate = true;
    this.lightMesh.instanceMatrix.needsUpdate = true;
    this.invalidateInteriorCulling();
    this.updateInteriorCulling(this.camera ? this.camera.position : null);
  }

  // ---------------------------------------------------------------- sky/night
  updateSky(daylight, night, force = false) {
    this._night = night;
    if (!force && Math.abs(night - this._nightApplied) < 0.025) return;
    this._nightApplied = night;
    const litF = smoothstep(0.22, 0.72, night);
    for (let i = 0; i < this.windows.length; i++) {
      const w = this.windows[i];
      const t = litF * (w.on ? 1 : 0.02);
      _c.copy(w.glass).lerp(w.lit, t);
      // slightly cool/darken unlit glass at night
      if (litF > 0 && !w.on) _c.multiplyScalar(1 - litF * 0.35);
      // Far buildings keep windows dark so they never reveal interior detail.
      if (this.windowFar[w.building]) _c.multiplyScalar(0.38);
      this.windowMesh.setColorAt(i, _c);
    }
    if (this.windowMesh.instanceColor) this.windowMesh.instanceColor.needsUpdate = true;
    for (let i = 0; i < this.lightRecs.length; i++) {
      const l = this.lightRecs[i];
      _c.copy(l.color).multiplyScalar(0.55 + 0.55 * litF);
      this.lightMesh.setColorAt(i, _c);
    }
    if (this.lightMesh.instanceColor) this.lightMesh.instanceColor.needsUpdate = true;
    if (this.lampHeadMat) this.lampHeadMat.color.set(0x8c94a4).lerp(new THREE.Color(0xfff0c2), litF);
    if (this.decalMat) this.decalMat.opacity = Math.pow(litF, 1.25) * 0.62;
  }

  // ---------------------------------------------------------------- collision
  resolveCircle(pos, radius) {
    let x = pos.x, z = pos.z;
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.buildings) {
        if (!b.active) continue;
        const half = b.size * 0.72 + 1.2 + radius;
        if (Math.abs(x - b.x) > half || Math.abs(z - b.z) > half) continue;
        const dx = x - b.x, dz = z - b.z;
        let lx = dx * b.cos - dz * b.sin;
        let lz = dx * b.sin + dz * b.cos;
        let hit = false;
        for (const c of b.colliders) {
          let nx, nz;
          if (lx < c.x - c.hx) nx = c.x - c.hx; else if (lx > c.x + c.hx) nx = c.x + c.hx; else nx = lx;
          if (lz < c.z - c.hz) nz = c.z - c.hz; else if (lz > c.z + c.hz) nz = c.z + c.hz; else nz = lz;
          let ddx = lx - nx, ddz = lz - nz;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 > 1e-9) {
            if (d2 < radius * radius) {
              const d = Math.sqrt(d2), push = (radius - d) / d;
              lx += ddx * push; lz += ddz * push; hit = true;
            }
          } else {
            // centre is inside the box: push out of the nearest face
            const pxl = c.hx - Math.abs(lx - c.x), pzl = c.hz - Math.abs(lz - c.z);
            if (pxl < pzl) lx = c.x + Math.sign(lx - c.x || 1) * (c.hx + radius);
            else lz = c.z + Math.sign(lz - c.z || 1) * (c.hz + radius);
            hit = true;
          }
        }
        if (hit) { x = b.x + lx * b.cos + lz * b.sin; z = b.z - lx * b.sin + lz * b.cos; }
      }
      for (const c of this.circles) {
        const dx = x - c.x, dz = z - c.z, min = c.r + radius, d2 = dx * dx + dz * dz;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 0.0001;
          x = c.x + dx / d * min; z = c.z + dz / d * min;
        }
      }
      x = clamp(x, -WORLD.edge, WORLD.edge);
      z = clamp(z, -WORLD.edge, WORLD.edge);
    }
    pos.x = x; pos.z = z;
  }

  // Smooth ramp collision for every stair flight/landing. Coordinates are world
  // x/z; referenceY resolves which storey's stairwell is under the character.
  stairSurfaceAt(wx, wz, referenceY = 0) {
    let best = null;
    const MAX_UP = 0.48, MAX_DOWN = 1.35, EPS = 1e-5;
    for (const b of this.buildings) {
      if (!b.active || !b.stairwell) continue;
      if (Math.abs(wx - b.x) > b.size || Math.abs(wz - b.z) > b.size) continue;
      const dx = wx - b.x, dz = wz - b.z;
      const lx = dx * b.cos - dz * b.sin;
      const lz = dx * b.sin + dz * b.cos;
      const fp = b.stairwell.footprint;
      if (lx < fp.x0 - 0.05 || lx > fp.x1 + 0.05 || lz < fp.z0 - 0.05 || lz > fp.z1 + 0.05) continue;
      for (const r of b.stairwell.ramps) {
        if (lx < r.x0 - EPS || lx > r.x1 + EPS || lz < r.z0 - EPS || lz > r.z1 + EPS) continue;
        let h;
        if (r.kind === 'landing') h = r.yLow;
        else {
          const t = r.lowAt === 'z1'
            ? (r.z1 - lz) / (r.z1 - r.z0)
            : (lz - r.z0) / (r.z1 - r.z0);
          h = r.yLow + (r.yHigh - r.yLow) * clamp(t, 0, 1);
        }
        if (h < referenceY - MAX_DOWN || h > referenceY + MAX_UP) continue;
        const score = Math.abs(h - referenceY);
        if (!best || score < best.score) {
          best = { y: h, kind: r.kind, side: r.side, run: r.run, building: b, ramp: r, score };
        }
      }
    }
    if (!best) return null;
    return { y: best.y, kind: best.kind, side: best.side, run: best.run, building: best.building, ramp: best.ramp };
  }

  rampHeightAt(wx, wz, referenceY = 0) {
    const hit = this.stairSurfaceAt(wx, wz, referenceY);
    return hit ? hit.y : null;
  }

  insideWall(x, z, margin = 0.25) {
    for (const b of this.buildings) {
      if (!b.active) continue;
      if (Math.abs(x - b.x) > b.size || Math.abs(z - b.z) > b.size) continue;
      const dx = x - b.x, dz = z - b.z;
      const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
      if (Math.abs(lx) < b.size / 2 + margin && Math.abs(lz) < b.size / 2 + margin) return b;
    }
    return null;
  }

  buildingAt(x, z, pad = 0) {
    for (const b of this.buildings) {
      if (Math.abs(x - b.x) > b.size || Math.abs(z - b.z) > b.size) continue;
      const dx = x - b.x, dz = z - b.z;
      const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
      if (Math.abs(lx) < b.size / 2 + pad && Math.abs(lz) < b.size / 2 + pad) return b;
    }
    return null;
  }
}
