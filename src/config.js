export const WORLD = {
  half: 70,
  size: 140,
  thickness: 25,
  edge: 68.8,
  fov: 65,
  pixelRatio: 1.0,
  cameraFar: 260,
  fogNear: 150,
  interiorRange: 20,
  interiorRevealRange: 18,
  maxDebris: 40,
  cloudCount: 18,
  npcCount: 50,
  npcHeight: 1.8,
  giantScale: 2.2,
  plazaR: 12.4,
  ringInner: 15.2,
  ringOuter: 20.4,
  ringLane: 21.9,
  roadMain: 4.6,
  roadSide: 3.6,
  roadAt: 38,
  lane: 1.2,
  timeScale: 3,
};

export const V = {
  yawFaceCenter: (x, z) => Math.atan2(-x, -z),
};

const DEG = Math.PI / 180;

// Palettes shared by archetype. Colors are sRGB hex strings.
const STYLE = {
  hospital: {
    base: '#f4f8fb', accent: '#20b8b0', trim: '#d8e6ec', roof: '#9fb7c2',
    floor: '#d9f3f0', inner: '#c9f1ee', win: '#274a5a', signBg: '#0d7d86', signFg: '#ffffff',
    winStyle: 'grid', doorW: 3.7, groundH: 4.2, upperH: 3.55,
  },
  skyscraper: {
    base: '#20345e', accent: '#39d5ff', trim: '#8fa8cc', roof: '#182747',
    floor: '#2b3c66', inner: '#3f75a8', win: '#153258', signBg: '#101a3a', signFg: '#8ef2ff',
    winStyle: 'ribbon', doorW: 4.0, groundH: 4.4, upperH: 3.1,
  },
  apartment: {
    base: '#f3e4d6', accent: '#d77b8d', trim: '#ffffff', roof: '#9a7d77',
    floor: '#f5e9dd', inner: '#f7d7dc', win: '#294560', signBg: '#9c3f5d', signFg: '#fff6ee',
    winStyle: 'grid', doorW: 3.2, groundH: 4.0, upperH: 3.0,
  },
  apartment2: {
    base: '#273a58', accent: '#ffc85a', trim: '#f4f1e8', roof: '#1a2b46',
    floor: '#3d4c68', inner: '#ffe6ae', win: '#1b304c', signBg: '#16233f', signFg: '#ffd56b',
    winStyle: 'grid', doorW: 3.2, groundH: 4.0, upperH: 3.0,
  },
  bank: {
    base: '#e9eef5', accent: '#d6ad4a', trim: '#25334d', roof: '#334158',
    floor: '#d8deea', inner: '#f4e4b8', win: '#1d2e47', signBg: '#1d2a44', signFg: '#f7d47a',
    winStyle: 'grid', doorW: 3.4, groundH: 4.2, upperH: 3.4,
  },
  police: {
    base: '#e8f0fb', accent: '#2463c9', trim: '#ffffff', roof: '#55749f',
    floor: '#d6e1f2', inner: '#c5dbf8', win: '#1f3e64', signBg: '#174a9c', signFg: '#ffffff',
    winStyle: 'grid', doorW: 3.4, groundH: 4.0, upperH: 3.3,
  },
  fire: {
    base: '#e4573e', accent: '#8a1f1a', trim: '#ffe9dc', roof: '#7f2b25',
    floor: '#f3d6ce', inner: '#ffd9c9', win: '#452a2a', signBg: '#961f1a', signFg: '#fff3e6',
    winStyle: 'storefront', doorW: 4.2, groundH: 4.4, upperH: 3.3,
  },
  clinic: {
    base: '#f6fbfb', accent: '#22a79a', trim: '#d4ece9', roof: '#8fb8b5',
    floor: '#dcf4f1', inner: '#c8f0eb', win: '#25525b', signBg: '#15857f', signFg: '#ffffff',
    winStyle: 'grid', doorW: 3.4, groundH: 4.0, upperH: 3.3,
  },
  dealership: {
    base: '#202a3c', accent: '#e23c3c', trim: '#d7e1ee', roof: '#141c2b',
    floor: '#3b465c', inner: '#ffd2ce', win: '#17304f', signBg: '#c9282e', signFg: '#ffffff',
    winStyle: 'storefront', doorW: 4.6, groundH: 4.8, upperH: 3.4,
  },
  pharmacy: {
    base: '#f7fbf4', accent: '#2bb35f', trim: '#d7eedb', roof: '#8fba99',
    floor: '#dff4e2', inner: '#c9f2d3', win: '#1e4a38', signBg: '#198a48', signFg: '#ffffff',
    winStyle: 'storefront', doorW: 3.6, groundH: 4.0, upperH: 3.2,
  },
  restaurant: {
    base: '#5b2630', accent: '#f2c36b', trim: '#f8e7d2', roof: '#3a1820',
    floor: '#6d3340', inner: '#ffd9b5', win: '#2d1a24', signBg: '#7c2230', signFg: '#ffe2a6',
    winStyle: 'storefront', doorW: 3.8, groundH: 4.2, upperH: 3.2,
  },
  market: {
    base: '#fff3cf', accent: '#ef8b2c', trim: '#ffffff', roof: '#c27b39',
    floor: '#e9e2cf', inner: '#ffe3a7', win: '#2d4252', signBg: '#e07a1c', signFg: '#ffffff',
    winStyle: 'storefront', doorW: 4.0, groundH: 4.1, upperH: 3.2,
  },
  bookshop: {
    base: '#f1e3cf', accent: '#7a4d33', trim: '#fff8ee', roof: '#84604a',
    floor: '#e9dcc9', inner: '#f6dcc3', win: '#3a2c28', signBg: '#5e3827', signFg: '#ffeac9',
    winStyle: 'storefront', doorW: 3.4, groundH: 4.0, upperH: 3.2,
  },
  cafe: {
    base: '#f4d9bb', accent: '#8a4b2a', trim: '#fff5e8', roof: '#8d5c45',
    floor: '#ead5bd', inner: '#ffe2c2', win: '#3f2c24', signBg: '#6e3b23', signFg: '#fff0d2',
    winStyle: 'storefront', doorW: 3.6, groundH: 4.0, upperH: 3.1,
  },
  fashion: {
    base: '#f7e4ec', accent: '#d84d86', trim: '#ffffff', roof: '#b98a9c',
    floor: '#f2e0e8', inner: '#ffd9e6', win: '#4c2940', signBg: '#c43773', signFg: '#ffffff',
    winStyle: 'storefront', doorW: 3.6, groundH: 4.0, upperH: 3.2,
  },
  electronics: {
    base: '#25313f', accent: '#28c2ff', trim: '#d6e5f2', roof: '#19242f',
    floor: '#394758', inner: '#bfe9ff', win: '#15395c', signBg: '#0e6fa8', signFg: '#9ef1ff',
    winStyle: 'storefront', doorW: 4.2, groundH: 4.3, upperH: 3.2,
  },
  house: {
    base: '#f0dfc8', accent: '#b85f3f', trim: '#ffffff', roof: '#8e5f52',
    floor: '#eadbc8', inner: '#f6dfcc', win: '#2f4052', signBg: '#6e4738', signFg: '#fff2de',
    winStyle: 'house', doorW: 2.5, groundH: 3.0, upperH: 2.9,
  },
};

