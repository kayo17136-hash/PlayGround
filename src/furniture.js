import * as THREE from '../vendor/three.module.js';
import { clamp } from './utils.js';

// 1.8 m scale interior furniture. Every item is a pure instanced primitive so a
// whole city of interiors costs only three draw calls. Items are laid out
// against the inner walls, leaving doors, the stairwell footprint and every
// NPC work slot unobstructed. Furniture is only rendered while the camera is
// near the building (same WORLD.interiorRange as the interior shell).

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

const C = {
  white: '#f4f6f8', cream: '#efe5d5', pale: '#dfe6ee', metal: '#9ba6b6', dark: '#2d3442',
  steel: '#6f7c8e', wood: '#8a5a3b', darkWood: '#5c3b28', lightWood: '#b98c60',
  black: '#20252f', screen: '#6fd6ff', blanket: '#6fa3c7', pillow: '#ffffff',
  red: '#d64d43', teal: '#2aa89d', blue: '#3f6fb5', green: '#4b9a62',
  gold: '#d9b357', cardboard: '#c69a68', orange: '#e58a3c', pink: '#d97a9c',
  purple: '#8c6fc0', glass: '#bfe9f3',
  fabric: '#6f86a8', fabricDark: '#4f6482', marble: '#e6e9ee',
};

const BOX = (color, x, y, z, sx, sy, sz, rot = 0, shape = 'box') => ({ shape, color, x, y, z, sx, sy, sz, rot });
const CYL = (color, x, y, z, sx, sy, sz, rot = 0) => BOX(color, x, y, z, sx, sy, sz, rot, 'cyl');
const SPH = (color, x, y, z, sx, sy, sz) => BOX(color, x, y, z, sx, sy, sz, 0, 'sph');

