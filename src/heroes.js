import * as THREE from '../vendor/three.module.js';

// Shared low-poly geometry for the five playable character kinds. A standard
// civilian is 1.8 m tall; the giant general simply scales that rig by 2.2.

const G = {
  torso: new THREE.BoxGeometry(0.5, 0.64, 0.3),
  head: new THREE.SphereGeometry(0.195, 10, 8),
  hair: new THREE.SphereGeometry(0.205, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.62),
  leg: new THREE.CylinderGeometry(0.095, 0.078, 0.86, 6),
  arm: new THREE.CylinderGeometry(0.078, 0.062, 0.62, 6),
  shoe: new THREE.BoxGeometry(0.17, 0.1, 0.28),
  hand: new THREE.SphereGeometry(0.068, 7, 5),
  neck: new THREE.CylinderGeometry(0.07, 0.08, 0.12, 6),
  box: new THREE.BoxGeometry(1, 1, 1),
  cone4: new THREE.ConeGeometry(0.085, 0.34, 4),
  cloak: new THREE.ConeGeometry(0.58, 1.36, 9, 1, true),
  collar: new THREE.TorusGeometry(0.27, 0.055, 6, 16),
  orb: new THREE.SphereGeometry(0.16, 12, 8),
  ring: new THREE.TorusGeometry(0.26, 0.035, 6, 18),
  horn: new THREE.ConeGeometry(0.065, 0.36, 5),
  gauntlet: new THREE.BoxGeometry(0.19, 0.3, 0.2),
  pad: new THREE.BoxGeometry(0.26, 0.2, 0.34),
};

const lam = c => new THREE.MeshLambertMaterial({ color: c });
const glow = c => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

function buildBase(mats) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const legL = new THREE.Group();
  legL.position.set(-0.125, 0.86, 0);
  // Legs span the full hip-to-ground distance and shoes rest at y = 0.
  legL.add(mesh(G.leg, mats.pants, 0, -0.43, 0));
  legL.add(mesh(G.shoe, mats.dark, 0, -0.81, 0.055));
  body.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.125, 0.86, 0);
  legR.add(mesh(G.leg, mats.pants, 0, -0.43, 0));
  legR.add(mesh(G.shoe, mats.dark, 0, -0.81, 0.055));
  body.add(legR);

  body.add(mesh(G.torso, mats.shirt, 0, 1.18, 0));
  body.add(mesh(G.neck, mats.skin, 0, 1.46, 0));
  body.add(mesh(G.head, mats.skin, 0, 1.605, 0));
  body.add(mesh(G.hair, mats.hair, 0, 1.628, -0.022));
  // Simple face: two dark eyes on the +Z side.
  const eyeMat = mats.eye || mats.dark;
  for (const sx of [-1, 1]) {
    const eye = mesh(G.box, eyeMat, sx * 0.066, 1.633, 0.178);
    eye.scale.set(0.04, 0.05, 0.03);
    body.add(eye);
  }

  const armL = new THREE.Group();
  armL.position.set(-0.315, 1.435, 0);
  armL.add(mesh(G.arm, mats.shirt, 0, -0.31, 0));
  armL.add(mesh(G.hand, mats.skin, 0, -0.65, 0));
  body.add(armL);

  const armR = new THREE.Group();
  armR.position.set(0.315, 1.435, 0);
  armR.add(mesh(G.arm, mats.shirt, 0, -0.31, 0));
  armR.add(mesh(G.hand, mats.skin, 0, -0.65, 0));
  body.add(armR);

  return {
    root, body, legL, legR, armL, armR, mats,
    height: 1.8, chestY: 1.2, cameraY: 1.32,
  };
}

function boxOn(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = mesh(G.box, mat, x, y, z, rx, ry, rz);
  m.scale.set(w, h, d);
  parent.add(m);
  return m;
}

