import * as THREE from '../vendor/three.module.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (v - a) / (b - a);
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = arr => arr[(Math.random() * arr.length) | 0];

export function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
export function dampAngle(a, b, lambda, dt) {
  return a + angleDelta(a, b) * (1 - Math.exp(-lambda * dt));
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shadeColor(hex, f) {
  const [r, g, b] = hexToRgb(hex);
  const fn = v => clamp(Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)), 0, 255);
  return `rgb(${fn(r)},${fn(g)},${fn(b)})`;
}
export function colorFromHex(hex) {
  return new THREE.Color(hex);
}

export function formatTime(hour) {
  const h = ((hour % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60 / 5) * 5;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// Merge an array of BufferGeometries that share position/normal/uv and optional color.
export function mergeGeometries(geoms) {
  let total = 0;
  const all = geoms.map(g => (g.index ? g.toNonIndexed() : g));
  all.forEach(g => { total += g.attributes.position.count; });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const hasColor = all.every(g => g.attributes.color);
  const col = hasColor ? new Float32Array(total * 3) : null;
  let o = 0;
  for (const g of all) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (hasColor) col.set(g.attributes.color.array, o * 3);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (hasColor) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  all.forEach(g => { if (!geoms.includes(g)) g.dispose(); });
  return out;
}

// Append a transformed box's geometry (non-indexed) into a merged position/normal/uv/color list.
export class GeoBuilder {
  constructor(useColor = false) {
    this.pos = []; this.nor = []; this.uv = []; this.col = useColor ? [] : null;
    this.tmpBox = new THREE.BoxGeometry(1, 1, 1);
  }
  _base() {
    const g = this.tmpBox;
    return { p: g.attributes.position.array, n: g.attributes.normal.array, u: g.attributes.uv.array, idx: g.index.array };
  }
  quad(a, b, c, d, normal, color = [1, 1, 1], uvRect = [0, 0, 1, 1]) {
    // a=bottom-left, b=bottom-right, c=top-right, d=top-left (CCW seen from the normal side)
    const [u0, v0, u1, v1] = uvRect;
    const add = (p, u, v) => {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(normal[0], normal[1], normal[2]);
      this.uv.push(u, v);
      if (this.col) this.col.push(color[0], color[1], color[2]);
    };
    add(a, u0, v0); add(b, u1, v0); add(c, u1, v1);
    add(a, u0, v0); add(c, u1, v1); add(d, u0, v1);
  }
  addBox(cx, cy, cz, sx, sy, sz, color = [1, 1, 1], rotY = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    // Each face: [BL, BR, TR, TL] in CCW order when seen from outside.
    const faces = [
      [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0]],
      [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0]],
      [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [0, 1, 0]],
      [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [0, -1, 0]],
      [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
      [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]],
    ];
    const rot = (x, y, z) => [x * c + z * s, y, -x * s + z * c];
    for (const face of faces) {
      const pts = face.slice(0, 4).map(([x, y, z]) => { const r = rot(x, y, z); return [r[0] + cx, r[1] + cy, r[2] + cz]; });
      const nr = rot(face[4][0], face[4][1], face[4][2]);
      this.quad(pts[0], pts[1], pts[2], pts[3], nr, color);
    }
  }
  quadWorld(a, b, c, d, color = [1, 1, 1], normal = [0, 1, 0], uvRect = [0, 0, 1, 1]) {
    this.quad(a, b, c, d, normal, color, uvRect);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export function disposeObject(obj) {
  obj.traverse?.(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
      else o.material.dispose();
    }
  });
}