const DEFS = {
  bed: {
    w: 1.14, d: 2.04,
    parts: () => [
      BOX(C.darkWood, 0, 0.2, 0, 1.1, 0.3, 2.0),
      BOX(C.white, 0, 0.43, 0, 1.04, 0.2, 1.9),
      BOX(C.cream, 0, 0.56, -0.7, 0.8, 0.14, 0.42),
      BOX(C.blanket, 0, 0.53, 0.42, 1.02, 0.12, 1.0),
      BOX(C.darkWood, 0, 0.54, -1.0, 1.12, 0.82, 0.12),
      BOX(C.darkWood, 0, 0.54, 1.0, 1.12, 0.42, 0.12),
    ],
  },
  sofa: {
    w: 1.84, d: 0.88,
    parts: () => [
      BOX(C.fabric, 0, 0.24, 0, 1.78, 0.44, 0.82),
      BOX(C.fabricDark, 0, 0.56, -0.34, 1.76, 0.62, 0.18),
      BOX(C.fabricDark, -0.85, 0.4, 0, 0.16, 0.56, 0.82),
      BOX(C.fabricDark, 0.85, 0.4, 0, 0.16, 0.56, 0.82),
      BOX(C.pillow, -0.4, 0.5, 0.05, 0.62, 0.2, 0.6),
      BOX(C.cream, 0.4, 0.5, 0.05, 0.62, 0.2, 0.6),
      BOX(C.darkWood, -0.7, 0.05, 0, 0.12, 0.1, 0.12),
      BOX(C.darkWood, 0.7, 0.05, 0, 0.12, 0.1, 0.12),
    ],
  },
  coffeeTable: {
    w: 1.0, d: 0.6,
    parts: () => [
      BOX(C.lightWood, 0, 0.42, 0, 1.0, 0.08, 0.58),
      BOX(C.lightWood, 0, 0.22, 0, 0.84, 0.06, 0.44),
      BOX(C.darkWood, -0.42, 0.21, -0.23, 0.08, 0.42, 0.08),
      BOX(C.darkWood, 0.42, 0.21, -0.23, 0.08, 0.42, 0.08),
      BOX(C.darkWood, -0.42, 0.21, 0.23, 0.08, 0.42, 0.08),
      BOX(C.darkWood, 0.42, 0.21, 0.23, 0.08, 0.42, 0.08),
    ],
  },
  diningSet: {
    w: 1.38, d: 1.78,
    parts: () => [
      BOX(C.lightWood, 0, 0.75, 0, 1.32, 0.08, 0.84),
      BOX(C.darkWood, -0.56, 0.37, -0.32, 0.08, 0.74, 0.08),
      BOX(C.darkWood, 0.56, 0.37, -0.32, 0.08, 0.74, 0.08),
      BOX(C.darkWood, -0.56, 0.37, 0.32, 0.08, 0.74, 0.08),
      BOX(C.darkWood, 0.56, 0.37, 0.32, 0.08, 0.74, 0.08),
      BOX(C.fabric, -0.32, 0.46, 0.72, 0.44, 0.08, 0.44),
      BOX(C.fabricDark, -0.32, 0.72, 0.92, 0.44, 0.52, 0.08),
      BOX(C.fabric, 0.32, 0.46, 0.72, 0.44, 0.08, 0.44),
      BOX(C.fabricDark, 0.32, 0.72, 0.92, 0.44, 0.52, 0.08),
      BOX(C.fabric, -0.32, 0.46, -0.72, 0.44, 0.08, 0.44),
      BOX(C.fabricDark, -0.32, 0.72, -0.92, 0.44, 0.52, 0.08),
      BOX(C.fabric, 0.32, 0.46, -0.72, 0.44, 0.08, 0.44),
      BOX(C.fabricDark, 0.32, 0.72, -0.92, 0.44, 0.52, 0.08),
      CYL(C.teal, 0, 0.84, 0, 0.2, 0.1, 0.2),
    ],
  },
  wardrobe: {
    w: 1.16, d: 0.58,
    parts: () => [
      BOX(C.wood, 0, 0.95, 0, 1.14, 1.9, 0.56),
      BOX(C.darkWood, 0, 0.95, 0.29, 0.03, 1.82, 0.03),
      BOX(C.gold, -0.06, 0.95, 0.3, 0.04, 0.26, 0.04),
      BOX(C.gold, 0.06, 0.95, 0.3, 0.04, 0.26, 0.04),
      BOX(C.darkWood, 0, 1.88, 0, 1.18, 0.08, 0.6),
    ],
  },
  counter: {
    w: 1.82, d: 0.66,
    parts: () => [
      BOX(C.cream, 0, 0.46, 0, 1.8, 0.86, 0.62),
      BOX(C.marble, 0, 0.92, 0, 1.84, 0.08, 0.66),
      BOX(C.metal, -0.38, 0.98, 0, 0.52, 0.04, 0.4),
      CYL(C.metal, -0.38, 1.12, -0.16, 0.07, 0.32, 0.07),
      BOX(C.glass, 0.42, 0.56, 0.32, 0.62, 0.5, 0.03),
      BOX(C.dark, -0.46, 0.82, 0.32, 0.3, 0.04, 0.03),
      BOX(C.dark, 0.14, 0.82, 0.32, 0.3, 0.04, 0.03),
    ],
  },
  fridge: {
    w: 0.74, d: 0.74,
    parts: () => [
      BOX(C.pale, 0, 0.92, 0, 0.72, 1.84, 0.7),
      BOX(C.metal, 0, 1.18, 0.36, 0.68, 0.03, 0.02),
      BOX(C.metal, 0.26, 1.0, 0.37, 0.05, 0.35, 0.04),
      BOX(C.metal, 0.26, 1.58, 0.37, 0.05, 0.35, 0.04),
    ],
  },
  lamp: {
    w: 0.4, d: 0.4,
    parts: () => [
      CYL(C.dark, 0, 0.04, 0, 0.36, 0.08, 0.36),
      CYL(C.steel, 0, 0.8, 0, 0.07, 1.5, 0.07),
      CYL(C.cream, 0, 1.64, 0, 0.48, 0.42, 0.48),
    ],
  },
  tvUnit: {
    w: 1.2, d: 0.42,
    parts: () => [
      BOX(C.darkWood, 0, 0.28, 0, 1.16, 0.52, 0.4),
      BOX(C.darkWood, -0.38, 0.2, 0.21, 0.36, 0.28, 0.03),
      BOX(C.darkWood, 0.0, 0.2, 0.21, 0.36, 0.28, 0.03),
      BOX(C.darkWood, 0.38, 0.2, 0.21, 0.36, 0.28, 0.03),
      BOX(C.black, 0, 1.05, 0, 1.14, 0.68, 0.08),
      BOX(C.screen, 0, 1.05, 0.05, 1.04, 0.58, 0.02),
      BOX(C.dark, 0, 0.66, 0, 0.3, 0.24, 0.22),
    ],
  },
  officeDesk: {
    w: 1.54, d: 1.34,
    parts: () => [
      BOX(C.lightWood, 0, 0.75, 0, 1.5, 0.08, 0.76),
      BOX(C.metal, -0.66, 0.37, -0.28, 0.08, 0.74, 0.64),
      BOX(C.darkWood, 0.5, 0.35, -0.24, 0.44, 0.68, 0.56),
      BOX(C.metal, 0.5, 0.42, 0.05, 0.3, 0.05, 0.03),
      BOX(C.black, 0, 1.08, -0.22, 0.9, 0.52, 0.06),
      BOX(C.screen, 0, 1.08, -0.18, 0.82, 0.44, 0.03),
      BOX(C.dark, 0, 0.82, -0.22, 0.18, 0.12, 0.16),
      BOX(C.dark, 0.05, 0.81, 0.16, 0.48, 0.04, 0.18),
      BOX(C.fabricDark, 0, 0.46, 0.72, 0.46, 0.08, 0.46),
      BOX(C.fabricDark, 0, 0.72, 0.92, 0.46, 0.52, 0.08),
      BOX(C.dark, 0, 0.22, 0.72, 0.08, 0.44, 0.08),
    ],
  },
  examBed: {
    w: 1.08, d: 2.06,
    parts: () => [
      BOX(C.metal, 0, 0.22, 0, 1.0, 0.26, 1.94),
      BOX(C.white, 0, 0.44, 0, 1.04, 0.2, 2.0),
      BOX(C.pillow, 0, 0.58, -0.72, 0.8, 0.12, 0.42),
      BOX(C.teal, 0, 0.55, 0.4, 1.0, 0.1, 0.92),
      BOX(C.metal, -0.54, 0.58, 0, 0.05, 0.44, 1.92),
      BOX(C.metal, 0.54, 0.58, 0, 0.05, 0.44, 1.92),
      CYL(C.white, 0, 0.34, -1.02, 0.5, 0.06, 0.5),
    ],
  },
  medicalCart: {
    w: 0.66, d: 0.52,
    parts: () => [
      BOX(C.white, 0, 0.5, 0, 0.62, 0.86, 0.48),
      BOX(C.teal, 0, 0.48, 0.25, 0.58, 0.14, 0.03),
      BOX(C.teal, 0, 0.7, 0.25, 0.58, 0.14, 0.03),
      BOX(C.metal, 0, 0.96, 0, 0.66, 0.06, 0.52),
      BOX(C.screen, -0.12, 1.12, 0, 0.28, 0.2, 0.06),
      BOX(C.white, 0.18, 1.06, 0.05, 0.14, 0.14, 0.14),
    ],
  },
  cabinet: {
    w: 0.96, d: 0.54,
    parts: () => [
      BOX(C.pale, 0, 0.64, 0, 0.94, 1.24, 0.5),
      BOX(C.metal, 0, 0.46, 0.26, 0.78, 0.03, 0.03),
      BOX(C.metal, 0, 0.72, 0.26, 0.78, 0.03, 0.03),
      BOX(C.metal, 0, 0.98, 0.26, 0.78, 0.03, 0.03),
      BOX(C.dark, 0, 0.86, 0.27, 0.06, 0.14, 0.03),
    ],
  },
  locker: {
    w: 0.6, d: 0.54,
    parts: () => [
      BOX(C.blue, 0, 0.96, 0, 0.58, 1.9, 0.52),
      BOX(C.dark, 0, 1.78, 0.27, 0.4, 0.04, 0.03),
      BOX(C.dark, 0, 1.68, 0.27, 0.4, 0.04, 0.03),
      BOX(C.metal, 0.2, 0.98, 0.27, 0.05, 0.2, 0.04),
    ],
  },
  bench: {
    w: 1.46, d: 0.48,
    parts: () => [
      BOX(C.lightWood, 0, 0.44, 0, 1.42, 0.08, 0.44),
      BOX(C.metal, -0.58, 0.2, 0, 0.08, 0.4, 0.36),
      BOX(C.metal, 0.58, 0.2, 0, 0.08, 0.4, 0.36),
    ],
  },
  shelf: {
    w: 1.62, d: 0.54,
    parts: () => {
      const parts = [
        BOX(C.pale, 0, 0.94, 0, 1.6, 1.84, 0.5),
        BOX(C.dark, -0.8, 0.94, 0.02, 0.04, 1.84, 0.52),
        BOX(C.dark, 0.8, 0.94, 0.02, 0.04, 1.84, 0.52),
        BOX(C.dark, 0, 1.86, 0.02, 1.64, 0.05, 0.54),
        BOX(C.dark, 0, 0.03, 0.02, 1.64, 0.06, 0.54),
        BOX(C.dark, 0, 0.48, 0.03, 1.56, 0.04, 0.46),
        BOX(C.dark, 0, 0.92, 0.03, 1.56, 0.04, 0.46),
        BOX(C.dark, 0, 1.36, 0.03, 1.56, 0.04, 0.46),
      ];
      const goods = [C.red, C.gold, C.teal, C.pink, C.blue, C.green, C.orange, C.purple];
      for (let row = 0; row < 4; row++) {
        const y = 0.62 + row * 0.44;
        for (let k = 0; k < 5; k++) {
          const x = -0.6 + k * 0.3;
          const h = 0.16 + ((k * 7 + row * 3) % 3) * 0.05;
          parts.push(BOX(goods[(k + row * 3) % goods.length], x, y - 0.16 + h / 2, 0.24, 0.24, h, 0.16));
        }
      }
      return parts;
    },
  },
  checkout: {
    w: 1.68, d: 0.74,
    parts: () => [
      BOX(C.lightWood, 0, 0.46, 0, 1.64, 0.88, 0.68),
      BOX(C.dark, 0, 0.94, 0, 1.68, 0.08, 0.74),
      BOX(C.dark, 0.42, 1.14, 0, 0.42, 0.32, 0.32),
      BOX(C.screen, 0.42, 1.26, 0.17, 0.3, 0.16, 0.03),
      BOX(C.blue, -0.42, 1.08, 0, 0.42, 0.2, 0.36),
      BOX(C.cardboard, -0.42, 1.2, 0.02, 0.34, 0.08, 0.28),
    ],
  },
  kitchenStove: {
    w: 1.48, d: 0.74,
    parts: () => [
      BOX(C.pale, 0, 0.44, 0, 1.44, 0.84, 0.68),
      BOX(C.dark, 0, 0.9, 0, 1.48, 0.08, 0.72),
      CYL(C.black, -0.36, 0.96, -0.14, 0.34, 0.04, 0.34),
      CYL(C.black, 0.36, 0.96, -0.14, 0.34, 0.04, 0.34),
      CYL(C.black, -0.36, 0.96, 0.18, 0.3, 0.04, 0.3),
      CYL(C.black, 0.36, 0.96, 0.18, 0.3, 0.04, 0.3),
      BOX(C.metal, 0, 1.02, 0.12, 0.52, 0.05, 0.36),
      BOX(C.red, 0, 1.66, -0.28, 1.44, 0.72, 0.14),
    ],
  },
  diningSquare: {
    w: 1.42, d: 1.72,
    parts: () => [
      BOX(C.darkWood, 0, 0.74, 0, 0.94, 0.08, 0.94),
      BOX(C.dark, 0, 0.37, 0, 0.14, 0.74, 0.14),
      CYL(C.white, 0, 0.84, 0, 0.28, 0.08, 0.28),
      BOX(C.fabric, 0, 0.46, 0.72, 0.46, 0.08, 0.44),
      BOX(C.fabricDark, 0, 0.72, 0.92, 0.46, 0.52, 0.08),
      BOX(C.fabric, 0, 0.46, -0.72, 0.46, 0.08, 0.44),
      BOX(C.fabricDark, 0, 0.72, -0.92, 0.46, 0.52, 0.08),
    ],
  },
  barCounter: {
    w: 2.02, d: 0.64,
    parts: () => [
      BOX(C.darkWood, 0, 0.54, 0, 2.0, 1.06, 0.6),
      BOX(C.gold, 0, 1.09, 0, 2.04, 0.08, 0.64),
      BOX(C.lightWood, 0, 0.3, 0.31, 1.86, 0.06, 0.03),
      CYL(C.red, -0.7, 1.2, 0, 0.12, 0.24, 0.12),
      CYL(C.teal, -0.4, 1.2, 0.02, 0.12, 0.24, 0.12),
      BOX(C.pale, 0.42, 1.2, 0, 0.34, 0.22, 0.24),
    ],
  },
  vault: {
    w: 1.62, d: 1.04,
    parts: () => [
      BOX(C.steel, 0, 1.12, 0, 1.5, 2.24, 0.96),
      CYL(C.metal, 0, 1.12, 0.52, 0.94, 0.16, 0.94, Math.PI / 2),
      CYL(C.gold, 0, 1.12, 0.64, 0.24, 0.14, 0.24, Math.PI / 2),
      BOX(C.dark, -0.54, 1.12, 0.51, 0.18, 0.4, 0.08),
      BOX(C.gold, 0.42, 2.12, 0.2, 0.5, 0.1, 0.36),
    ],
  },
  atm: {
    w: 0.76, d: 0.66,
    parts: () => [
      BOX(C.steel, 0, 0.8, 0, 0.7, 1.58, 0.6),
      BOX(C.screen, 0, 1.12, 0.31, 0.44, 0.3, 0.03),
      BOX(C.dark, 0, 0.9, 0.32, 0.52, 0.16, 0.05),
      BOX(C.green, 0, 1.44, 0.31, 0.46, 0.1, 0.03),
    ],
  },
  waterCooler: {
    w: 0.44, d: 0.44,
    parts: () => [
      BOX(C.pale, 0, 0.48, 0, 0.4, 0.96, 0.4),
      CYL(C.glass, 0, 1.22, 0, 0.34, 0.52, 0.34),
      BOX(C.blue, 0, 0.72, 0.21, 0.16, 0.06, 0.04),
    ],
  },
  clothesRack: {
    w: 1.48, d: 0.54,
    parts: () => {
      const parts = [
        BOX(C.metal, 0, 1.66, 0, 1.44, 0.06, 0.06),
        BOX(C.metal, -0.7, 0.86, 0, 0.06, 1.6, 0.06),
        BOX(C.metal, 0.7, 0.86, 0, 0.06, 1.6, 0.06),
        BOX(C.metal, -0.7, 0.06, 0, 0.14, 0.1, 0.44),
        BOX(C.metal, 0.7, 0.06, 0, 0.14, 0.1, 0.44),
      ];
      const clothes = [C.red, C.pink, C.blue, C.teal, C.gold, C.purple, C.green];
      for (let k = 0; k < 7; k++) parts.push(BOX(clothes[k], -0.54 + k * 0.18, 1.14, 0, 0.14, 0.86, 0.34));
      return parts;
    },
  },
  displayStand: {
    w: 1.48, d: 0.86,
    parts: () => [
      BOX(C.pale, 0, 0.44, 0, 1.44, 0.84, 0.8),
      BOX(C.dark, 0, 0.9, 0, 1.48, 0.08, 0.84),
      BOX(C.screen, -0.36, 1.22, -0.05, 0.5, 0.5, 0.08),
      BOX(C.black, 0.3, 1.04, 0, 0.42, 0.2, 0.34),
      BOX(C.red, 0.3, 1.18, 0, 0.28, 0.08, 0.2),
      BOX(C.white, -0.36, 0.98, 0, 0.1, 0.16, 0.12),
    ],
  },
};

