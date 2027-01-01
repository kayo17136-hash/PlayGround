import { WORLD } from './config.js';

const VX = [-42.8, -33.2, -5.8, 5.8, 33.2, 42.8];
const HZ = [-42.8, -33.2, -5.8, 5.8, 33.2, 42.8];
const R_OUT = 21.8;
const R_IN = 13.7;
const R_PLAZA = 10.4;

// Sidewalk navigation graph: 6×6 lane grid + roundabout rings + every door.
export class NavGraph {
  constructor() {
    this.nodes = [];
    this.adj = [];
    this.keys = new Map();
    this.plazaPoi = [];
    this.streetPoi = [];
    this.lanePoi = [];
  }

  addNode(x, z) {
    const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    if (this.keys.has(key)) return this.keys.get(key);
    const id = this.nodes.length;
    this.nodes.push({ id, x, z });
    this.adj.push([]);
    this.keys.set(key, id);
    return id;
  }

  addEdge(a, b, w) {
    if (a === b) return;
    const A = this.nodes[a], B = this.nodes[b];
    const d = w ?? Math.hypot(A.x - B.x, A.z - B.z);
    if (d < 1e-4) return;
    if (!this.adj[a].some(e => e.to === b)) this.adj[a].push({ to: b, w: d });
    if (!this.adj[b].some(e => e.to === a)) this.adj[b].push({ to: a, w: d });
  }

  chain(ids) {
    for (let i = 0; i < ids.length - 1; i++) this.addEdge(ids[i], ids[i + 1]);
  }

  build(city) {
    const hExtra = new Map(), vExtra = new Map();
    const pushExtra = (map, key, val) => {
      const k = key.toFixed(1);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(val);
    };
    // Bridges linking the ring road's outer sidewalk to the main street lanes.
    for (const z of [5.8, -5.8]) { pushExtra(hExtra, z, 21.8); pushExtra(hExtra, z, -21.8); }
    for (const x of [5.8, -5.8]) { pushExtra(vExtra, x, 21.8); pushExtra(vExtra, x, -21.8); }

    // Door anchors for the 24 outer buildings.
    for (const b of city.buildings) {
      if (b.landmark) continue;
      const dx = Math.sin(b.yaw), dz = Math.cos(b.yaw);
      const d = b.doorOut;
      if (Math.abs(dx) > Math.abs(dz)) {
        let best = null, bestD = Infinity;
        for (const v of VX) {
          const diff = (v - d.x) * dx;
          if (diff > -0.2 && Math.abs(v - d.x) < bestD) { bestD = Math.abs(v - d.x); best = v; }
        }
        b.navAnchor = { x: best, z: d.z };
        pushExtra(vExtra, best, d.z);
      } else {
        let best = null, bestD = Infinity;
        for (const v of HZ) {
          const diff = (v - d.z) * dz;
          if (diff > -0.2 && Math.abs(v - d.z) < bestD) { bestD = Math.abs(v - d.z); best = v; }
        }
        b.navAnchor = { x: d.x, z: best };
        pushExtra(hExtra, best, d.x);
      }
    }

    const dedupeSort = arr => Array.from(new Set(arr.map(v => +v.toFixed(3)))).sort((a, b) => a - b);

    // Lane grid.
    for (const z of HZ) {
      const xs = dedupeSort([-67.5, ...VX, 67.5, ...(hExtra.get(z.toFixed(1)) || [])]);
      const ids = xs.map(x => this.addNode(x, z));
      this.chain(ids);
      this.lanePoi.push(...ids);
    }
    for (const x of VX) {
      const zs = dedupeSort([-67.5, ...HZ, 67.5, ...(vExtra.get(x.toFixed(1)) || [])]);
      const ids = zs.map(z => this.addNode(x, z));
      this.chain(ids);
    }

    // Connect doors.
    for (const b of city.buildings) {
      const doorId = this.addNode(b.doorOut.x, b.doorOut.z);
      b.doorNodeId = doorId;
      if (b.landmark) {
        const k = ((Math.round(Math.atan2(b.z, b.x) / (Math.PI / 12)) % 24) + 24) % 24;
        b.angleK = k;
      } else {
        const anchorId = this.addNode(b.navAnchor.x, b.navAnchor.z);
        this.addEdge(doorId, anchorId);
      }
    }

    // Outer ring.
    const outer = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      outer.push(this.addNode(R_OUT * Math.cos(a), R_OUT * Math.sin(a)));
    }
    for (let k = 0; k < 24; k++) this.addEdge(outer[k], outer[(k + 1) % 24]);

    // Inner ring.
    const inner = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      inner.push(this.addNode(R_IN * Math.cos(a), R_IN * Math.sin(a)));
    }
    for (let k = 0; k < 24; k++) this.addEdge(inner[k], inner[(k + 1) % 24]);

    // Plaza ring (8 nodes, every 45°).
    const plaza = [];
    for (let j = 0; j < 8; j++) {
      const a = (j / 8) * Math.PI * 2;
      plaza.push(this.addNode(R_PLAZA * Math.cos(a), R_PLAZA * Math.sin(a)));
    }
    for (let j = 0; j < 8; j++) this.addEdge(plaza[j], plaza[(j + 1) % 8]);

    // Ring ↔ plaza connectors and landmark crosswalks.
    for (let k = 0; k < 24; k += 3) this.addEdge(inner[k], plaza[k / 3]);
    for (const k of [3, 9, 15, 21]) this.addEdge(outer[k], inner[k]);
    city.buildings.forEach(b => { if (b.landmark) this.addEdge(b.doorNodeId, outer[b.angleK]); });

    // Outer ring ↔ main road bridges.
    this.addEdge(outer[0], this.addNode(21.8, 5.8));
    this.addEdge(outer[0], this.addNode(21.8, -5.8));
    this.addEdge(outer[12], this.addNode(-21.8, 5.8));
    this.addEdge(outer[12], this.addNode(-21.8, -5.8));
    this.addEdge(outer[6], this.addNode(5.8, 21.8));
    this.addEdge(outer[6], this.addNode(-5.8, 21.8));
    this.addEdge(outer[18], this.addNode(5.8, -21.8));
    this.addEdge(outer[18], this.addNode(-5.8, -21.8));

    this.outerRing = outer;
    this.innerRing = inner;
    this.plazaRing = plaza;
    this.plazaPoi = [...plaza, ...inner];
    const laneSet = new Set(this.lanePoi);
    this.streetPoi = this.nodes.filter(n => laneSet.has(n.id)).map(n => n.id);

    // Precompute shortest paths lazily and cache them by from-to.
    this.pathCache = new Map();
    return this;
  }

  path(from, to) {
    if (from === to) return [from];
    const cacheKey = `${from}>${to}`;
    const cached = this.pathCache.get(cacheKey);
    if (cached) return cached;
    const n = this.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    dist[from] = 0;
    for (let iter = 0; iter < n; iter++) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) break;
      if (u === to) break;
      done[u] = 1;
      for (const e of this.adj[u]) {
        const nd = dist[u] + e.w;
        if (nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; }
      }
    }
    if (!isFinite(dist[to])) return [];
    const out = [];
    for (let v = to; v !== -1; v = prev[v]) out.push(v);
    out.reverse();
    if (this.pathCache.size > 600) this.pathCache.clear();
    this.pathCache.set(cacheKey, out);
    return out;
  }

  nearest(x, z, filter) {
    let best = -1, bd = Infinity;
    for (const n of this.nodes) {
      if (filter && !filter(n)) continue;
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bd) { bd = d; best = n.id; }
    }
    return best;
  }
}
