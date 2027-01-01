import * as THREE from '../vendor/three.module.js';
import { makeGlowTexture } from './city_map.js';
import { GeoBuilder, TAU, clamp, mergeGeometries } from './utils.js';

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function seeded(seed) {
  let t = seed >>> 0;
  return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}

export function buildProps(city) {
  buildTreesAndFlowers(city);
  buildStatue(city);
  buildLamps(city);
  buildPolesAndCables(city);
}

// ---------------------------------------------------------------- trees
function buildTreesAndFlowers(city) {
  const scene = city.scene;
  const rnd = seeded(202701);
  const trees = [];
  // 8 plaza trees (sakura + evergreen) in round-ish planters
  for (let k = 0; k < 8; k++) {
    const a = (22.5 + k * 45) * Math.PI / 180;
    trees.push({
      x: Math.cos(a) * 8.25, z: Math.sin(a) * 8.25, rot: -a,
      type: k % 2 === 0 ? 'sakura' : 'green', scale: 0.92 + rnd() * 0.16, plaza: true,
    });
  }
  // 16 street trees in concrete planters
  const edge = 44.5, mids = [-54.9, -19.5, 19.5, 54.9];
  for (const x of mids) { trees.push({ x, z: -edge, rot: 0, type: 'green', scale: 1.05 + rnd() * 0.25 }); trees.push({ x, z: edge, rot: 0, type: 'green', scale: 1.05 + rnd() * 0.25 }); }
  for (const z of mids) { trees.push({ x: -edge, z, rot: 0, type: 'green', scale: 1.05 + rnd() * 0.25 }); trees.push({ x: edge, z, rot: 0, type: 'green', scale: 1.08 + rnd() * 0.25 }); }

  const concrete = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  const planterGeo = new THREE.BoxGeometry(1, 1, 1);
  const planterMesh = new THREE.InstancedMesh(planterGeo, concrete, trees.length);
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x5a4334, roughness: 1 });
  const soilMesh = new THREE.InstancedMesh(planterGeo, soilMat, trees.length);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6e4c37, roughness: 0.95 });
  const trunkGeo = new THREE.CylinderGeometry(0.17, 0.27, 1, 6);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, trees.length * 3);
  for (const m of [planterMesh, soilMesh, trunkMesh, crownMesh]) { m.frustumCulled = false; scene.add(m); }

  const GREENS = ['#4eb06a', '#5fc879', '#3f9a5b', '#6bd486'];
  const SAKURA = ['#ff9fbe', '#ffb6d0', '#ff8eb2'];
  const C = h => new THREE.Color(h);
  const blobs = [
    [0, 2.95, 0, 1.75, 1.55, 1.75],
    [0.95, 2.35, 0.35, 1.18, 1.02, 1.18],
    [-0.88, 2.48, -0.35, 1.25, 1.05, 1.25],
  ];
  let ci = 0;
  trees.forEach((t, i) => {
    const s = t.scale, w = t.plaza ? 2.15 : 1.95, h = 0.56;
    _p.set(t.x, h / 2 - 0.02, t.z); _q.setFromAxisAngle(UP, t.rot); _s.set(w, h, w);
    _m.compose(_p, _q, _s); planterMesh.setMatrixAt(i, _m);
    planterMesh.setColorAt(i, C(t.plaza ? '#d8d2c7' : '#c2c1bb'));
    _p.set(t.x, h - 0.02, t.z); _s.set(w - 0.38, 0.1, w - 0.38);
    _m.compose(_p, _q, _s); soilMesh.setMatrixAt(i, _m);

    _p.set(t.x, h + 1.35 * s - 0.1, t.z); _q.identity(); _s.set(s, 2.7 * s, s);
    _m.compose(_p, _q, _s); trunkMesh.setMatrixAt(i, _m);
    const palette = t.type === 'sakura' ? SAKURA : GREENS;
    blobs.forEach((bl, j) => {
      const yy = h + (bl[1] - 0.2) * s;
      _p.set(t.x + bl[0] * s, yy, t.z + bl[2] * s);
      _q.setFromAxisAngle(UP, rnd() * TAU);
      _s.set(bl[3] * s, bl[4] * s, bl[5] * s);
      _m.compose(_p, _q, _s);
      crownMesh.setMatrixAt(ci, _m);
      crownMesh.setColorAt(ci, C(palette[Math.floor(rnd() * palette.length)]));
      ci++;
    });
    city.circles.push({ x: t.x, z: t.z, r: 1.08 });
  });
  [planterMesh, soilMesh, trunkMesh, crownMesh].forEach(m => {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  city.treeDefs = trees;

  // Flower beds around the statue (decorative blocks + tiny blossom instances)
  const FLOWER_COLORS = ['#ff6b8b', '#ffd166', '#ff8e5a', '#f6f1ff', '#c78bff', '#ff5c7a'];
  const flowerGeo = new THREE.IcosahedronGeometry(0.17, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true });
  const perBed = 9;
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, 8 * perBed);
  flowerMesh.frustumCulled = false;
  let fi = 0;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI / 4);
    const cx = Math.cos(a) * 5.55, cz = Math.sin(a) * 5.55;
    const rotY = -Math.PI / 2 - a;
    city.addFreeBlock(cx, 0.13, cz, 2.75, 0.26, 1.12, '#cfc8bc', rotY);
    city.addFreeBlock(cx, 0.3, cz, 2.45, 0.26, 0.86, '#4b8c55', rotY);
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    for (let j = 0; j < perBed; j++) {
      const lx = (rnd() - 0.5) * 2.1, lz = (rnd() - 0.5) * 0.6;
      _p.set(cx + lx * cos + lz * sin, 0.52 + rnd() * 0.1, cz - lx * sin + lz * cos);
      _q.setFromAxisAngle(UP, rnd() * TAU);
      const sc = 0.75 + rnd() * 0.65;
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      flowerMesh.setMatrixAt(fi, _m);
      flowerMesh.setColorAt(fi, C(FLOWER_COLORS[(j + k) % FLOWER_COLORS.length]));
      fi++;
    }
  }
  flowerMesh.instanceMatrix.needsUpdate = true;
  if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
  scene.add(flowerMesh);
}