const LAYOUTS = {
  house: ['bed', 'wardrobe', 'sofa', 'coffeeTable', 'diningSet', 'tvUnit', 'counter', 'fridge', 'lamp'],
  apartment: ['sofa', 'coffeeTable', 'tvUnit', 'diningSet', 'counter', 'fridge', 'lamp'],
  apartment2: ['sofa', 'coffeeTable', 'tvUnit', 'diningSet', 'counter', 'fridge', 'lamp'],
  hospital: ['examBed', 'examBed', 'medicalCart', 'cabinet', 'receptionDesk', 'officeDesk', 'bench', 'waterCooler', 'lamp'],
  clinic: ['examBed', 'medicalCart', 'receptionDesk', 'cabinet', 'bench', 'waterCooler'],
  skyscraper: ['officeDesk', 'officeDesk', 'officeDesk', 'officeDesk', 'cabinet', 'waterCooler', 'lamp', 'bench'],
  bank: ['bankCounter', 'bankCounter', 'officeDesk', 'officeDesk', 'vault', 'atm', 'waterCooler', 'cabinet'],
  police: ['officeDesk', 'officeDesk', 'locker', 'locker', 'cabinet', 'bench', 'waterCooler', 'receptionDesk'],
  fire: ['locker', 'locker', 'locker', 'bench', 'cabinet', 'officeDesk', 'waterCooler'],
  restaurant: ['kitchenStove', 'counter', 'counter', 'fridge', 'barCounter', 'diningSquare', 'diningSquare', 'diningSquare', 'bench'],
  cafe: ['barCounter', 'counter', 'counter', 'fridge', 'diningSquare', 'diningSquare', 'shelf', 'bench'],
  market: ['shelf', 'shelf', 'shelf', 'shelf', 'shelf', 'checkout', 'checkout', 'cabinet'],
  pharmacy: ['shelf', 'shelf', 'shelf', 'checkout', 'cabinet', 'bench'],
  fashion: ['clothesRack', 'clothesRack', 'clothesRack', 'shelf', 'checkout', 'bench', 'cabinet'],
  electronics: ['shelf', 'shelf', 'displayStand', 'displayStand', 'checkout', 'cabinet'],
  bookshop: ['shelf', 'shelf', 'shelf', 'shelf', 'checkout', 'bench', 'officeDesk'],
  dealership: ['officeDesk', 'displayStand', 'displayStand', 'shelf', 'checkout', 'cabinet'],
};