const B = (id, name, type, x, z, yawDeg, size, floors, extra = {}) => {
  const styleKey = extra.style || type;
  const s = STYLE[styleKey] || STYLE.house;
  const o = { ...s, ...extra };
  return {
    id, name, type, x, z, yaw: yawDeg * DEG, size, floors,
    groundH: extra.groundH ?? o.groundH, upperH: extra.upperH ?? o.upperH,
    base: o.base, accent: o.accent, trim: o.trim, roof: o.roof,
    floor: o.floor, inner: o.inner, win: o.win, winStyle: o.winStyle,
    doorW: extra.doorW ?? o.doorW, signBg: o.signBg, signFg: o.signFg,
    icon: extra.icon || fallbackIcon(type), landmark: !!extra.landmark,
    billboard: extra.billboard ?? !!extra.landmark, home: extra.home ?? false,
  };
};

function fallbackIcon(type) {
  return ({
    hospital: '+', skyscraper: '◆', apartment: '⌂', bank: '$', police: '★', fire: '♨',
    clinic: '✚', dealership: '➤', pharmacy: '✚', restaurant: '♨', market: '▣', bookshop: '▤',
    cafe: '☕', fashion: '✦', electronics: 'ϟ', house: '⌂',
  })[type] || '◆';
}

// 28 square, hollow buildings. IDs matter: routines and signs reference them.
export const BUILDINGS = [
  B(0, 'HOSPITAL CENTRAL', 'hospital', 21, 21, -135, 13.0, 4, { landmark: true, icon: '✚', billboard: true }),
  B(1, 'TORRE MIRAI', 'skyscraper', 21, -21, -45, 11.5, 14, { landmark: true, icon: '◆', billboard: true }),
  B(2, 'RESIDENCIAL SAKURA', 'apartment', -21, 21, 135, 11.5, 6, { landmark: true, icon: '❀', billboard: true, home: true, accent: '#e0788f' }),
  B(3, 'RESIDENCIAL HIKARI', 'apartment2', -21, -21, 45, 11.5, 8, { landmark: true, icon: '☀', billboard: true, home: true, accent: '#ffcb5f' }),

  B(4, 'BANCO TOKYO', 'bank', -61.0, -54.9, 0, 11.2, 3, { icon: '¥', billboard: true }),
  B(5, 'CASA AKARI', 'house', -48.8, -54.9, 0, 10.8, 3, { icon: '⌂', home: true, base: '#f1dfc8', accent: '#c86645', inner: '#ffe0c4' }),
  B(6, 'MERCADO CENTRAL', 'market', -25.65, -54.9, 0, 11.2, 2, { icon: '▣', billboard: false }),
  B(7, 'CASA HANA', 'house', -13.35, -54.9, 0, 10.6, 2, { icon: '❀', home: true, base: '#f8dfe5', accent: '#d87899', inner: '#ffe1e9', roof: '#9e7482' }),
  B(8, 'CASA SORA', 'house', 13.35, -54.9, 0, 10.6, 3, { icon: '⌂', home: true, base: '#e3f1fa', accent: '#4b91c8', inner: '#d8efff', roof: '#66849d' }),
  B(9, 'LIVRARIA LUZ', 'bookshop', 25.65, -54.9, 0, 11.2, 2, { icon: '▤' }),
  B(10, 'CASA MIDORI', 'house', 48.8, -54.9, 0, 10.8, 2, { icon: '♧', home: true, base: '#e6eed8', accent: '#6d9a62', inner: '#e1f4d6', roof: '#758a68' }),
  B(11, 'CASA YUKI', 'house', 61.0, -54.9, 0, 10.8, 3, { icon: '❄', home: true, base: '#eef4fa', accent: '#7da4c7', inner: '#deedfa', roof: '#8296a8' }),

  B(12, 'DELEGACIA', 'police', -54.9, -25.65, 90, 11.2, 2, { icon: '★', billboard: true }),
  B(13, 'CASA TAKI', 'house', -54.9, -13.35, 90, 10.6, 2, { icon: '⌂', home: true, base: '#d9d5d0', accent: '#59493e', inner: '#efe1d2', roof: '#594a42' }),
  B(14, 'CORPO DE BOMBEIROS', 'fire', 54.9, -25.65, -90, 11.4, 2, { icon: '♨', billboard: true }),
  B(15, 'CAFÉ ESTAÇÃO', 'cafe', 54.9, -13.35, -90, 10.6, 2, { icon: '☕' }),

  B(16, 'CLÍNICA VIDA', 'clinic', -54.9, 13.35, 90, 11.0, 3, { icon: '✚', billboard: true }),
  B(17, 'CASA KAZE', 'house', -54.9, 25.65, 90, 10.6, 2, { icon: '⌂', home: true, base: '#e5f2e8', accent: '#4d9a78', inner: '#dff5e8', roof: '#6d9988' }),
  B(18, 'TOKYO MOTORS', 'dealership', 54.9, 13.35, -90, 11.4, 2, { icon: '➤', billboard: true }),
  B(19, 'CASA REN', 'house', 54.9, 25.65, -90, 10.6, 3, { icon: '⌂', home: true, base: '#f7e2ca', accent: '#e08344', inner: '#ffe4c9', roof: '#ab7655' }),

  B(20, 'FARMÁCIA BEM ESTAR', 'pharmacy', -61.0, 54.9, 180, 11.0, 2, { icon: '✚' }),
  B(21, 'CASA NORI', 'house', -48.8, 54.9, 180, 10.6, 2, { icon: '⌂', home: true, base: '#e9e0f0', accent: '#8566ad', inner: '#f0e3fb', roof: '#83718f' }),
  B(22, 'LOJA AURORA', 'fashion', -25.65, 54.9, 180, 11.2, 2, { icon: '✦' }),
  B(23, 'CASA AOI', 'house', -13.35, 54.9, 180, 10.6, 3, { icon: '⌂', home: true, base: '#dce9f2', accent: '#417aa0', inner: '#d9edfb', roof: '#687f92' }),
  B(24, 'RESTAURANTE YORU', 'restaurant', 13.35, 54.9, 180, 11.2, 2, { icon: '♨', billboard: true }),
  B(25, 'ELETRÔNICOS ON', 'electronics', 25.65, 54.9, 180, 11.2, 3, { icon: 'ϟ' }),
  B(26, 'CASA EMI', 'house', 48.8, 54.9, 180, 10.6, 2, { icon: '⌂', home: true, base: '#f5e8c9', accent: '#c39a42', inner: '#fff0ca', roof: '#a18b61' }),
  B(27, 'CASA RIKU', 'house', 61.0, 54.9, 180, 10.8, 3, { icon: '⌂', home: true, base: '#f1d8d2', accent: '#b54d4d', inner: '#ffdcd6', roof: '#99645f' }),
];

