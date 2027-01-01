import * as THREE from '../vendor/three.module.js';
import { WORLD, } from './config.js';
import { clamp, lerp, smoothstep, TAU } from './utils.js';

const skyVert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const skyFrag = /* glsl */`
  precision highp float;
  varying vec3 vDir;
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 bottomColor;
  uniform vec3 sunDir;
  uniform vec3 moonDir;
  uniform vec3 sunColor;
  uniform float night;
  uniform float twilight;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(horizonColor, topColor, smoothstep(0.0, 0.72, h));
    col = mix(bottomColor, col, smoothstep(-0.28, 0.015, h));
    // warm twilight band hugging the horizon
    float band = exp(-abs(h) * 9.0);
    col += vec3(1.0, 0.38, 0.18) * band * twilight * 0.55;
    // sun halo + crisp disc
    float sd = max(dot(d, normalize(sunDir)), 0.0);
    float sunUp = smoothstep(-0.12, 0.04, sunDir.y);
    col += sunColor * (pow(sd, 1200.0) * 5.0 + pow(sd, 32.0) * 0.38 + pow(sd, 6.0) * 0.10) * sunUp;
    // moon disc and halo
    float md = max(dot(d, normalize(moonDir)), 0.0);
    float moonUp = smoothstep(-0.6, 0.65, moonDir.y);
    col += vec3(0.72, 0.82, 1.0) * (smoothstep(0.99935, 0.99965, md) * 1.5 + pow(md, 80.0) * 0.18) * moonUp * night;
    // procedural stars
    if (night > 0.05 && h > -0.02) {
      vec3 g = floor(d * 420.0);
      float n = hash(g);
      float star = smoothstep(0.9962, 0.9995, n) * (0.55 + 0.45 * hash(g + 3.1));
      float tw = 0.75 + 0.25 * sin(n * 90.0);
      col += vec3(0.82, 0.9, 1.0) * star * tw * night * smoothstep(-0.02, 0.2, h) * 1.7;
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const C = h => new THREE.Color(h);
const DAY = { top: C('#1f6fe8'), horizon: C('#b9e6ff'), bottom: C('#79c4f6'), fog: C('#bfe3fb') };
const NIGHT = { top: C('#030616'), horizon: C('#182552'), bottom: C('#070b1c'), fog: C('#111b3d') };
const TWILIGHT = { top: C('#5647a8'), horizon: C('#ff9a63'), bottom: C('#3c3266') };

export class SkySystem {
  constructor(scene) {
    this.scene = scene;
    this.uniforms = {
      topColor: { value: new THREE.Color() },
      horizonColor: { value: new THREE.Color() },
      bottomColor: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
      moonDir: { value: new THREE.Vector3(-0.4, -0.7, -0.3) },
      sunColor: { value: new THREE.Color('#fff1c9') },
      night: { value: 0 },
      twilight: { value: 0 },
    };
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: skyVert, fragmentShader: skyFrag,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), this.skyMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xd8efff, 0x8b7a6d, 1.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2da, 2.25);
    scene.add(this.sun);
    this.sun.target.position.set(0, 0, 0);
    scene.add(this.sun.target);
    this.ambient = new THREE.AmbientLight(0x93a6d8, 0.22);
    scene.add(this.ambient);

    this.fog = new THREE.Fog(0xbfe3fb, 105, 310);
    scene.fog = this.fog;

    // 18 stylised clouds = 54 instanced blobs.
    this.cloudGeo = new THREE.IcosahedronGeometry(1, 1);
    this.cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    this.clouds = new THREE.InstancedMesh(this.cloudGeo, this.cloudMat, WORLD.cloudCount * 3);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -5;
    scene.add(this.clouds);
    this.cloudData = [];
    this.baseCloud = [];
    const offsets = [
      [-1.55, -0.05, 0.0, 2.0, 0.85, 1.15],
      [0.0, 0.32, 0.08, 2.65, 1.25, 1.45],
      [1.72, -0.02, -0.05, 1.95, 0.82, 1.1],
    ];
    let seed = 1337;
    const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < WORLD.cloudCount; i++) {
      const s = 3.6 + r() * 4.2;
      this.cloudData.push({
        x: -190 + r() * 380, y: 50 + r() * 42, z: -170 + r() * 270,
        speed: 0.7 + r() * 1.3, scale: s, bob: r() * TAU,
      });
      for (const o of offsets) this.baseCloud.push({ sx: o[3], sy: o[4], sz: o[5], ox: o[0], oy: o[1], oz: o[2] });
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this.updateClouds(0, 0);
    this.state = { daylight: 1, night: 0, twilight: 0, hour: 9.3 };
  }

  updateClouds(t, dt) {
    const m = this._m, q = this._q, p = this._p, s = this._s;
    q.identity();
    let k = 0;
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      c.x += c.speed * dt;
      if (c.x > 195) c.x = -195;
      for (let j = 0; j < 3; j++) {
        const b = this.baseCloud[k];
        p.set(c.x + b.ox * c.scale, c.y + b.oy * c.scale + Math.sin(t * 0.15 + c.bob) * 0.5, c.z + b.oz * c.scale);
        s.set(b.sx * c.scale, b.sy * c.scale, b.sz * c.scale);
        m.compose(p, q, s);
        this.clouds.setMatrixAt(k, m);
        k++;
      }
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  update(hour, dt, t, camera) {
    const solarAngle = ((hour - 6) / 12) * Math.PI;
    const sy = Math.sin(solarAngle);
    const daylight = smoothstep(-0.12, 0.24, sy);
    const night = 1 - daylight;
    const twilight = Math.exp(-Math.pow(sy / 0.24, 2)) * 0.9;
    const u = this.uniforms;
    const sunDir = u.sunDir.value;
    sunDir.set(Math.cos(solarAngle) * 0.88, sy, 0.3).normalize();
    const moonDir = u.moonDir.value;
    moonDir.set(-Math.cos(solarAngle) * 0.7, -sy * 0.9 + 0.22, -0.36).normalize();

    const top = new THREE.Color().copy(NIGHT.top).lerp(DAY.top, daylight).lerp(TWILIGHT.top, twilight * 0.62 * (1 - daylight * 0.35));
    const hor = new THREE.Color().copy(NIGHT.horizon).lerp(DAY.horizon, daylight).lerp(TWILIGHT.horizon, twilight * 0.82);
    const bot = new THREE.Color().copy(NIGHT.bottom).lerp(DAY.bottom, daylight).lerp(TWILIGHT.bottom, twilight * 0.7);
    u.topColor.value.copy(top);
    u.horizonColor.value.copy(hor);
    u.bottomColor.value.copy(bot);
    u.night.value = night;
    u.twilight.value = twilight;
    u.sunColor.value.setRGB(1.0, 0.95, 0.82).lerp(new THREE.Color('#ff9b52'), clamp(twilight * 0.8 + (1 - daylight) * 0.2, 0, 1));

    const fogCol = new THREE.Color().copy(NIGHT.fog).lerp(DAY.fog, daylight).lerp(new THREE.Color('#e9a27e'), twilight * 0.55);
    this.fog.color.copy(fogCol);
    this.fog.far = lerp(260, 310, daylight);

    this.hemi.intensity = lerp(0.52, 1.22, daylight);
    this.hemi.color.set(0xbfd4ff).lerp(new THREE.Color(0xd8efff), daylight);
    this.hemi.groundColor.set(0x263156).lerp(new THREE.Color(0x8b7a6d), daylight);
    this.ambient.intensity = lerp(0.22, 0.16, daylight);
    this.ambient.color.set(0x6f8cff).lerp(new THREE.Color('#bcd7ff'), daylight);

    const lightDir = sy > 0.02 ? sunDir : moonDir;
    this.sun.position.copy(lightDir).multiplyScalar(110);
    this.sun.intensity = lerp(0.34, 2.25, daylight) + twilight * 0.25;
    this.sun.color.set(0x9fb8ff).lerp(new THREE.Color(0xfff1d6), daylight);
    if (twilight > 0.05) this.sun.color.lerp(new THREE.Color(0xffa05c), twilight * 0.65);

    this.cloudMat.color.set(0x5e6fa8).lerp(new THREE.Color(0xffffff), daylight);
    if (twilight > 0.02) this.cloudMat.color.lerp(new THREE.Color(0xffc0a0), twilight * 0.5);

    if (camera) this.dome.position.copy(camera.position);
    this.updateClouds(t, dt);
    this.state = { daylight, night, twilight, hour, sunDir: sunDir.clone(), moonDir: moonDir.clone() };
    return this.state;
  }
}