// Alias receptionDesk / bankCounter to the desk/counter definitions with a few
// extra pieces so every listed archetype has a distinct silhouette.
DEFS.receptionDesk = {
  w: 1.92, d: 0.76,
  parts: () => [
    BOX(C.pale, 0, 0.52, 0, 1.9, 1.0, 0.7),
    BOX(C.teal, 0, 1.05, 0, 1.96, 0.08, 0.76),
    BOX(C.black, 0, 1.26, -0.06, 0.62, 0.36, 0.08),
    BOX(C.screen, 0, 1.26, -0.01, 0.54, 0.28, 0.03),
    BOX(C.dark, 0.32, 1.14, 0.14, 0.34, 0.04, 0.16),
    BOX(C.white, -0.56, 1.12, 0.08, 0.28, 0.06, 0.2),
  ],
};
DEFS.bankCounter = {
  w: 2.42, d: 0.78,
  parts: () => [
    BOX(C.darkWood, 0, 0.52, 0, 2.4, 1.02, 0.72),
    BOX(C.gold, 0, 1.06, 0, 2.46, 0.09, 0.8),
    BOX(C.white, 0, 1.34, -0.06, 1.24, 0.48, 0.06),
    BOX(C.glass, 0, 1.34, -0.02, 1.16, 0.4, 0.03),
    BOX(C.black, -0.62, 1.24, 0.1, 0.36, 0.32, 0.22),
    BOX(C.screen, -0.62, 1.4, 0.12, 0.26, 0.14, 0.03),
    BOX(C.gold, 0.52, 1.13, 0.22, 0.42, 0.08, 0.2),
  ],
};