export const HOME_IDS = BUILDINGS.filter(b => b.home).map(b => b.id);
export const WORK_IDS = BUILDINGS.filter(b => !b.home).map(b => b.id);

export const DISTRICTS = [
  { name: 'Praça da Aurora', test: (x, z) => Math.hypot(x, z) < 26 },
  { name: 'Vila Sakura', test: (x, z) => x < 0 && z > 0 },
  { name: 'Distrito Hikari', test: (x, z) => x < 0 && z <= 0 },
  { name: 'Centro Mirai', test: (x, z) => x >= 0 && z <= 0 },
  { name: 'Porto Sul', test: (x, z) => x >= 0 && z > 0 },
];

// 50 residents. Jobs always map to an existing workplace.
export const NAMES = [
  'Akira Tanaka', 'Yumi Sato', 'Ren Oliveira', 'Hana Costa', 'Kaio Suzuki', 'Mia Nakamura',
  'Riku Almeida', 'Sora Fujimoto', 'Emi Carvalho', 'Taro Yamada', 'Lia Mendes', 'Haru Kobayashi',
  'Nina Aoki', 'Davi Moraes', 'Yuki Shimizu', 'Bia Rocha', 'Kenji Watanabe', 'Alice Prado',
  'Theo Nakano', 'Mari Ishikawa', 'Caio Takeda', 'Rin Matsuda', 'Iago Fernandes', 'Noa Kato',
  'Luca Ribeiro', 'Aya Yamamoto', 'Gabi Nunes', 'Shin Hayashi', 'Lola Dias', 'Hugo Kimura',
  'Cecília Ramos', 'Takeshi Mori', 'Bel Trindade', 'Jun Nakamura', 'Duda Barros', 'Kei Ota',
  'Íris Campos', 'Rafa Ueda', 'Nara Lopes', 'Yuto Sakamoto', 'Mel Teixeira', 'Kazuo Fujita',
  'Sofia Duarte', 'Léo Nakagawa', 'Vivi Araújo', 'Aoi Maeda', 'Nico Vieira', 'Momo Hasegawa',
  'Tati Cardoso', 'Gen Kuroda',
];