// ---------------------------------------------------------------- statue
function buildStatue(city) {
  const scene = city.scene;
  const g = new THREE.Group();
  g.name = 'Statue';
  const mats = {
    stoneD: new THREE.MeshStandardMaterial({ color: 0x7c8696, roughness: 0.86 }),
    stoneL: new THREE.MeshStandardMaterial({ color: 0xc3c8d1, roughness: 0.88 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0xc89a52, roughness: 0.42, metalness: 0.62 }),
    bronzeD: new THREE.MeshStandardMaterial({ color: 0x8b6735, roughness: 0.5, metalness: 0.58 }),
    patina: new THREE.MeshStandardMaterial({ color: 0x4f9182, roughness: 0.68, metalness: 0.28, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffe17c, toneMapped: false }),
  };
  // Static statue parts are merged per material (6 draw calls instead of ~30).
  const batches = new Map();
  const push = (geom, mat) => {
    let list = batches.get(mat);
    if (!list) { list = []; batches.set(mat, list); }
    list.push(geom);
    return geom;
  };
  const add = (geom, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    geom.applyMatrix4(m);
    return push(geom, mat);
  };
  const limb = (x1, y1, z1, x2, y2, z2, r1, r2, mat) => {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const dir = b.clone().sub(a), len = dir.length();
    const geom = new THREE.CylinderGeometry(r2, r1, len, 7);
    const m = new THREE.Matrix4().compose(
      a.clone().add(b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    geom.applyMatrix4(m);
    return push(geom, mat);
  };

  // pedestal
  add(new THREE.CylinderGeometry(3.3, 3.6, 0.36, 10), mats.stoneD, 0, 0.18, 0);
  add(new THREE.CylinderGeometry(2.65, 2.95, 0.44, 10), mats.stoneL, 0, 0.58, 0);
  add(new THREE.BoxGeometry(2.55, 1.72, 2.55), mats.stoneD, 0, 1.66, 0);
  add(new THREE.BoxGeometry(2.78, 0.16, 2.78), mats.stoneL, 0, 0.88, 0);
  add(new THREE.BoxGeometry(2.78, 0.18, 2.78), mats.stoneL, 0, 2.57, 0);
  add(new THREE.CylinderGeometry(1.12, 1.42, 0.32, 10), mats.stoneL, 0, 2.81, 0);
  add(new THREE.CylinderGeometry(0.86, 1.02, 0.14, 10), mats.stoneD, 0, 3.02, 0);

  // legs and boots
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.44, 0.3, 0.78), mats.bronzeD, sx * 0.33, 3.15, 0.1);
    add(new THREE.CylinderGeometry(0.26, 0.31, 1.5, 8), mats.bronze, sx * 0.33, 3.98, 0);
    add(new THREE.SphereGeometry(0.3, 8, 6), mats.bronzeD, sx * 0.33, 4.75, 0.02, 0, 0, 0, 1, 0.85, 1);
  }
  // tunic and torso
  add(new THREE.CylinderGeometry(0.48, 0.68, 0.86, 9), mats.patina, 0, 4.95, 0);
  add(new THREE.CylinderGeometry(0.64, 0.45, 1.28, 9), mats.bronze, 0, 5.68, 0);
  add(new THREE.BoxGeometry(1.05, 0.82, 0.84), mats.bronze, 0, 5.74, 0.06);
  add(new THREE.BoxGeometry(1.04, 0.18, 0.9), mats.bronzeD, 0, 5.1, 0);
  add(new THREE.SphereGeometry(0.36, 10, 8), mats.bronzeD, 0.74, 6.18, 0);
  add(new THREE.SphereGeometry(0.36, 10, 8), mats.bronzeD, -0.74, 6.18, 0);
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.26, 8), mats.bronze, 0, 6.48, 0);
  // head, hair crest, crown
  add(new THREE.SphereGeometry(0.37, 14, 10), mats.bronze, 0, 6.86, 0.02);
  add(new THREE.ConeGeometry(0.28, 0.58, 6), mats.bronzeD, 0, 7.33, -0.06, -0.18, 0.4, 0);
  add(new THREE.ConeGeometry(0.2, 0.42, 6), mats.bronzeD, 0.27, 7.18, -0.1, -0.1, 0, -0.5);
  add(new THREE.ConeGeometry(0.2, 0.42, 6), mats.bronzeD, -0.27, 7.18, -0.1, -0.1, 0, 0.5);
  add(new THREE.TorusGeometry(0.36, 0.055, 6, 18), mats.bronzeD, 0, 7.07, 0, Math.PI / 2, 0, 0);
  // raised right arm + glowing orb
  limb(0.82, 6.18, 0.05, 1.28, 6.32, 0.18, 0.23, 0.2, mats.bronze);
  limb(1.28, 6.32, 0.18, 1.42, 7.12, 0.28, 0.2, 0.17, mats.bronze);
  add(new THREE.SphereGeometry(0.23, 8, 7), mats.bronzeD, 1.44, 7.25, 0.28);
  add(new THREE.SphereGeometry(0.4, 16, 12), mats.glow, 1.5, 7.72, 0.32);
  add(new THREE.TorusGeometry(0.62, 0.05, 6, 22), mats.bronze, 1.5, 7.72, 0.32, 0.3, 0.3, 0);
  // left arm holding spear
  limb(-0.82, 6.18, 0.05, -1.1, 5.55, 0.18, 0.23, 0.2, mats.bronze);
  limb(-1.1, 5.55, 0.18, -1.02, 5.05, 0.42, 0.2, 0.17, mats.bronze);
  add(new THREE.SphereGeometry(0.22, 8, 7), mats.bronzeD, -1.02, 4.96, 0.46);
  add(new THREE.CylinderGeometry(0.055, 0.055, 4.8, 6), mats.bronzeD, -1.03, 5.55, 0.46);
  add(new THREE.ConeGeometry(0.19, 0.6, 6), mats.bronze, -1.03, 8.25, 0.46);
  add(new THREE.BoxGeometry(0.62, 0.08, 0.1), mats.bronze, -1.03, 7.55, 0.46);
  // cape
  add(new THREE.ConeGeometry(1.32, 3.35, 8, 1, true), mats.patina, 0, 4.72, -0.62, 0.16, 0.4, 0, 1, 1, 0.48);
  // halo ring
  add(new THREE.TorusGeometry(1.62, 0.07, 8, 40), mats.bronze, 0, 6.05, -0.62, 0, 0.12, 0.05);

  for (const [mat, geoms] of batches) {
    const merged = new THREE.Mesh(mergeGeometries(geoms), mat);
    g.add(merged);
    geoms.forEach(geom => geom.dispose());
  }

  // plaza plaque on the pedestal front (merged with the building signs).
  const signGeo = new THREE.PlaneGeometry(2.15, 0.54);
  const uv = signGeo.attributes.uv;
  const [u0, v0, u1, v1] = city.atlas.uvRect(city.plazaSign.index);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  signGeo.translate(0, 1.72 + 0.02, 1.292);
  city.signParts.push({ geo: signGeo, building: null });

  g.position.set(0, 0.02, 0);
  scene.add(g);
  city.statue = g;
  city.circles.push({ x: 0, z: 0, r: 3.5 });
}