function rectsOverlap(a, b, pad = 0.1) {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
}
function circleHitsRect(c, r, pad = 0.08) {
  const cx = clamp(c.x, r.x0 - pad, r.x1 + pad);
  const cz = clamp(c.z, r.z0 - pad, r.z1 + pad);
  return (c.x - cx) ** 2 + (c.z - cz) ** 2 < (c.r + pad) ** 2;
}

function makeContext(b) {
  const t = b.t, half = b.size / 2 - t;
  const innerMin = -half, innerMax = half;
  const baseObstacles = [];
  // front door corridor, all floors near the entrance
  baseObstacles.push({
    x0: -b.doorW / 2 - 0.4, x1: b.doorW / 2 + 0.4,
    z0: innerMax - 2.1, z1: innerMax + 1.0,
  });
  const stairs = [];
  if (b.stairwell) {
    const fp = b.stairwell.footprint;
    stairs.push({ x0: fp.x0 - 0.28, x1: fp.x1 + 0.28, z0: fp.z0 - 0.28, z1: fp.z1 + 0.28 });
  }
  const slots = (b.workSlots || []).map(s => ({ x: s.lx, z: s.lz, r: 0.68 }));
  return { innerMin, innerMax, baseObstacles, stairs, slots };
}

function collectItems(b, items) {
  const ctx = makeContext(b);
  const placedByFloor = new Map();
  const getFloor = k => {
    if (!placedByFloor.has(k)) placedByFloor.set(k, []);
    return placedByFloor.get(k);
  };
  const floorY = k => (k === 0 ? 0.16 : b.levels[k]);

  function tryPlace(defName, floorIdx) {
    const def = DEFS[defName];
    if (!def) return false;
    const k = floorIdx ?? 0;
    const floorObstacles = getFloor(k);
    const fixed = ctx.baseObstacles.concat(ctx.stairs);
    const margin = 0.14;
    const lo = ctx.innerMin + margin, hi = ctx.innerMax - margin;
    // Candidate positions along each wall. Shuffle walls deterministically so
    // large items find a wall and small ones fill remaining gaps.
    const seed = b.index * 37 + items.length * 11 + k * 5;
    const walls = ['back', 'left', 'right', 'front'];
    for (let wi = 0; wi < walls.length; wi++) {
      const wall = walls[(wi + seed) % walls.length];
      const depth = def.d;
      const along = def.w;
      const isXWall = wall === 'back' || wall === 'front';
      const wallLen = (isXWall ? hi - lo : hi - lo) - along;
      if (wallLen < -0.01) continue;
      const steps = Math.max(1, Math.floor(wallLen / 0.35));
      for (let si = 0; si <= steps; si++) {
        const frac = (si + ((seed * 7 + wi * 3) % 11) / 11) / Math.max(1, steps);
        const pos = lo + along / 2 + clamp(frac, 0, 1) * Math.max(0, wallLen);
        let cx, cz, rot;
        if (wall === 'back') { cx = pos; cz = ctx.innerMin + depth / 2 + 0.08; rot = 0; }
        else if (wall === 'left') { cx = ctx.innerMin + depth / 2 + 0.08; cz = pos; rot = Math.PI / 2; }
        else if (wall === 'right') { cx = ctx.innerMax - depth / 2 - 0.08; cz = pos; rot = -Math.PI / 2; }
        else { cx = pos; cz = ctx.innerMax - depth / 2 - 0.08; rot = Math.PI; }
        const halfW = (isXWall ? def.w : def.d) / 2;
        const halfD = (isXWall ? def.d : def.w) / 2;
        const rect = { x0: cx - halfW, x1: cx + halfW, z0: cz - halfD, z1: cz + halfD };
        if (rect.x0 < lo - 0.02 || rect.x1 > hi + 0.02 || rect.z0 < ctx.innerMin + 0.02 || rect.z1 > ctx.innerMax - 0.02) continue;
        let blocked = false;
        for (const o of fixed) if (rectsOverlap(rect, o, 0.04)) { blocked = true; break; }
        if (k === 0) {
          for (const s of ctx.slots) if (circleHitsRect(s, rect, 0.02)) { blocked = true; break; }
        }
        if (blocked) continue;
        for (const o of floorObstacles) if (rectsOverlap(rect, o, 0.08)) { blocked = true; break; }
        if (blocked) continue;
        // Place the furniture piece.
        floorObstacles.push(rect);
        const baseY = floorY(k);
        const parts = def.parts();
        for (const p of parts) {
          const cos = Math.cos(rot), sin = Math.sin(rot);
          const px = cx + p.x * cos + p.z * sin;
          const pz = cz - p.x * sin + p.z * cos;
          const local = new THREE.Matrix4().compose(
            new THREE.Vector3(px, baseY + p.y, pz),
            new THREE.Quaternion().setFromAxisAngle(UP, rot + (p.rot || 0)),
            new THREE.Vector3(p.sx, p.sy, p.sz),
          );
          const world = new THREE.Matrix4().multiplyMatrices(b.matrix, local);
          items.push({ building: b.index, shape: p.shape, color: p.color, baseMatrix: world, floor: k });
        }
        return true;
      }
    }
    return false;
  }

  return { tryPlace };
}