const JOBS = [
  { title: 'Médica', work: 0, icon: '✚', color: '#e8f7f5' },
  { title: 'Médico', work: 0, icon: '✚', color: '#e8f7f5' },
  { title: 'Enfermeira', work: 0, icon: '✚', color: '#d6f1ee' },
  { title: 'Enfermeiro', work: 0, icon: '✚', color: '#d6f1ee' },
  { title: 'Engenheira', work: 1, icon: '◆', color: '#20345e', role: 'architect' },
  { title: 'Arquiteto', work: 1, icon: '◆', color: '#20345e', role: 'architect' },
  { title: 'Arquiteta', work: 1, icon: '◆', color: '#25456e', role: 'architect' },
  { title: 'Designer', work: 1, icon: '◆', color: '#25456e' },
  { title: 'Mestre de Obras', work: 1, icon: '⚒', color: '#5b6b85', role: 'builder' },
  { title: 'Pedreiro', work: 1, icon: '⚒', color: '#5b6b85', role: 'builder' },
  { title: 'Pedreira', work: 1, icon: '⚒', color: '#6d7b93', role: 'builder' },
  { title: 'Bancária', work: 4, icon: '¥', color: '#f3d47e' },
  { title: 'Bancário', work: 4, icon: '¥', color: '#f3d47e' },
  { title: 'Policial', work: 12, icon: '★', color: '#3d78d8' },
  { title: 'Policial', work: 12, icon: '★', color: '#3d78d8' },
  { title: 'Bombeira', work: 14, icon: '♨', color: '#e4573e' },
  { title: 'Bombeiro', work: 14, icon: '♨', color: '#e4573e' },
  { title: 'Médica clínica', work: 16, icon: '✚', color: '#22a79a' },
  { title: 'Recepcionista', work: 16, icon: '✚', color: '#bfeee9' },
  { title: 'Farmacêutica', work: 20, icon: '✚', color: '#2bb35f' },
  { title: 'Farmacêutico', work: 20, icon: '✚', color: '#2bb35f' },
  { title: 'Barista', work: 15, icon: '☕', color: '#8a4b2a' },
  { title: 'Cozinheira', work: 24, icon: '♨', color: '#a93a3a' },
  { title: 'Garçom', work: 24, icon: '♨', color: '#f2c36b' },
  { title: 'Vendedora', work: 6, icon: '▣', color: '#f29a3f' },
  { title: 'Repositor', work: 6, icon: '▣', color: '#f29a3f' },
  { title: 'Livreira', work: 9, icon: '▤', color: '#7a4d33' },
  { title: 'Vendedor', work: 22, icon: '✦', color: '#d84d86' },
  { title: 'Mecânica', work: 18, icon: '➤', color: '#e23c3c' },
  { title: 'Mecânico', work: 18, icon: '➤', color: '#e23c3c' },
  { title: 'Vendedor tech', work: 25, icon: 'ϟ', color: '#28c2ff' },
  { title: 'Técnica de som', work: 25, icon: 'ϟ', color: '#28c2ff' },
  { title: 'Eletricista', work: 1, icon: 'ϟ', color: '#6d7b93', role: 'builder' },
];