// ---------------------------------------------------------------- lamps
function buildLamps(city) {
  const scene = city.scene;
  const defs = [];
  for (let k = 0; k < 8; k++) {
    const a = (22.5 + k * 45) * Math.PI / 180;
    defs.push({ a, x: Math.cos(a) * 20.95, z: Math.sin(a) * 20.95 });
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2f3747, roughness: 0.7, metalness: 0.35 });
  const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.14, 5.65, 7), poleMat, defs.length);
  const armMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), poleMat, defs.length);
  city.lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2, toneMapped: false });
  const headMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), city.lampHeadMat, defs.length);
  [poleMesh, armMesh, headMesh].forEach(m => { m.frustumCulled = false; scene.add(m); });
  const cos = Math.cos, sin = Math.sin;
  defs.forEach((d, i) => {
    const ix = -cos(d.a), iz = -sin(d.a); // toward plaza
    const rotY = Math.PI - d.a;
    _p.set(d.x, 2.825, d.z); _q.identity(); _s.set(1, 1, 1); _m.compose(_p, _q, _s); poleMesh.setMatrixAt(i, _m);
    _p.set(d.x + ix * 0.34, 5.55, d.z + iz * 0.34); _q.setFromAxisAngle(UP, rotY); _s.set(1.0, 0.09, 0.1); _m.compose(_p, _q, _s); armMesh.setMatrixAt(i, _m);
    d.hx = d.x + ix * 0.78; d.hz = d.z + iz * 0.78;
    _p.set(d.hx, 5.6, d.hz); _q.setFromAxisAngle(UP, rotY); _s.set(1.25, 0.2, 0.44); _m.compose(_p, _q, _s); headMesh.setMatrixAt(i, _m);
    city.circles.push({ x: d.x, z: d.z, r: 0.33 });
  });
  [poleMesh, armMesh, headMesh].forEach(m => { m.instanceMatrix.needsUpdate = true; });

  // Additive light pools on the pavement, merged into one mesh.
  const gb = new GeoBuilder(false);
  for (const d of defs) {
    const r = 8.5, y = 0.065;
    gb.quad([d.x - r, y, d.z + r], [d.x + r, y, d.z + r], [d.x + r, y, d.z - r], [d.x - r, y, d.z - r], [0, 1, 0], [1, 1, 1], [0, 0, 1, 1]);
  }
  const glowTex = makeGlowTexture('rgba(255,255,255,0.95)', 'rgba(255,255,255,0)');
  city.decalMat = new THREE.MeshBasicMaterial({
    map: glowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    color: 0xffce85, toneMapped: false, fog: false,
  });
  const decals = new THREE.Mesh(gb.build(), city.decalMat);
  decals.renderOrder = 2;
  decals.frustumCulled = false;
  scene.add(decals);
  city.lampDefs = defs;
}