function typeLayout(b) {
  const base = LAYOUTS[b.type] || (b.home ? LAYOUTS.house : LAYOUTS.skyscraper);
  return base;
}

export function initFurniture(city) {
  const items = [];
  for (const b of city.buildings) {
    const defs = typeLayout(b);
    const ctx = collectItems(b, items);
    for (const name of defs) ctx.tryPlace(name, 0);
    // Upper storeys get a lighter set of function-appropriate furniture.
    if (b.floors > 1) {
      let upper;
      if (b.type === 'hospital' || b.type === 'clinic') upper = ['examBed', 'cabinet'];
      else if (b.type === 'bank') upper = ['officeDesk', 'cabinet'];
      else if (b.type === 'police') upper = ['officeDesk', 'locker', 'cabinet'];
      else if (b.type === 'fire') upper = ['locker', 'bench', 'cabinet'];
      else if (b.type === 'skyscraper') upper = ['officeDesk', 'officeDesk', 'cabinet'];
      else if (b.type === 'restaurant' || b.type === 'cafe') upper = ['diningSquare', 'diningSquare'];
      else if (b.type === 'apartment' || b.type === 'apartment2') upper = ['bed', 'wardrobe'];
      else if (b.home) upper = ['bed', 'wardrobe'];
      else upper = ['shelf', 'checkout'];
      const maxUpper = Math.min(b.floors - 1, b.type === 'skyscraper' ? 6 : 3);
      for (let k = 1; k <= maxUpper; k++) {
        for (const name of upper) ctx.tryPlace(name, k);
      }
    }
  }

  const geos = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    sph: new THREE.SphereGeometry(0.5, 8, 6),
  };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const batches = {};
  const byBuilding = city.buildings.map(() => ({ box: [], cyl: [], sph: [], state: '' }));
  for (const shape of ['box', 'cyl', 'sph']) {
    const recs = [];
    for (const it of items) {
      if (it.shape !== shape) continue;
      const idx = recs.length;
      recs.push(it);
      byBuilding[it.building][shape].push(idx);
    }
    const mesh = new THREE.InstancedMesh(geos[shape], mat, Math.max(1, recs.length));
    mesh.frustumCulled = false;
    mesh.count = recs.length;
    recs.forEach((rec, i) => {
      mesh.setMatrixAt(i, rec.baseMatrix);
      mesh.setColorAt(i, _c.set(rec.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = `Furniture_${shape}`;
    city.scene.add(mesh);
    batches[shape] = { mesh, recs };
  }
  city.furniture = { batches, byBuilding, items, maxRange: 24 };
  city.stats.furniture = items.length;
  for (const b of city.buildings) b.furnitureState = { visible: true, reveal: 1 };
}

// Show/hide (and progressively reveal) a single building's furniture.
export function setFurnitureState(city, b, visible, reveal = 1) {
  const f = city.furniture;
  if (!f) return;
  const key = visible ? `${Math.round(clamp(reveal, 0, 1) * 1000)}` : 'hidden';
  const slot = f.byBuilding[b.index];
  if (!slot || slot.state === key) return;
  slot.state = key;
  let anyDirty = false;
  for (const shape of ['box', 'cyl', 'sph']) {
    const batch = f.batches[shape];
    if (!batch) continue;
    const ids = slot[shape];
    if (!ids.length) continue;
    const count = visible ? Math.ceil(clamp(reveal, 0, 1) * ids.length) : 0;
    for (let n = 0; n < ids.length; n++) {
      const idx = ids[n];
      batch.mesh.setMatrixAt(idx, n < count ? batch.recs[idx].baseMatrix : ZERO);
    }
    batch.mesh.instanceMatrix.needsUpdate = true;
    anyDirty = true;
  }
  return anyDirty;
}