const SHIRTS = ['#e85d5d', '#f2a541', '#44b78b', '#3f8fd8', '#9a6ad6', '#e56b9f', '#f0d264', '#48c2c9', '#e07b4f', '#7aa95c', '#c65b8a', '#6f8fe8', '#dc6b5a', '#4aa8a0', '#b58a55'];
const PANTS = ['#2f3b52', '#334155', '#3d3a4f', '#4b3b32', '#2c4a52', '#3f4654', '#55485e', '#26364b'];
const HAIRS = ['#1f1b24', '#2c1e1a', '#3b2a22', '#141821', '#4a2f28', '#202b45', '#d8c08f', '#6b3d32', '#8a8f9c'];

function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeResidents() {
  const r = rng(8675309);
  const homes = [];
  // 18 apartments + 32 houses = 50 residents.
  HOME_IDS.forEach(id => {
    const b = BUILDINGS[id];
    const cap = b.type === 'apartment' || b.type === 'apartment2' ? 9 : (b.id % 2 === 0 ? 3 : 2);
    for (let i = 0; i < cap; i++) homes.push(id);
  });
  let extra = 50 - homes.length;
  let k = 0;
  while (extra > 0) { homes.push(HOME_IDS[k % HOME_IDS.length]); k++; extra--; }
  homes.length = 50;
  // deterministic shuffle
  for (let i = homes.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [homes[i], homes[j]] = [homes[j], homes[i]];
  }
  const jobPool = JOBS.slice();
  const residents = [];
  for (let i = 0; i < 50; i++) {
    const job = jobPool[i % jobPool.length];
    const shift = i % 10 < 4 ? 'day' : i % 10 < 6 ? 'early' : i % 10 < 8 ? 'evening' : 'night';
    residents.push({
      id: i,
      name: NAMES[i % NAMES.length],
      age: 19 + Math.floor(r() * 43),
      job: job.title,
      jobRole: job.role || null,
      jobIcon: job.icon,
      jobColor: job.color,
      workId: job.work,
      homeId: homes[i],
      shift,
      shirt: SHIRTS[Math.floor(r() * SHIRTS.length)],
      pants: PANTS[Math.floor(r() * PANTS.length)],
      hair: HAIRS[Math.floor(r() * HAIRS.length)],
      skin: ['#f2c9a5', '#e4ad82', '#c98e64', '#f6d7bb', '#a86f4c'][Math.floor(r() * 5)],
      speed: 1.15 + r() * 0.45,
      seed: r(),
    });
  }
  return residents;
}

