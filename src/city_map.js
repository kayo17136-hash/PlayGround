import * as THREE from '../vendor/three.module.js';
import { WORLD } from './config.js';
import { makeCanvas, TAU } from './utils.js';

// ---------------------------------------------------------------------------
// Top-down painted city map (2048²). This single texture is draped over the
// sculptable terrain mesh, so roads, crosswalks, the roundabout and the plaza
// all deform together when the player reshapes the ground.
// ---------------------------------------------------------------------------
export function makeCityMapTexture(maxAniso = 4) {
  const S = 2048;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  const k = S / WORLD.size; // px per metre
  const X = x => (x + 70) * k;
  const Z = z => (z + 70) * k;
  const L = m => m * k;

  // Sidewalk checkerboard (4 m tiles).
  const tile = 4 * k;
  const nTiles = Math.ceil(S / tile);
  for (let iz = 0; iz < nTiles; iz++) {
    for (let ix = 0; ix < nTiles; ix++) {
      g.fillStyle = (ix + iz) % 2 === 0 ? '#d5d7da' : '#c9ccd2';
      g.fillRect(ix * tile, iz * tile, tile + 1, tile + 1);
    }
  }
  g.strokeStyle = 'rgba(140,148,162,0.32)';
  g.lineWidth = 1.5;
  for (let i = 0; i <= S; i += tile) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke();
  }
  // Soft vignette around the outer rim so the map feels finished.
  const rimG = g.createLinearGradient(0, 0, 0, S);
  rimG.addColorStop(0, 'rgba(70,82,105,0.16)'); rimG.addColorStop(0.06, 'rgba(70,82,105,0)');
  rimG.addColorStop(0.94, 'rgba(70,82,105,0)'); rimG.addColorStop(1, 'rgba(70,82,105,0.16)');
  g.fillStyle = rimG; g.fillRect(0, 0, S, S);

  const rect = (x0, z0, x1, z1, fill) => { g.fillStyle = fill; g.fillRect(X(x0), Z(z0), L(x1 - x0), L(z1 - z0)); };
  const line = (x0, z0, x1, z1, color, width, dash = []) => {
    g.save(); g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'butt'; g.setLineDash(dash.map(L));
    g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); g.restore();
  };
  const hSegs = [[-70, -41.6], [-34.4, -4.6], [4.6, 34.4], [41.6, 70]];
  const vSegs = hSegs;
  const ASPHALT = '#343b4c';

  // Roads: horizontal strips run full width; vertical strips fill the gaps.
  rect(-70, -3.6, 70, 3.6, ASPHALT); // tertiary z=0? (overwritten below by main)
  rect(-70, -41.6, 70, -34.4, ASPHALT);
  rect(-70, 34.4, 70, 41.6, ASPHALT);
  rect(-70, -4.6, 70, 4.6, ASPHALT); // main z=0
  for (const sx of [-38, 0, 38]) {
    const hw = sx === 0 ? 4.6 : 3.6;
    for (const [z0, z1] of vSegs) rect(sx - hw, z0, sx + hw, z1, ASPHALT);
  }
  // Subtle asphalt tyre bands & a few patches.
  for (const zc of [-38, 0, 38]) {
    const hw = zc === 0 ? 4.6 : 3.6;
    for (const off of [-hw * 0.55, -hw * 0.18, hw * 0.22, hw * 0.58]) {
      rect(-70, zc + off - 0.16, 70, zc + off + 0.16, 'rgba(255,255,255,0.025)');
    }
  }
  for (const xc of [-38, 0, 38]) {
    const hw = xc === 0 ? 4.6 : 3.6;
    for (const off of [-hw * 0.55, -hw * 0.15, hw * 0.25, hw * 0.6]) {
      for (const [z0, z1] of vSegs) rect(xc + off - 0.16, z0, xc + off + 0.16, z1, 'rgba(255,255,255,0.025)');
    }
  }
  let seed = 9182;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let i = 0; i < 900; i++) {
    const onH = rnd() < 0.5;
    const center = [-38, 0, 38][Math.floor(rnd() * 3)];
    const hw = center === 0 ? 4.4 : 3.4;
    const off = (rnd() * 2 - 1) * hw;
    const along = (rnd() * 2 - 1) * 68;
    g.fillStyle = rnd() < 0.5 ? 'rgba(15,18,28,0.10)' : 'rgba(200,210,230,0.045)';
    if (onH) g.fillRect(X(along), Z(center + off), L(0.3 + rnd() * 0.8), L(0.08));
    else g.fillRect(X(center + off), Z(along), L(0.08), L(0.3 + rnd() * 0.8));
  }

  // Road edge lines and lane paint, clipped to segments between intersections.
  const WHITE = 'rgba(244,244,236,0.82)';
  const YEL = 'rgba(246,196,74,0.92)';
  for (const zc of [-38, 0, 38]) {
    const hw = zc === 0 ? 4.6 : 3.6;
    for (const [a, b] of hSegs) {
      line(a, zc - hw + 0.34, b, zc - hw + 0.34, WHITE, L(0.11));
      line(a, zc + hw - 0.34, b, zc + hw - 0.34, WHITE, L(0.11));
      if (zc === 0) {
        line(a, -0.18, b, -0.18, YEL, L(0.16));
        line(a, 0.18, b, 0.18, YEL, L(0.16));
        for (const off of [-2.35, 2.35]) line(a, off, b, off, 'rgba(244,244,236,0.55)', L(0.09), [2.2, 2.6]);
      } else {
        line(a, zc, b, zc, 'rgba(244,244,236,0.72)', L(0.12), [2.4, 2.2]);
      }
    }
  }
  for (const xc of [-38, 0, 38]) {
    const hw = xc === 0 ? 4.6 : 3.6;
    for (const [a, b] of vSegs) {
      line(xc - hw + 0.34, a, xc - hw + 0.34, b, WHITE, L(0.11));
      line(xc + hw - 0.34, a, xc + hw - 0.34, b, WHITE, L(0.11));
      if (xc === 0) {
        line(-0.18, a, -0.18, b, YEL, L(0.16));
        line(0.18, a, 0.18, b, YEL, L(0.16));
        for (const off of [-2.35, 2.35]) line(off, a, off, b, 'rgba(244,244,236,0.55)', L(0.09), [2.2, 2.6]);
      } else {
        line(xc, a, xc, b, 'rgba(244,244,236,0.72)', L(0.12), [2.4, 2.2]);
      }
    }
  }

  // Intersection crosswalks and stop bars.
  const bar = (x0, z0, x1, z1) => rect(x0, z0, x1, z1, 'rgba(246,246,240,0.9)');
  for (const sx of [-38, 0, 38]) {
    for (const sz of [-38, 0, 38]) {
      if (sx === 0 && sz === 0) continue;
      const hwX = sx === 0 ? 4.6 : 3.6;
      const hwZ = sz === 0 ? 4.6 : 3.6;
      for (const dir of [-1, 1]) {
        // Crossing the horizontal road, east / west of the intersection.
        for (let i = 0; i < 4; i++) {
          const cx = sx + dir * (hwX + 1.05 + i * 0.92);
          bar(cx - 0.24, sz - hwZ + 0.5, cx + 0.24, sz + hwZ - 0.5);
        }
        // Crossing the vertical road, north / south of the intersection.
        for (let i = 0; i < 4; i++) {
          const cz = sz + dir * (hwZ + 1.05 + i * 0.92);
          bar(sx - hwX + 0.5, cz - 0.24, sx + hwX - 0.5, cz + 0.24);
        }
        // Stop bars (one per approach side).
        const sxStop = sx + dir * (hwX + 4.95);
        bar(sxStop - 0.16, sz + (dir > 0 ? 0.35 : -hwZ + 0.35), sxStop + 0.16, sz + (dir > 0 ? hwZ - 0.35 : -0.35));
        const szStop = sz + dir * (hwZ + 4.95);
        bar(sx + (dir > 0 ? 0.35 : -hwX + 0.35), szStop - 0.16, sx + (dir > 0 ? hwX - 0.35 : -0.35), szStop + 0.16);
      }
    }
  }

  // Roundabout asphalt (drawn over the main-road junction).
  const cx = X(0), cz = Z(0);
  g.fillStyle = ASPHALT;
  g.beginPath(); g.arc(cx, cz, L(WORLD.ringOuter), 0, TAU); g.fill();
  // ring texture bands
  g.strokeStyle = 'rgba(255,255,255,0.03)'; g.lineWidth = L(0.7);
  for (const rr of [16.3, 17.4, 18.5, 19.6]) { g.beginPath(); g.arc(cx, cz, L(rr), 0, TAU); g.stroke(); }
  // dashed circular lane guide at mid-ring
  g.save(); g.strokeStyle = 'rgba(246,246,238,0.78)'; g.lineWidth = L(0.16); g.setLineDash([L(1.5), L(1.5)]);
  g.beginPath(); g.arc(cx, cz, L(17.8), 0, TAU); g.stroke(); g.restore();
  // outer and inner solid edge lines
  g.strokeStyle = 'rgba(246,246,238,0.82)'; g.lineWidth = L(0.12);
  g.beginPath(); g.arc(cx, cz, L(19.95), 0, TAU); g.stroke();
  g.beginPath(); g.arc(cx, cz, L(15.62), 0, TAU); g.stroke();

  // Crosswalks across the ring at the four landmark approaches (45°,135°,225°,315°).
  for (const ang of [45, 135, 225, 315]) {
    const a = ang * Math.PI / 180;
    for (let i = 0; i < 4; i++) {
      const rr = 15.95 + i * 1.08;
      g.save();
      g.translate(cx + Math.cos(a) * L(rr), cz + Math.sin(a) * L(rr));
      g.rotate(a + Math.PI / 2);
      g.fillStyle = 'rgba(246,246,240,0.9)';
      g.fillRect(-L(1.05), -L(0.26), L(2.1), L(0.52));
      g.restore();
    }
  }
  // Small yield triangles at ring entries along the axes.
  for (const ang of [0, 90, 180, 270]) {
    const a = ang * Math.PI / 180;
    for (const off of [-2.3, 0, 2.3]) {
      const rr = 20.0;
      const tx = cx + Math.cos(a) * L(rr) - Math.sin(a) * L(off);
      const tz = cz + Math.sin(a) * L(rr) + Math.cos(a) * L(off);
      g.save(); g.translate(tx, tz); g.rotate(a + Math.PI / 2);
      g.fillStyle = 'rgba(246,246,238,0.78)';
      g.beginPath(); g.moveTo(0, L(0.75)); g.lineTo(L(0.42), L(-0.45)); g.lineTo(-L(0.42), L(-0.45)); g.closePath(); g.fill();
      g.restore();
    }
  }

  // -------------------------------------------------------------------------
  // Central plaza: round paved medallion with checker rings.
  // -------------------------------------------------------------------------
  const circle = (r, fill, stroke, lw = 0.1) => {
    g.beginPath(); g.arc(cx, cz, L(r), 0, TAU);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = L(lw); g.stroke(); }
  };
  circle(15.2, '#dedad2', '#9f9b95', 0.26);
  // walkway ring
  circle(14.72, '#e5e0d8');
  g.strokeStyle = 'rgba(160,152,142,0.55)'; g.lineWidth = L(0.07);
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * TAU;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * L(12.45), cz + Math.sin(a) * L(12.45));
    g.lineTo(cx + Math.cos(a) * L(15.05), cz + Math.sin(a) * L(15.05)); g.stroke();
  }
  circle(13.55, null, 'rgba(160,152,142,0.6)', 0.1);
  // central medallion
  circle(12.4, '#f3ddc8', '#b66a5c', 0.28);
  circle(11.7, '#f7e9d9');
  // radial checker rings
  const wedge = (r0, r1, a0, a1, fill) => {
    g.beginPath();
    g.arc(cx, cz, L(r1), a0, a1);
    g.arc(cx, cz, L(r0), a1, a0, true);
    g.closePath(); g.fillStyle = fill; g.fill();
  };
  const rings = [
    { r0: 8.35, r1: 9.35, n: 32, a: '#f6e4cf', b: '#e9cbae', off: 0 },
    { r0: 9.35, r1: 10.4, n: 32, a: '#eed6bd', b: '#f7e8d6', off: 1 },
    { r0: 10.4, r1: 11.42, n: 32, a: '#f6e4cf', b: '#e5c4a4', off: 0 },
  ];
  for (const rg of rings) {
    for (let i = 0; i < rg.n; i++) {
      const a0 = ((i + rg.off) / rg.n) * TAU;
      const a1 = ((i + 1 + rg.off * 0.0) / rg.n) * TAU;
      wedge(rg.r0, rg.r1, a0, a1 + 0.003, (i + rg.off) % 2 === 0 ? rg.a : rg.b);
    }
  }
  // thin ring joints
  g.strokeStyle = 'rgba(150,105,85,0.35)'; g.lineWidth = L(0.07);
  for (const rr of [8.35, 9.35, 10.4, 11.42]) { g.beginPath(); g.arc(cx, cz, L(rr), 0, TAU); g.stroke(); }
  circle(11.8, null, '#b86558', 0.5);
  // middle terracotta ring
  circle(8.02, '#c97b6b', '#a95a51', 0.2);
  circle(7.75, '#f4dfc9');
  // petal ring: alternating warm wedges
  for (let i = 0; i < 24; i++) {
    const a0 = (i / 24) * TAU, a1 = ((i + 1) / 24) * TAU + 0.004;
    wedge(4.55, 7.72, a0, a1, i % 2 === 0 ? '#f9ead8' : '#efd3b5');
  }
  circle(7.78, null, 'rgba(170,115,90,0.45)', 0.08);
  circle(6.15, null, 'rgba(170,115,90,0.35)', 0.07);
  // inner terracotta band and stone centre
  circle(4.55, '#c97767', '#a5544b', 0.22);
  circle(4.28, '#f2d5c0');
  circle(3.35, '#b8a895', '#8f7c6c', 0.2);
  circle(2.95, '#9d8d7c');
  circle(2.45, '#857667');
  // centre rosette
  g.save(); g.translate(cx, cz);
  for (let i = 0; i < 12; i++) {
    g.rotate(TAU / 12);
    g.fillStyle = i % 2 === 0 ? '#d6b78f' : '#e6cfaf';
    g.beginPath(); g.moveTo(L(1.0), 0); g.quadraticCurveTo(L(1.8), L(0.45), L(2.35), 0); g.quadraticCurveTo(L(1.8), -L(0.45), L(1.0), 0); g.fill();
  }
  g.restore();
  circle(1.0, '#b8865d');
  // outer decorative compass ticks on walkway ring
  g.save(); g.translate(cx, cz);
  for (let i = 0; i < 16; i++) {
    g.rotate(TAU / 16);
    g.fillStyle = 'rgba(165,120,100,0.55)';
    g.beginPath(); g.moveTo(L(12.55), L(-0.12)); g.lineTo(L(13.25), 0); g.lineTo(L(12.55), L(0.12)); g.closePath(); g.fill();
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// Register atlas: 2 columns × 16 rows of 4:1 cells (512×128) on a 1024×2048 canvas.
export function makeSignAtlas(items, maxAniso = 4) {
  const CW = 512, CH = 128, COLS = 2, ROWS = 16;
  const c = makeCanvas(CW * COLS, CH * ROWS);
  const g = c.getContext('2d');
  const font = `"Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  items.forEach((it, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const ox = col * CW, oy = row * CH;
    g.save();
    g.translate(ox, oy);
    g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    // background gradient
    const grad = g.createLinearGradient(0, 0, CW, CH);
    const base = it.bg || '#1f2b4d';
    grad.addColorStop(0, base);
    grad.addColorStop(0.55, base);
    grad.addColorStop(1, shadeHex(base, 0.28));
    g.fillStyle = grad; g.fillRect(0, 0, CW, CH);
    // inner highlight and border
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, CW, 10);
    g.strokeStyle = 'rgba(255,255,255,0.30)'; g.lineWidth = 5; g.strokeRect(4, 4, CW - 8, CH - 8);
    g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 3; g.strokeRect(10, 10, CW - 20, CH - 20);
    // left emblem disc
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.beginPath(); g.arc(70, 64, 43, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.42)'; g.lineWidth = 3;
    g.beginPath(); g.arc(70, 64, 43, 0, TAU); g.stroke();
    g.fillStyle = it.fg || '#ffffff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 52px ${font}`;
    g.fillText(it.icon || '◆', 70, 68);
    // right decorative chevrons
    g.globalAlpha = 0.16; g.fillStyle = it.fg || '#ffffff';
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.moveTo(CW - 42 + k * 11, 22); g.lineTo(CW - 22 + k * 11, 64); g.lineTo(CW - 42 + k * 11, 106);
      g.lineTo(CW - 36 + k * 11, 106); g.lineTo(CW - 16 + k * 11, 64); g.lineTo(CW - 36 + k * 11, 22); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    // main label: auto-fit
    const maxW = 352;
    let size = 46;
    g.font = `900 ${size}px ${font}`;
    while (g.measureText(it.text).width > maxW && size > 22) { size -= 2; g.font = `900 ${size}px ${font}`; }
    g.textAlign = 'center'; g.fillStyle = it.fg || '#ffffff';
    g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 4; g.shadowOffsetY = 2;
    g.fillText(it.text, 128 + maxW / 2, 57);
    g.shadowColor = 'transparent';
    // subtitle
    g.font = `700 19px ${font}`; g.fillStyle = it.fg || '#ffffff'; g.globalAlpha = 0.78;
    const sub = (it.sub || '').toUpperCase();
    g.fillText(sub, 128 + maxW / 2, 98);
    g.globalAlpha = 1;
    g.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return {
    texture: tex,
    rows: ROWS, cols: COLS,
    uvRect(i) {
      const col = i % COLS, row = Math.floor(i / COLS);
      const pad = 0.6 / CW, padV = 0.5 / CH;
      const u0 = col / COLS + pad, u1 = (col + 1) / COLS - pad;
      const vTop = 1 - row / ROWS - padV, vBot = 1 - (row + 1) / ROWS + padV;
      return [u0, vBot, u1, vTop];
    },
  };
}

function shadeHex(hex, f) {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.round(((n >> 16) & 255) * (1 + f) + 255 * f * 0.15);
  const gg = Math.round(((n >> 8) & 255) * (1 + f) + 255 * f * 0.15);
  const b = Math.round((n & 255) * (1 + f) + 255 * f * 0.15);
  return `rgb(${Math.min(255, r)},${Math.min(255, gg)},${Math.min(255, b)})`;
}

// Soft radial glow used for lamp pools on the ground and hit flashes.
export function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