export function createHeroModel(kind, npc = null) {
  const palette = {
    shirt: kind === 'civil' ? npc?.shirt || '#e85d5d' : '#e85d5d',
    pants: kind === 'civil' ? npc?.pants || '#2f3b52' : '#2f3b52',
    hair: kind === 'civil' ? npc?.hair || '#25202b' : '#25202b',
    skin: kind === 'civil' ? npc?.skin || '#f2c9a5' : '#f2c9a5',
    dark: '#1c2230',
    accent: '#ffd166',
    accent2: '#6fdcff',
  };
  if (kind === 'speedster') {
    Object.assign(palette, { shirt: '#22c9ff', pants: '#e8f6ff', hair: '#f4fdff', skin: '#f2c9a5', dark: '#14304f', accent: '#7ef3ff', accent2: '#ffffff' });
  } else if (kind === 'void') {
    Object.assign(palette, { shirt: '#2a1d52', pants: '#171126', hair: '#d9ccff', skin: '#e5dcf7', dark: '#0b0718', accent: '#b388ff', accent2: '#6fd6ff' });
  } else if (kind === 'curse') {
    Object.assign(palette, { shirt: '#2a0f18', pants: '#140b12', hair: '#ffd6e2', skin: '#f0d3c4', dark: '#090407', accent: '#ff4d6d', accent2: '#ff9ab0' });
  } else if (kind === 'giant') {
    Object.assign(palette, { shirt: '#c7833c', pants: '#3a2a20', hair: '#2a1c18', skin: '#dfae86', dark: '#3a2614', accent: '#ffb454', accent2: '#ffe2a6' });
  }

  const mats = {
    shirt: lam(palette.shirt),
    pants: lam(palette.pants),
    hair: lam(palette.hair),
    skin: lam(palette.skin),
    dark: lam(palette.dark),
    accent: lam(palette.accent),
    accent2: lam(palette.accent2),
    glow: glow(palette.accent),
    glow2: glow(palette.accent2),
    eye: lam('#16233a'),
  };

  const rig = buildBase(mats);
  rig.kind = kind;
  rig.scale = 1;
  rig.extras = {};

  if (kind === 'civil') {
    // Optional tiny white collar so the playable civilian reads as the player's.
    const ring = mesh(G.ring, mats.accent2, 0, 1.48, 0, Math.PI / 2, 0, 0);
    ring.scale.set(0.9, 0.9, 0.9);
    rig.body.add(ring);
    rig.extras.collar = ring;
  }

  if (kind === 'speedster') {
    // Spiky hair, glowing visor, trailing scarf and a chest lightning bolt.
    for (let i = -1; i <= 1; i++) {
      const spike = mesh(G.cone4, mats.hair, i * 0.1, 1.88, -0.06 + Math.abs(i) * 0.03, -0.35, 0, -i * 0.35);
      spike.scale.set(0.8, 1, 0.8);
      rig.body.add(spike);
    }
    boxOn(rig.body, mats.glow, 0.34, 0.075, 0.06, 0, 1.64, 0.17);
    boxOn(rig.body, mats.accent2, 0.085, 0.34, 0.05, -0.02, 1.74, 0.19, 0, 0, 0.32);
    // Scarf around neck + ribbon streaming behind (-Z).
    const scarf = mesh(G.box, mats.accent, 0, 1.47, -0.01);
    scarf.scale.set(0.48, 0.11, 0.34);
    rig.body.add(scarf);
    const ribbon = mesh(G.box, mats.accent2, 0.1, 1.38, -0.48, 0.22, 0.18, 0);
    ribbon.scale.set(0.15, 0.08, 0.8);
    rig.body.add(ribbon);
    rig.extras.ribbon = ribbon;
    // Shoulder and chest accents.
    for (const sx of [-1, 1]) boxOn(rig.body, mats.accent, 0.13, 0.1, 0.24, sx * 0.31, 1.47, 0);
    rig.armL.children[0].material = mats.accent2;
    rig.armR.children[0].material = mats.accent2;
  }

  if (kind === 'void') {
    // Long open cloak, high collar, luminous orb and floating halo ring.
    const cloak = mesh(G.cloak, mats.shirt, 0, 0.94, -0.04, 0, 0, 0);
    cloak.material = new THREE.MeshLambertMaterial({ color: '#1a1030', side: THREE.DoubleSide });
    rig.body.add(cloak);
    rig.extras.cloak = cloak;
    const cloakTrim = mesh(G.cloak, mats.accent, 0, 0.975, -0.03, 0, 0, 0);
    cloakTrim.scale.set(0.99, 0.96, 0.99);
    cloakTrim.material = new THREE.MeshLambertMaterial({ color: '#3b266f', side: THREE.DoubleSide });
    rig.body.add(cloakTrim);
    rig.body.add(mesh(G.collar, mats.accent, 0, 1.47, -0.02, Math.PI / 2, 0, 0));
    const orb = new THREE.Group();
    orb.position.set(-0.52, 1.36, 0.2);
    orb.add(mesh(G.orb, mats.glow, 0, 0, 0));
    const ring = mesh(G.ring, mats.glow2, 0, 0, 0, Math.PI / 2, 0, 0);
    ring.scale.set(1.25, 1.25, 1.25);
    orb.add(ring);
    rig.body.add(orb);
    rig.extras.orb = orb;
    rig.extras.orbRing = ring;
    boxOn(rig.body, mats.accent, 0.08, 0.42, 0.04, 0, 1.24, 0.17);
    boxOn(rig.body, mats.accent2, 0.3, 0.075, 0.04, 0, 1.36, 0.175);
    // Pale swept hair.
    const sweep = mesh(G.cone4, mats.hair, 0.06, 1.83, -0.08, -0.7, 0, 0.3);
    sweep.scale.set(1.25, 1.3, 0.7);
    rig.body.add(sweep);
    rig.armL.children[0].material = mats.accent;
    rig.armR.children[0].material = mats.accent;
  }

  if (kind === 'curse') {
    // Four arms, horn crown, tattered royal cape and crimson chest mark.
    for (const sx of [-1, 1]) {
      const horn = mesh(G.horn, mats.accent, sx * 0.14, 1.85, 0.0, 0, 0, -sx * 0.38);
      rig.body.add(horn);
      const hornDark = mesh(G.horn, mats.dark, sx * 0.14, 1.83, -0.02, 0, 0, -sx * 0.38);
      hornDark.scale.set(0.85, 0.84, 0.85);
      rig.body.add(hornDark);
    }
    // Extra arms sit behind the primary arms.
    for (const sx of [-1, 1]) {
      const upper = new THREE.Group();
      upper.position.set(sx * 0.34, 1.56, -0.02);
      upper.rotation.z = sx * 0.62;
      upper.add(mesh(G.arm, mats.shirt, 0, -0.28, 0));
      upper.add(mesh(G.hand, mats.skin, 0, -0.6, 0));
      rig.body.add(upper);
      boxOn(rig.body, mats.accent, 0.13, 0.12, 0.24, sx * 0.32, 1.49, -0.02);
    }
    const cape = boxOn(rig.body, mats.accent, 0.62, 0.95, 0.07, 0, 1.06, -0.22, 0.1, 0, 0);
    cape.material = new THREE.MeshLambertMaterial({ color: '#7a1028', side: THREE.DoubleSide });
    rig.extras.cape = cape;
    boxOn(rig.body, mats.dark, 0.46, 0.42, 0.06, 0, 1.18, 0.155);
    boxOn(rig.body, mats.glow, 0.075, 0.32, 0.04, 0, 1.22, 0.185, 0, 0, 0.55);
    boxOn(rig.body, mats.accent2, 0.075, 0.32, 0.04, 0, 1.22, 0.186, 0, 0, -0.55);
    // Crown-like crest.
    for (const sx of [-1, 0, 1]) {
      const crest = mesh(G.cone4, mats.accent, sx * 0.12, 1.9, -0.02, 0, 0, 0);
      crest.scale.set(0.85, sx === 0 ? 1.2 : 0.85, 0.85);
      rig.body.add(crest);
    }
    rig.armL.children[0].material = mats.dark;
    rig.armR.children[0].material = mats.dark;
  }

  if (kind === 'giant') {
    // Armoured titan: 2.2× the civilian scale, height 3.96 m.
    rig.scale = 2.2;
    rig.root.scale.setScalar(rig.scale);
    rig.height = 1.8 * 2.2;
    rig.chestY = 1.25;
    rig.cameraY = 1.65;
    for (const sx of [-1, 1]) {
      const pad = mesh(G.pad, mats.accent, sx * 0.36, 1.5, 0);
      rig.body.add(pad);
      const spike = mesh(G.horn, mats.accent2, sx * 0.39, 1.67, 0, 0, 0, -sx * 0.25);
      spike.scale.set(1, 0.8, 1);
      rig.body.add(spike);
    }
    boxOn(rig.body, mats.accent, 0.46, 0.34, 0.08, 0, 1.27, 0.17);
    boxOn(rig.body, mats.glow, 0.2, 0.2, 0.045, 0, 1.27, 0.225, 0, 0, Math.PI / 4);
    boxOn(rig.body, mats.accent, 0.5, 0.1, 0.4, 0, 1.74, 0);
    boxOn(rig.body, mats.accent2, 0.12, 0.34, 0.34, 0, 1.98, -0.02);
    boxOn(rig.body, mats.accent, 0.62, 0.15, 0.38, 0, 0.95, 0);
    rig.armL.add(mesh(G.gauntlet, mats.accent, 0, -0.46, 0));
    rig.armR.add(mesh(G.gauntlet, mats.accent, 0, -0.46, 0));
    rig.legL.add(mesh(G.gauntlet, mats.accent, 0, -0.58, 0.02));
    rig.legR.add(mesh(G.gauntlet, mats.accent, 0, -0.58, 0.02));
  }

  rig.setCivilColors = npcData => {
    if (!npcData) return;
    mats.shirt.color.set(npcData.shirt);
    mats.pants.color.set(npcData.pants);
    mats.hair.color.set(npcData.hair);
    mats.skin.color.set(npcData.skin);
  };

  rig.root.visible = false;
  rig.root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.matrixAutoUpdate = true; } });
  return rig;
}