export const SHIFT_LABEL = {
  day: 'Diurno · 08h–17h',
  early: 'Matutino · 06h30–15h',
  evening: 'Vespertino · 13h–21h30',
  night: 'Noturno · 22h–06h',
};

export const HERO_DEFS = {
  camera: { id: 'camera', label: 'Câmera', sub: 'Livre', icon: '◎', color: '#9bd7ff' },
  civil: { id: 'civil', label: 'Civil', sub: '1,80 m', icon: '●', color: '#ffd166' },
  speedster: { id: 'speedster', label: 'Velocista', sub: 'Kaze', icon: 'ϟ', color: '#35e7ff' },
  void: { id: 'void', label: 'Feiticeiro do Vazio', sub: 'Nulo', icon: '◉', color: '#b388ff' },
  curse: { id: 'curse', label: 'Rei das Maldições', sub: 'Maledict', icon: '♛', color: '#ff4d6d' },
  giant: { id: 'giant', label: 'General Gigante', sub: 'Titã · 2,2×', icon: '▲', color: '#ffb454' },
};

export const TOOL_DEFS = [
  { id: 'bomb', label: 'Bomba', icon: '✹', color: '#ff8a3d', hint: 'Toque no mapa para lançar a bomba' },
  { id: 'blackhole', label: 'Buraco Negro', icon: '◍', color: '#b388ff', hint: 'Toque no mapa para abrir o buraco negro' },
  { id: 'meteor', label: 'Meteoro', icon: '☄', color: '#ff5d3a', hint: 'Toque no mapa para chamar o meteoro' },
  { id: 'quake', label: 'Terremoto', icon: '≋', color: '#f2b84b', hint: 'Terremoto global em andamento', instant: true },
  { id: 'tornado', label: 'Tornado', icon: '🌀', color: '#8fd6e8', hint: 'Toque no mapa para soltar o tornado' },
  { id: 'tsunami', label: 'Tsunami', icon: '🌊', color: '#4fb8ff', hint: 'Toque no mapa para chamar a onda' },
  { id: 'terrain', label: 'Moldar Terreno', icon: '⛰', color: '#8fd18a', hint: 'Arraste no mapa: ↑ sobe · ↓ afunda', terrain: true },
  { id: 'rebuild', label: 'Reconstruir', icon: '↻', color: '#7df0b0', hint: 'Cidade reconstruída!', instant: true },
];

export const ABILITIES = {
  civil: [
    { name: 'Empurrão', icon: '✋', cd: 0.8 },
    { name: 'Arrancada', icon: '💨', cd: 3.2 },
  ],
  speedster: [
    { name: 'Golpe Relâmpago', icon: 'ϟ', cd: 0.55 },
    { name: 'Hipervelocidade', icon: '⚡', cd: 5.0 },
  ],
  void: [
    { name: 'Orbe do Vazio', icon: '◉', cd: 0.9 },
    { name: 'Colapso', icon: '◍', cd: 7.0 },
  ],
  curse: [
    { name: 'Lâmina Maldita', icon: '☾', cd: 0.65 },
    { name: 'Domínio da Maldição', icon: '♛', cd: 7.5 },
  ],
  giant: [
    { name: 'Golpe Trovejante', icon: '✊', cd: 1.0 },
    { name: 'Pisada Sísmica', icon: '◎', cd: 5.5 },
  ],
};