// ---------------------------------------------------------------- utility poles & wires
function buildPolesAndCables(city) {
  const scene = city.scene;
  const xs = [-66, -55, -44, -31, -22, -12, 12, 22, 31, 44, 55, 66];
  const lines = [
    { axis: 'h', at: -42.15 }, { axis: 'h', at: 42.15 },
    { axis: 'v', at: -42.15 }, { axis: 'v', at: 42.15 },
  ];
  const poles = [];
  for (const line of lines) {
    for (let i = 0; i < xs.length; i++) {
      const t = xs[i];
      poles.push(line.axis === 'h' ? { x: t, z: line.at, axis: 'h' } : { x: line.at, z: t, axis: 'v' });
    }
  }
  const wood = new THREE.MeshStandardMaterial({ color: 0x55483f, roughness: 0.95 });
  const poleGeo = new THREE.CylinderGeometry(0.13, 0.19, 8.3, 6);
  const poleMesh = new THREE.InstancedMesh(poleGeo, wood, poles.length);
  const armGeo = new THREE.BoxGeometry(1, 1, 1);
  const armMesh = new THREE.InstancedMesh(armGeo, wood, poles.length * 2);
  [poleMesh, armMesh].forEach(m => { m.frustumCulled = false; scene.add(m); });
  poles.forEach((p, i) => {
    _p.set(p.x, 4.15, p.z); _q.identity(); _s.set(1, 1, 1); _m.compose(_p, _q, _s); poleMesh.setMatrixAt(i, _m);
    const rot = p.axis === 'h' ? 0 : Math.PI / 2;
    _q.setFromAxisAngle(UP, rot);
    _p.set(p.x, 7.42, p.z); _s.set(2.45, 0.13, 0.13); _m.compose(_p, _q, _s); armMesh.setMatrixAt(i * 2, _m);
    _p.set(p.x, 6.92, p.z); _s.set(1.85, 0.11, 0.11); _m.compose(_p, _q, _s); armMesh.setMatrixAt(i * 2 + 1, _m);
  });
  poleMesh.instanceMatrix.needsUpdate = true; armMesh.instanceMatrix.needsUpdate = true;

  // Wires
  const wirePos = [];
  const rnd = seeded(4411);
  const addWire = (x1, y1, z1, x2, y2, z2, sag, segs = 6) => {
    let px = x1, py = y1, pz = z1;
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      const y = y1 + (y2 - y1) * t - sag * 4 * t * (1 - t);
      wirePos.push(px, py, pz, x, y, z);
      px = x; py = y; pz = z;
    }
  };
  for (const line of lines) {
    for (let i = 0; i < xs.length - 1; i++) {
      const t1 = xs[i], t2 = xs[i + 1];
      for (const off of [-0.86, 0, 0.86]) {
        const sag = 0.75 + rnd() * 0.25;
        if (line.axis === 'h') addWire(t1 + off, 7.48, line.at, t2 + off, 7.48, line.at, sag);
        else addWire(line.at, 7.48, t1 + off, line.at, 7.48, t2 + off, sag);
      }
      for (const off of [-0.55, 0.55]) {
        const sag = 0.95 + rnd() * 0.3;
        if (line.axis === 'h') addWire(t1 + off, 6.96, line.at, t2 + off, 6.96, line.at, sag);
        else addWire(line.at, 6.96, t1 + off, line.at, 6.96, t2 + off, sag);
      }
    }
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1c2331, transparent: true, opacity: 0.78 });
  const wires = new THREE.LineSegments(wireGeo, wireMat);
  wires.frustumCulled = false;
  scene.add(wires);
  city.wires = wires;
}
