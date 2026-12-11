import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/CSS2DRenderer.js';
import { scenePoint, onFarm, shouldMove, requestHeading, startWatch } from './locate.js';
const D = window.OF_DATA, SIZE = D.size, HALF = SIZE / 2, N = D.N;
const HSCALE = 1.35; // building/tree height exaggeration for diorama readability
const params = new URLSearchParams(location.search);
const MOBILE = matchMedia('(pointer: coarse)').matches
  || matchMedia('(max-width: 700px)').matches
  || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
function liteOn() { return !!(window.OF_FLAGS && window.OF_FLAGS.get('lite')); }
const FID_KEY = 'oleander-farms-fidelity';
function connectionStaysLite() {
  const net = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!net) return false;
  if (net.saveData) return true;
  const kind = String(net.effectiveType || '');
  return kind === 'slow-2g' || kind === '2g' || kind === '3g';
}
function preferHighFidelity() {
  if (!MOBILE || liteOn() || connectionStaysLite()) return false;
  try { return localStorage.getItem(FID_KEY) === 'high'; } catch { return false; }
}
// Phones paint a light frame first. A previous smooth visit may start sharp.
let fidelity = preferHighFidelity() ? 'high' : (MOBILE ? 'lite' : 'high');
function pixelCap() {
  if (liteOn()) return 1;
  if (!MOBILE || fidelity !== 'lite') return 2;
  return innerWidth <= 400 ? 1.25 : 1.5;
}
function shadowsOn() { return !liteOn() && (!MOBILE || fidelity === 'high'); }
const areaSeeds = [];

// ---------- renderer / scene ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: !MOBILE, preserveDrawingBuffer: false, powerPreference: MOBILE ? 'default' : 'high-performance' });
} catch (err) {
  if (window.__failFlat) window.__failFlat();
  throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, pixelCap()));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = shadowsOn();
renderer.shadowMap.type = MOBILE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('app').appendChild(renderer.domElement);
renderer.domElement.style.touchAction = 'none';
const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(innerWidth, innerHeight);
labelRenderer.domElement.className = 'labels';
document.getElementById('app').appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 5, 40000);
function applyFov() {
  // Keep a normal 46° lens. The old portrait path widened this to 80° using
  // the full screen height, so a 360px phone looked past the terrain into
  // the beige sky and the plinth. The satellite then read as a flat field.
  const fov = 46;
  if (Math.abs(camera.fov - fov) > 0.4) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}
applyFov();
const controls = new OrbitControls(camera, renderer.domElement);
const MAP_MIN_POLAR = THREE.MathUtils.degToRad(14);
const MAP_MAX_POLAR = THREE.MathUtils.degToRad(62);
// Google Maps style: drag pans the ground. Rotate and tilt are a second gesture.
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.55;
controls.panSpeed = 1;
controls.zoomSpeed = 1;
controls.screenSpacePanning = false;
controls.zoomToCursor = true;
controls.mouseButtons.LEFT = 2;
controls.mouseButtons.RIGHT = 0;
controls.touches.ONE = 1;
controls.touches.TWO = 3;
controls.minPolarAngle = MAP_MIN_POLAR;
controls.maxPolarAngle = MAP_MAX_POLAR;
controls.minAzimuthAngle = -Infinity;
controls.maxAzimuthAngle = Infinity;
controls.minDistance = 60;
controls.maxDistance = 1500;
controls.autoRotateSpeed = 0.35;

// sky dome
const skyUniforms = { top: { value: new THREE.Color('#5d9be0') }, bottom: { value: new THREE.Color('#f3e6d2') }, }
const sky = new THREE.Mesh(new THREE.SphereGeometry(18000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, uniforms: skyUniforms,
  vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.08,0.,1.); gl_FragColor = vec4(mix(bottom, top, pow(h,0.8)),1.); }`
}));
scene.add(sky);
scene.fog = new THREE.Fog('#e7eef3', 7000, 28000);

const hemi = new THREE.HemisphereLight('#dcebff', '#6b5a3a', 0.9); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff1d6', 2.6);
sun.castShadow = shadowsOn(); sun.shadow.mapSize.set(!MOBILE ? 2048 : (fidelity === 'high' ? 1024 : 512), !MOBILE ? 2048 : (fidelity === 'high' ? 1024 : 512));
const sc = sun.shadow.camera; sc.left = -HALF - 40; sc.right = HALF + 40; sc.top = HALF + 40; sc.bottom = -HALF - 40; sc.near = 10; sc.far = 3000;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun); scene.add(sun.target);

// environment for reflections
let pmrem = shadowsOn() ? new THREE.PMREMGenerator(renderer) : null;
function updateEnv() {
  if (!pmrem) return;
  const s2 = new THREE.Scene();
  s2.add(sky.clone());
  const next = pmrem.fromScene(s2, 0.02).texture;
  const prev = scene.environment;
  scene.environment = next;
  if (prev && prev.dispose) prev.dispose();
}

// ---------- terrain ----------
const H = D.height;
function rawH(x, z) {
  const fx = (x + HALF) / SIZE * (N - 1), fz = (z + HALF) / SIZE * (N - 1);
  const i = Math.max(0, Math.min(N - 2, Math.floor(fx))), j = Math.max(0, Math.min(N - 2, Math.floor(fz)));
  const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
  const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
  return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz;
}
function inPoly(x, z, poly) { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (((zi > z) != (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) ins = !ins; } return ins; }
function distToPoly(x, z, poly) { let m = 1e9; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [ax, az] = poly[j], [bx, bz] = poly[i]; const dx = bx - ax, dz = bz - az; let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz); t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return m; }
const waters = [{ poly: D.lake }, { poly: D.ponds[0] }, { poly: D.ponds[1] }];
waters.forEach(w => { let mn = 1e9; w.poly.forEach(([x, z]) => mn = Math.min(mn, rawH(x, z))); w.level = mn - 0.6; });
const BLOCK = 4;
function groundH(x, z) {
  const bx = Math.floor((x + HALF) / BLOCK) * BLOCK - HALF + BLOCK / 2;
  const bz = Math.floor((z + HALF) / BLOCK) * BLOCK - HALF + BLOCK / 2;
  let h = rawH(bx, bz);
  for (const w of waters) { if (inPoly(bx, bz, w.poly)) { const d = distToPoly(bx, bz, w.poly); h = Math.min(h, w.level - Math.min(6, 1 + d * 0.25)); } else { const d = distToPoly(bx, bz, w.poly); if (d < 18) h = THREE.MathUtils.lerp(w.level + 0.8, h, Math.max(0, d / 18) ** 1.2); } }
  return Math.round(h);
}
// Seat a building on the mesh the guest sees. The floor is the high corner.
// The skirt drops to the low corner, including the balcony overhang, so a slope
// cannot leave the downhill wall in the air.
function footprintSeat(b) {
  const ry = -THREE.MathUtils.degToRad(b.rot || 0);
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  let hi = -1e9;
  let lo = 1e9;
  const hw = b.w / 2 + 2.2;
  const hd = b.d / 2 + 2.2;
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 0, 1]) {
      const lx = sx * hw;
      const lz = sz * hd;
      const x = b.x + lx * cos + lz * sin;
      const z = b.z - lx * sin + lz * cos;
      if (inPoly(x, z, D.lake) || inPoly(x, z, D.ponds[0]) || inPoly(x, z, D.ponds[1])) continue;
      const h = groundH(x, z);
      if (h > hi) hi = h;
      if (h < lo) lo = h;
    }
  }
  if (hi < -1e8) {
    const h = groundH(b.x, b.z);
    return { hi: h, lo: h };
  }
  return { hi, lo };
}
let terrainSegs = liteOn() || fidelity === 'lite' ? 48 : 144;
function buildTerrainGeometry(segments) {
  const g = new THREE.PlaneGeometry(SIZE, SIZE, segments, segments);
  g.rotateX(-Math.PI / 2);
  const tp = g.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setY(i, groundH(tp.getX(i), tp.getZ(i)));
  g.computeVertexNormals();
  return g;
}
const tg = buildTerrainGeometry(terrainSegs);
const groundTex = new THREE.Texture();
groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = fidelity === 'lite' ? 2 : 4;
let sharpGround = null;
function useGround(src) {
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    if (!img.naturalWidth) { img.onerror(); return; }
    sharpGround = img;
    // The only satellite files are 512px. The first phone frame uses a smaller copy.
    if (fidelity === 'lite' && img.naturalWidth > 384) {
      const c = document.createElement('canvas');
      c.width = 384; c.height = 384;
      c.getContext('2d').drawImage(img, 0, 0, 384, 384);
      groundTex.image = c;
    } else groundTex.image = img;
    groundTex.needsUpdate = true;
  };
  img.onerror = () => {
    if (src.endsWith('.avif')) useGround('/map/terrain.webp');
    else if (src.endsWith('.webp')) useGround('/map/terrain.jpg');
  };
  img.src = src;
}
useGround('/map/terrain.avif');
const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: groundTex, color: '#ffffff', roughness: 0.95, metalness: 0 }));
terrain.receiveShadow = true; scene.add(terrain);

// diorama base with soil strata
function strataTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
  const bands = [['#4f7a3a', 6], ['#6b4a2e', 30], ['#8a5a36', 50], ['#a0703f', 40], ['#7d5634', 60], ['#5b4130', 70]];
  let y = 0; for (const [col, h] of bands) { g.fillStyle = col; g.fillRect(0, y, 64, h); y += h; }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '40,25,15' : '200,170,120'},${Math.random() * .25})`; g.fillRect(Math.random() * 64, 30 + Math.random() * 226, 2 + Math.random() * 5, 1 + Math.random() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}
const BASE_Y = -45;
let dioramaPlinth = null;
{
  const st = strataTex(); const mat = new THREE.MeshStandardMaterial({ map: st, roughness: 1 });
  const segs = liteOn() || MOBILE ? 40 : 72;
  for (let side = 0; side < 4; side++) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs * SIZE - HALF; let x, z;
      if (side == 0) { x = t; z = HALF; } else if (side == 1) { x = HALF; z = -t; } else if (side == 2) { x = -t; z = -HALF; } else { x = -HALF; z = t; }
      const top = groundH(x * 0.9999, z * 0.9999);
      pos.push(x, top, z, x, BASE_Y, z); uv.push(i / segs * 12, 1, i / segs * 12, 0);
      if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    // uv v by absolute height: remap
    const p = g.attributes.position, u = g.attributes.uv; for (let k = 0; k < p.count; k++) u.setY(k, 1 - (p.getY(k) > BASE_Y ? (Math.max(0, 70 - p.getY(k)) / (70 - BASE_Y)) : 1));
    const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide; m.castShadow = false; m.receiveShadow = true; scene.add(m);
  }
  const bot = new THREE.Mesh(new THREE.BoxGeometry(SIZE, 2, SIZE), new THREE.MeshStandardMaterial({ color: '#3f2e22' })); bot.position.y = BASE_Y - 1; scene.add(bot);
  // plinth shadow-catcher table
  dioramaPlinth = new THREE.Group();
  dioramaPlinth.name = 'diorama-plinth';
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(SIZE * 1.15, SIZE * 1.18, 4, liteOn() || MOBILE ? 24 : 48), new THREE.MeshStandardMaterial({ color: '#c9b48a', roughness: .8 }));
  lip.position.y = BASE_Y - 9;
  const table = new THREE.Mesh(new THREE.CylinderGeometry(SIZE * 1.05, SIZE * 1.08, 6, liteOn() || MOBILE ? 24 : 48), new THREE.MeshStandardMaterial({ color: '#6a824c', roughness: .9 }));
  table.position.y = BASE_Y - 5; table.receiveShadow = true;
  {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(128, 128, 30, 128, 128, 128);
    grd.addColorStop(0, '#7d9a58');
    grd.addColorStop(0.45, '#5f7a42');
    grd.addColorStop(0.78, '#3e5230');
    grd.addColorStop(1, 'rgba(36,48,28,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const skirt = new THREE.Mesh(new THREE.CircleGeometry(SIZE * 3.4, MOBILE ? 40 : 64), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = -2;
    scene.add(skirt);
  }
  dioramaPlinth.add(lip, table);
  scene.add(dioramaPlinth);
}

// ---------- water ----------
const waterMat = new THREE.MeshStandardMaterial({ color: '#2f6f9a', roughness: 0.35, metalness: 0, transparent: true, opacity: 0.92, flatShading: true });
function polyMesh(poly, y, mat) {
  const s = new THREE.Shape(); poly.forEach(([x, z], i) => i ? s.lineTo(x, -z) : s.moveTo(x, -z));
  const g = new THREE.ShapeGeometry(s, 12); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.y = y; return m;
}
waters.forEach(w => { const m = polyMesh(w.poly, w.level, waterMat); m.receiveShadow = true; scene.add(m); });
// aerator fountains seen on the lake in satellite
const fountainMat = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, roughness: .3 });
const fountains = [];
[[480, 760], [610, 720], [620, 785]].forEach(([px, py]) => { const x = (px - 409.5) * 0.8829, z = (py - 409.5) * 0.8829; const f = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), fountainMat); f.position.set(x, waters[0].level + 1.4, z); scene.add(f); fountains.push(f); });
// stream
{ const pts = D.stream.map(([x, z]) => new THREE.Vector3(x, 0, z)); const curve = new THREE.CatmullRomCurve3(pts); const seg = 60, pos = [], idx = [];
  for (let i = 0; i <= seg; i++) { const t = i / seg, p = curve.getPoint(t), tan = curve.getTangent(t); const n = new THREE.Vector3(-tan.z, 0, tan.x).multiplyScalar(3.2); const y = groundH(p.x, p.z) + 0.35; pos.push(p.x + n.x, y, p.z + n.z, p.x - n.x, y, p.z - n.z); if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); scene.add(new THREE.Mesh(g, waterMat)); }
// road
{ const pts = D.road.map(([x, z]) => new THREE.Vector3(Math.max(-HALF, Math.min(HALF, x)), 0, Math.max(-HALF + 2, z))); const curve = new THREE.CatmullRomCurve3(pts); const seg = 200, pos = [], idx = [], uv = [];
  for (let i = 0; i <= seg; i++) { const t = i / seg, p = curve.getPoint(t), tan = curve.getTangent(t); const n = new THREE.Vector3(-tan.z, 0, tan.x).multiplyScalar(4.5); const xa = THREE.MathUtils.clamp(p.x + n.x, -HALF, HALF), za = THREE.MathUtils.clamp(p.z + n.z, -HALF, HALF), xb = THREE.MathUtils.clamp(p.x - n.x, -HALF, HALF), zb = THREE.MathUtils.clamp(p.z - n.z, -HALF, HALF); pos.push(xa, groundH(xa, za) + 0.3, za, xb, groundH(xb, zb) + 0.3, zb); uv.push(t * 60, 0, t * 60, 1); if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const c = document.createElement('canvas'); c.width = 64; c.height = 16; const g2 = c.getContext('2d'); g2.fillStyle = '#6d6a66'; g2.fillRect(0, 0, 64, 16); g2.fillStyle = '#e8e2c8'; g2.fillRect(0, 7, 32, 2); const rt = new THREE.CanvasTexture(c); rt.wrapS = THREE.RepeatWrapping; rt.colorSpace = THREE.SRGBColorSpace; rt.magFilter = THREE.NearestFilter; rt.minFilter = THREE.NearestFilter;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: rt, roughness: .9, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; scene.add(m); }

// Garden paths and the lily pond between the lake wings and the clubhouse.
// Pixel traces match the paths painted in src/build_data.py. The ribbons sit
// above the ground texture so the walks still read from the orbit camera.
const PX = 0.8829;
function fromPx(px, py) { return [(px - 409.5) * PX, (py - 409.5) * PX]; }
function pathRibbon(pxPts, halfW, color) {
  const pts = pxPts.map(([px, py]) => { const [x, z] = fromPx(px, py); return new THREE.Vector3(x, 0, z); });
  const curve = new THREE.CatmullRomCurve3(pts);
  const seg = Math.max(12, pxPts.length * 8);
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, p = curve.getPoint(t), tan = curve.getTangent(t);
    const n = new THREE.Vector3(-tan.z, 0, tan.x);
    if (n.lengthSq() < 1e-8) n.set(1, 0, 0);
    n.normalize().multiplyScalar(halfW);
    const y = groundH(p.x, p.z) + 0.42;
    pos.push(p.x + n.x, y, p.z + n.z, p.x - n.x, y, p.z - n.z);
    if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1 }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}
const gravel = '#d9d3c4';
[
  [[330, 688], [345, 660], [372, 650], [395, 660], [410, 680], [440, 672], [470, 660], [500, 668], [520, 650], [530, 630], [545, 605]],
  [[372, 650], [395, 640], [420, 646], [440, 660]],
  [[255, 690], [270, 668], [300, 650], [330, 640], [372, 650]],
  [[245, 300], [300, 315], [340, 330], [380, 360], [410, 400]],
  [[455, 500], [520, 560], [545, 600]],
  [[330, 700], [300, 725], [270, 760], [250, 800]],
].forEach((p) => pathRibbon(p, 1.7, gravel));
{
  const lily = [[402, 644], [416, 636], [432, 638], [444, 648], [446, 660], [434, 670], [416, 668], [404, 658]].map(([px, py]) => fromPx(px, py));
  let y = 1e9;
  lily.forEach(([x, z]) => { y = Math.min(y, groundH(x, z)); });
  const lilyMat = new THREE.MeshStandardMaterial({ color: '#2f6b5a', roughness: 0.45, transparent: true, opacity: 0.92, flatShading: true });
  const pond = polyMesh(lily, y + 0.2, lilyMat);
  pond.receiveShadow = true;
  scene.add(pond);
  const padMat = new THREE.MeshStandardMaterial({ color: '#3f7d34', roughness: 1, flatShading: true });
  [[418, 652], [430, 656], [424, 646]].forEach(([px, py]) => {
    const [x, z] = fromPx(px, py);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 2.2), padMat);
    pad.position.set(x, y + 0.45, z);
    scene.add(pad);
  });
}

// ---------- buildings ----------
const COLORS = { ter: '#b5613f', slate: '#5e5650', white: '#f1efe8' };
const WALL = { ter: '#efe6d6', slate: '#e9e2d3', white: '#f6f4ee' };
const winMats = [];
function facadeTex(floors) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64 * floors; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  for (let f = 0; f < floors; f++) { const y0 = f * 64; g.fillStyle = '#d9cfbd'; g.fillRect(0, y0 + 58, 128, 6); // floor band
    for (let k = 0; k < 4; k++) { g.fillStyle = '#3c4a52'; g.fillRect(k * 32 + 6, y0 + 16, 20, 36); g.fillStyle = '#7a5a3a'; g.fillRect(k * 32 + 2, y0 + 50, 28, 4); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; return t;
}
function emissiveTex(floors) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64 * floors; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, c.height);
  for (let f = 0; f < floors; f++) for (let k = 0; k < 4; k++) { if (Math.random() < 0.8) { g.fillStyle = '#ffb35a'; g.fillRect(k * 32 + 6, f * 64 + 16, 20, 36); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; return t;
}
const facade = { 1: facadeTex(1), 2: facadeTex(2), 3: facadeTex(3), 4: facadeTex(4), 6: facadeTex(6) }, emis = { 1: emissiveTex(1), 2: emissiveTex(2), 3: emissiveTex(3), 4: emissiveTex(4), 6: emissiveTex(6) };
function stackRoof(grp, w, d, y, color) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
  const steps = Math.max(2, Math.min(5, Math.round(Math.min(w, d) / 5)));
  for (let s = 0; s < steps; s++) {
    const inset = s / steps;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(Math.max(BLOCK, w * (1 - inset * 0.85)), 1, Math.max(BLOCK, d * (1 - inset * 0.85))), mat);
    slab.position.y = y + s + 0.5;
    slab.castShadow = true;
    grp.add(slab);
  }
}
function hipRoof(w, d, h, type) {
  const o = 0.9; const W = w / 2 + o, Dd = d / 2 + o; let r;
  if (type === 'gable') { const v = [-W, 0, -Dd, W, 0, -Dd, W, 0, Dd, -W, 0, Dd, -W, h, 0, W, h, 0];
    const idx = [0, 4, 5, 0, 5, 1, 3, 2, 5, 3, 5, 4, 0, 3, 4, 1, 5, 2]; r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); r.setIndex(idx); }
  else { const long = W >= Dd; const rl = long ? Math.max(0, W - Dd) : Math.max(0, Dd - W);
    const v = long ? [-W, 0, -Dd, W, 0, -Dd, W, 0, Dd, -W, 0, Dd, -rl, h, 0, rl, h, 0] : [-W, 0, -Dd, W, 0, -Dd, W, 0, Dd, -W, 0, Dd, 0, h, -rl, 0, h, rl];
    const idx = long ? [0, 4, 5, 0, 5, 1, 3, 2, 5, 3, 5, 4, 0, 3, 4, 1, 5, 2] : [0, 4, 1, 3, 2, 5, 0, 3, 5, 0, 5, 4, 1, 4, 5, 1, 5, 2];
    r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); r.setIndex(idx); }
  r = r.toNonIndexed(); r.computeVertexNormals(); return r;
}
const pickables = []; const labelObjs = [];
function shortLabel(text) {
  if (!MOBILE) return text;
  const map = {
    'Lake-View Rooms': 'Lake rooms',
    'Clubhouse · Lake-View Restobar': 'Clubhouse',
    'Saltt · Common House': 'Saltt',
    'Wellness / Spa': 'Wellness',
    'Grove Villa': 'Grove Villa',
    'Lawn-View Rooms': 'Lawn rooms',
    'Sports Courts': 'Courts',
    'Event Pavilion': 'Pavilion',
    'Infinity Pool': 'Pool',
    'Wedding Lawn': 'Wedding lawn',
    'Polyhouse Farm': 'Polyhouse',
    'Event Ground / Parking': 'Event ground',
    'Karjat–Chowk Road': 'Road',
    'Helipad': 'Helipad',
    'Business Center': 'Business center',
    'Rose Garden Residence': 'Rose Garden',
    'Mehendi on the lawn': 'Mehendi',
    'Welcome dinner': 'Welcome',
  };
  return map[text] || text;
}
function buildSpecial(b, grp, wh) {
  const style = b.style;
  if (!style) return false;
  if (style === 'lakewing') {
    const wall = new THREE.MeshStandardMaterial({ color: '#f7f4ee', roughness: .86 });
    const stone = new THREE.MeshStandardMaterial({ color: '#8a837c', roughness: .95 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, wh, b.d), wall);
    body.position.y = wh / 2; body.castShadow = true; body.receiveShadow = true; grp.add(body);
    [-1, 1].forEach((s) => {
      const end = new THREE.Mesh(new THREE.BoxGeometry(1.4, wh + 0.4, b.d + 0.3), stone);
      end.position.set(s * b.w / 2, wh / 2, 0); grp.add(end);
    });
    const roof = new THREE.Mesh(hipRoof(b.w, b.d, Math.min(b.w, b.d) * 0.26, 'hip'), new THREE.MeshStandardMaterial({ color: '#7a4630', roughness: .72, flatShading: true }));
    roof.position.y = wh; roof.castShadow = true; grp.add(roof);
    for (let f = 1; f <= b.fl; f++) {
      const bal = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.94, 0.28, 1.35), new THREE.MeshStandardMaterial({ color: '#e4ddd0' }));
      bal.position.set(0, f * (wh / b.fl) - 0.15, b.d / 2 + 0.55); grp.add(bal);
    }
    return true;
  }
  if (style === 'container') {
    const olive = new THREE.MeshStandardMaterial({ color: '#6f7344', roughness: .55, metalness: .15 });
    const glass = new THREE.MeshStandardMaterial({ color: '#c9d7de', roughness: .15, transparent: true, opacity: .55 });
    const left = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.42, wh, b.d), olive);
    left.position.set(-b.w * 0.26, wh / 2, 0); left.castShadow = true; grp.add(left);
    const right = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.42, wh, b.d), olive);
    right.position.set(b.w * 0.26, wh / 2, 0); right.castShadow = true; grp.add(right);
    const link = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.16, wh * 0.72, b.d * 0.55), glass);
    link.position.set(0, wh * 0.45, 0); grp.add(link);
    return true;
  }
  if (style === 'kiosk') {
    const glass = new THREE.MeshStandardMaterial({ color: '#e7eef2', roughness: .12, transparent: true, opacity: .62 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(b.w, 3.2, b.d), glass);
    box.position.y = 1.6; grp.add(box);
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.4, 0.45, b.d + 0.4), new THREE.MeshStandardMaterial({ color: '#2c3136' }));
    fascia.position.y = 3.35; grp.add(fascia);
    return true;
  }
  if (style === 'hipgrey') {
    const col = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: .8 });
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 3.4, 6), col);
      post.position.set(sx * (b.w / 2 - 0.6), 1.7, sz * (b.d / 2 - 0.6)); grp.add(post);
    });
    const roof = new THREE.Mesh(hipRoof(b.w, b.d, 2.4, 'hip'), new THREE.MeshStandardMaterial({ color: '#c5c8c2', roughness: .45, metalness: .25, flatShading: true }));
    roof.position.y = 3.4; roof.castShadow = true; grp.add(roof);
    return true;
  }
  if (style === 'coco') {
    const glass = new THREE.MeshStandardMaterial({ color: '#d5e2dc', roughness: .1, transparent: true, opacity: .58 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(b.w, 2.8, b.d), glass);
    box.position.y = 1.4; grp.add(box);
    const roof = new THREE.Mesh(hipRoof(b.w, b.d, 1.1, 'hip'), new THREE.MeshStandardMaterial({ color: '#1e4a34', roughness: .5, metalness: .2, flatShading: true }));
    roof.position.y = 2.8; grp.add(roof);
    const sign = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.12, 16), new THREE.MeshStandardMaterial({ color: '#d12b78', roughness: .4 }));
    sign.rotation.x = Math.PI / 2; sign.position.set(0, 2.2, b.d / 2 + 0.2); grp.add(sign);
    return true;
  }
  if (style === 'cottage') {
    const wall = new THREE.MeshStandardMaterial({ color: '#e4c85a', roughness: .8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, 3.1, b.d), wall);
    body.position.y = 1.55; body.castShadow = true; grp.add(body);
    const roof = new THREE.Mesh(hipRoof(b.w, b.d, 1.3, 'hip'), new THREE.MeshStandardMaterial({ color: '#c4a06a', roughness: .75, flatShading: true }));
    roof.position.y = 3.1; roof.castShadow = true; grp.add(roof);
    return true;
  }
  return false;
}
function makeLabel(text, pos, cls = '', priority = 2) {
  const div = document.createElement('div');
  div.className = 'lbl ' + cls;
  div.textContent = shortLabel(text);
  div.dataset.full = text;
  if (cls.indexOf('venue') !== -1) {
    div.addEventListener('pointerdown', (e) => e.stopPropagation());
    div.addEventListener('click', (e) => {
      e.stopPropagation();
      const area = areaByName(text);
      if (!area) return;
      showPlace(area);
    });
  }
  const o = new CSS2DObject(div);
  o.position.copy(pos);
  o.userData.priority = priority;
  o.userData.full = text;
  scene.add(o);
  labelObjs.push(o);
  return o;
}
const GUEST_SPOTS = [
  { name: 'Central Lawn', x: 2.2, z: 58 },
  { name: 'The Lake Side', x: 236, z: 318, lawn: 11000 },
  { name: 'The Business Centre', x: 186, z: 220 },
  { name: 'Rose Garden Residence', x: 176, z: 124 },
  { name: 'Hill Top', x: -250, z: 210, lawn: 11000 },
];
const GUEST_VENUES = new Set(GUEST_SPOTS.map((spot) => spot.name));
const INFO = {
  'The Lake Side': 'The open lawn along the east shore of the lake.',
  'Hill Top': 'The open hilltop garden on the southwest side of the farm.',
  'Central Lawn': 'The open lawn in the middle of the farm.',
  'The Business Centre': 'The meeting room on the east side of the lake.',
  'Rose Garden Residence': 'This is where the wedding guests are staying.',
};
const lakeEaveMat = new THREE.MeshStandardMaterial({ color: '#e2c15a', roughness: 0.4, metalness: 0.12 });
const lakeBalMat = new THREE.MeshStandardMaterial({ color: '#f7f4ee', roughness: 0.65 });
const lakeRailMat = new THREE.MeshStandardMaterial({ color: '#d5e4e2', transparent: true, opacity: 0.5, roughness: 0.15 });
const lakeStoneMat = new THREE.MeshStandardMaterial({ color: '#9a958c', roughness: 1 });
function addLakeFace(grp, b, fh) {
  // Balconies run along the long face that looks over the lake: south on the
  // wings, east on the short wing at the west shore. OLEANDER16 shows a white
  // slab and a pale rail on every bay, with a stone bank under the ground floor.
  const alongX = b.w >= b.d;
  const length = alongX ? b.w : b.d;
  const thick = alongX ? b.d : b.w;
  const n = Math.max(3, Math.round(length / 6.5));
  const bay = length / n;
  const slabAlong = bay * 0.72;
  const slabOut = 1.45;
  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(alongX ? length + 0.6 : 1.2, 2.2, alongX ? 1.2 : length + 0.6),
    lakeStoneMat
  );
  if (alongX) skirt.position.set(0, -0.2, thick / 2 + 0.4);
  else skirt.position.set(thick / 2 + 0.4, -0.2, 0);
  skirt.castShadow = true;
  grp.add(skirt);
  for (let floor = 0; floor < b.fl; floor++) {
    const y = floor === 0 ? 0.55 : fh * floor + 0.12;
    for (let k = 0; k < n; k++) {
      const along = -length / 2 + (k + 0.5) * bay;
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? slabAlong : slabOut, 0.14, alongX ? slabOut : slabAlong),
        lakeBalMat
      );
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? slabAlong : 0.08, 0.72, alongX ? 0.08 : slabAlong),
        lakeRailMat
      );
      if (alongX) {
        slab.position.set(along, y, thick / 2 + slabOut / 2);
        rail.position.set(along, y + 0.48, thick / 2 + slabOut - 0.05);
      } else {
        slab.position.set(thick / 2 + slabOut / 2, y, along);
        rail.position.set(thick / 2 + slabOut - 0.05, y + 0.48, along);
      }
      slab.castShadow = true;
      grp.add(slab, rail);
    }
  }
}
// The satellite frame is older than the hotel. The family says every guest
// stays in a new hotel beside the business center, so the pair sits on the
// open ground east of the clubhouse until a newer photo can place the footprint.
D.buildings.push(
  { x: 190, z: 150, w: 22, d: 14, rot: 0, fl: 2, roof: 'hip', col: 'slate', label: 'Business Center', group: 'center' },
  { x: 176, z: 124, w: 36, d: 14, rot: 8, fl: 4, roof: 'hip', col: 'white', label: 'Rose Garden Residence', group: 'hotel' },
  { x: 198, z: 128, w: 8, d: 14, rot: 8, fl: 6, roof: 'hip', col: 'white', label: null, group: 'hotel' },
);
const pads = D.buildings.map((b) => ({ b, y: footprintSeat(b).hi }));
D.buildings.forEach((b, i) => {
  const grp = new THREE.Group(); const fl = b.fl, fh = 3.6 * HSCALE, wh = fl * fh;
  const base = pads[i].y; const plinth = base - rawH(b.x, b.z) + 3;
  const wallCol = WALL[b.col] || '#eee';
  if (buildSpecial(b, grp, wh)) {
    /* styled from the venue photos */
  } else if (b.roof === 'tent') {
    const m = new THREE.MeshStandardMaterial({ color: '#fbfaf6', roughness: .7 });
    const n = Math.max(2, Math.round(b.w / 10)); for (let k = 0; k < n; k++) { const c = new THREE.Mesh(new THREE.BoxGeometry(b.w / n * 0.92, 3, b.d * 0.7), m); c.position.set(-b.w / 2 + (k + .5) * b.w / n, 5.2, 0); c.castShadow = true; grp.add(c); const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w / n * 0.7, 1.2, b.d * 0.45), m); cap.position.set(c.position.x, 7.2, 0); grp.add(cap); const p = new THREE.Mesh(new THREE.BoxGeometry(b.w / n * 0.98, 3.2, b.d * .86), new THREE.MeshStandardMaterial({ color: '#fff', transparent: true, opacity: .55 })); p.position.set(c.position.x, 1.6, 0); grp.add(p); }
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(b.w, plinth, b.d), new THREE.MeshStandardMaterial({ color: '#cfc3ad', roughness: 1 }));
    skirt.position.y = -plinth / 2 + 0.2;
    grp.add(skirt);
  } else {
    const ft = facade[fl].clone(); ft.needsUpdate = true; ft.repeat.set(Math.max(1, Math.round(b.w / 7)), 1);
    const et = emis[fl].clone(); et.needsUpdate = true; et.repeat.copy(ft.repeat);
    const ftd = facade[fl].clone(); ftd.needsUpdate = true; ftd.repeat.set(Math.max(1, Math.round(b.d / 7)), 1);
    const etd = emis[fl].clone(); etd.needsUpdate = true; etd.repeat.copy(ftd.repeat);
    const mW = new THREE.MeshStandardMaterial({ color: wallCol, map: ft, emissiveMap: et, emissive: '#ffb060', emissiveIntensity: 0, roughness: 1, flatShading: true });
    const mD = new THREE.MeshStandardMaterial({ color: wallCol, map: ftd, emissiveMap: etd, emissive: '#ffb060', emissiveIntensity: 0, roughness: 1, flatShading: true });
    const mT = new THREE.MeshStandardMaterial({ color: wallCol, roughness: 1, flatShading: true });
    winMats.push(mW, mD);
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, wh, b.d), [mD, mD, mT, mT, mW, mW]); body.position.y = wh / 2; body.castShadow = true; body.receiveShadow = true; grp.add(body);
    const pl = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.6, plinth, b.d + 1.6), new THREE.MeshStandardMaterial({ color: b.col === 'slate' ? '#4b4744' : '#cfc3ad', roughness: 1 })); pl.position.y = -plinth / 2 + 0.3; pl.receiveShadow = true; grp.add(pl);
    const roofHex = b.group === 'lake' ? '#a56b43' : b.group === 'club' ? '#5c463c' : null;
    const roofCol = new THREE.Color(roofHex || COLORS[b.col]);
    if (b.roof === 'flatc') {
      const r = new THREE.Mesh(new THREE.BoxGeometry(b.w + 1.5, 1.2, b.d + 1.5), new THREE.MeshStandardMaterial({ color: roofCol, roughness: .8 })); r.position.y = wh + .6; r.castShadow = true; grp.add(r);
      const court = new THREE.Mesh(new THREE.BoxGeometry(b.w * .4, 1.4, b.d * .45), new THREE.MeshStandardMaterial({ color: '#6aa35a' })); court.position.y = wh + .8; grp.add(court);
      const pool = new THREE.Mesh(new THREE.BoxGeometry(b.w * .25, 1.5, b.d * .3), new THREE.MeshStandardMaterial({ color: '#3fc4d8', roughness: .1, emissive: '#0a4a55', emissiveIntensity: .3 })); pool.position.y = wh + .85; grp.add(pool);
    } else {
      stackRoof(grp, b.w + 1, b.d + 1, wh, roofCol);
      if (b.group === 'lake') {
        const overhang = 1.05;
        const band = 0.42;
        const y = wh + 0.06;
        [
          [b.w + overhang * 2, 0.28, band, 0, y, b.d / 2 + overhang - band / 2],
          [b.w + overhang * 2, 0.28, band, 0, y, -(b.d / 2 + overhang - band / 2)],
          [band, 0.28, b.d + overhang * 2, b.w / 2 + overhang - band / 2, y, 0],
          [band, 0.28, b.d + overhang * 2, -(b.w / 2 + overhang - band / 2), y, 0],
        ].forEach(([w, h, d, x, yy, z]) => {
          const trim = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lakeEaveMat);
          trim.position.set(x, yy, z);
          grp.add(trim);
        });
        addLakeFace(grp, b, fh);
      }
    }
  }
  grp.position.set(b.x, base, b.z); grp.rotation.y = -THREE.MathUtils.degToRad(b.rot);
  const guestLabel = GUEST_VENUES.has(b.label) ? b.label : '';
  grp.userData = { label: guestLabel, group: b.group }; scene.add(grp); pickables.push(grp);
  if (guestLabel && !GUEST_SPOTS.some((spot) => spot.name === guestLabel)) makeLabel(guestLabel, new THREE.Vector3(b.x, base + wh + 14, b.z), 'venue', 10);
});
// pools & decks
const poolMat = new THREE.MeshStandardMaterial({ color: '#36c2d6', roughness: 0.05, metalness: 0.1, emissive: '#0c6a78', emissiveIntensity: 0.35 });
const deckMat = new THREE.MeshStandardMaterial({ color: '#8a6440', roughness: .85 });
Object.entries(D.pools).forEach(([k, poly]) => {
  let hi = -1e9, lo = 1e9; poly.forEach(([x, z]) => { const h = groundH(x, z); hi = Math.max(hi, h); lo = Math.min(lo, h); });
  const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, w = Math.max(...xs) - Math.min(...xs), d = Math.max(...zs) - Math.min(...zs);
  const deckH = Math.max(3, hi - lo + 1.2);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(w + 8, deckH, d + 8), deckMat); deck.position.set(cx, hi - deckH / 2, cz); deck.receiveShadow = true; deck.castShadow = true; scene.add(deck);
  const y = hi + 0.35;
  const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), poolMat); p.position.set(cx, y, cz); scene.add(p);
  // loungers
  for (let i = 0; i < Math.floor(d / 4); i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(1, .5, 2), new THREE.MeshStandardMaterial({ color: '#f4efe4' })); l.position.set(cx - w / 2 - 2.5, y + .3, cz - d / 2 + 2 + i * 4); l.rotation.y = Math.PI / 2; l.castShadow = true; scene.add(l); }
  if (k === 'club') {
    /* The pool bar is not a guest place. */
  }
});
// greenhouses
{ const gm = new THREE.MeshStandardMaterial({ color: '#e9f1f3', roughness: .3, transparent: true, opacity: .82, side: THREE.DoubleSide });
  D.greenhouses.forEach(g => { const y = groundH(g.x, g.z); const m = new THREE.Mesh(new THREE.BoxGeometry(g.w, 3.2, g.d), gm); m.position.set(g.x, y + 1.6, g.z); m.castShadow = true; scene.add(m); }); }
// gazebo
{ const g = D.gazebo, y = groundH(g.x, g.z); const grp = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(g.r * 2, 1, g.r * 2), new THREE.MeshStandardMaterial({ color: '#d8cdb8', flatShading: true })); floor.position.y = .5; grp.add(floor);
  for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; const c = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.2, 0.6), new THREE.MeshStandardMaterial({ color: '#fff', flatShading: true })); c.position.set(Math.cos(a) * g.r * .75, 3, Math.sin(a) * g.r * .75); c.castShadow = true; grp.add(c); }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(g.r * 2.3, 1, g.r * 2.3), new THREE.MeshStandardMaterial({ color: '#f5f2ea', flatShading: true })); roof.position.y = 5.6; roof.castShadow = true; grp.add(roof);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(g.r * 1.2, 1, g.r * 1.2), new THREE.MeshStandardMaterial({ color: '#f5f2ea', flatShading: true })); cap.position.y = 6.6; grp.add(cap);
  grp.position.set(g.x, y, g.z); scene.add(grp); }
// helipad
{ const [x, z] = D.helipad; const y = rawH(x, z) + .55; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#9a9c9e'; g.beginPath(); g.arc(64, 64, 63, 0, 7); g.fill(); g.strokeStyle = '#f4f4f2'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.stroke(); g.fillStyle = '#f7f7f5'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.CircleGeometry(8, 40), new THREE.MeshStandardMaterial({ map: t })); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); }
// The Nest: nine cabins, pool, hex gazebo, pavilion. The March 2024 image has no cabin row yet, so the compound sits on the west lawn beside the stream.
{
  const nest = D.labels.find((l) => l.t === 'The Nest');
  if (nest) {
    const [ox, oz] = nest.p;
    const y0 = groundH(ox, oz);
    const grp = new THREE.Group();
    const roofM = new THREE.MeshStandardMaterial({ color: '#c8ccd0', metalness: .35, roughness: .42 });
    const wallM = new THREE.MeshStandardMaterial({ color: '#f3eadc', roughness: .84 });
    function cabin(x, z) {
      const c = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.1, 5.8), wallM);
      body.position.y = 1.55; body.castShadow = true; c.add(body);
      const roof = new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), roofM);
      roof.scale.set(1.05, 0.22, 0.82); roof.position.y = 3.05; c.add(roof);
      c.position.set(x, 0, z); grp.add(c);
    }
    for (let i = 0; i < 6; i++) cabin(-18 + i * 8.4, -11);
    for (let i = 0; i < 3; i++) cabin(-28, -2 + i * 8.6);
    const pool = new THREE.Mesh(new THREE.BoxGeometry(9, 0.35, 14), poolMat);
    pool.position.set(-2, 0.25, 1); grp.add(pool);
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.3, 0.35, 6), new THREE.MeshStandardMaterial({ color: '#8e9398', metalness: .2, roughness: .5 }));
    hex.position.set(-2, 3.1, 14); grp.add(hex);
    const pav = new THREE.Mesh(hipRoof(16, 10, 3.2, 'gable'), new THREE.MeshStandardMaterial({ color: '#7f8c96', metalness: .25, roughness: .45, flatShading: true }));
    pav.position.set(-22, 3.2, 18); pav.castShadow = true; grp.add(pav);
    grp.position.set(ox, y0, oz); scene.add(grp);
  }
}
// Hill Top and The Lake Side are open lawns, not buildings.
GUEST_SPOTS.filter((spot) => spot.lawn).forEach((spot) => {
  const radius = Math.sqrt(spot.lawn * 0.092903 / Math.PI);
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24), new THREE.MeshStandardMaterial({ color: '#7cbc4e', roughness: 1 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(spot.x, groundH(spot.x, spot.z) + 0.45, spot.z);
  mesh.receiveShadow = true; scene.add(mesh);
});

// ---------- trees (instanced) ----------
const shadowCasters = [];
{
  let T = D.trees;
  if (liteOn()) T = T.filter((_, i) => i % 4 === 0);
  else if (MOBILE) T = T.filter((tr, i) => tr[3] >= 0.9 || (i % 2 === 0));
  const counts = [0, 0, 0, 0]; T.forEach(t => counts[t[2]]++);
  const canopyGeo = [new THREE.BoxGeometry(1.7, 1.3, 1.7), new THREE.BoxGeometry(2, 1.1, 2), new THREE.BoxGeometry(1.3, 2.4, 1.3), null];
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 1 });
  // Leaves within a few meters of the eye are hidden, so a walk never sits inside a canopy.
  canopyMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCanopyWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vCanopyWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCanopyWorld;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (distance(vCanopyWorld, cameraPosition) < 6.0) discard;');
  };
  canopyMat.customProgramCacheKey = () => 'canopy-near-hide';
  const trunkGeo = new THREE.BoxGeometry(0.7, 1, 0.7); trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4b32', roughness: 1 });
  const meshes = canopyGeo.map((g, k) => g ? new THREE.InstancedMesh(g, canopyMat, counts[k]) : null);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, T.length);
  // palms
  const palmGeo = (() => {
    const leaf = new THREE.BoxGeometry(4.2, 0.45, 1);
    leaf.translate(1.2, 0.8, 0);
    const gs = [leaf];
    for (let k = 1; k < 4; k++) { const f = leaf.clone(); f.rotateY(k * Math.PI / 2); gs.push(f); }
    return mergeGeos(gs);
  })();
  const palms = new THREE.InstancedMesh(palmGeo, canopyMat, counts[3]);
  const greens = ['#3d6b35', '#4a7a3a', '#55853f', '#36602f', '#5f8f44', '#6b9a48', '#4f6f2e', '#7a8f3a'];
  const ci = [0, 0, 0, 0]; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  T.forEach(([x, z, k, sz], i) => {
    const y = groundH(x, z); const th = (k == 3 ? 9 : k == 2 ? 3 : 3.5) * sz * HSCALE;
    q.identity();
    m4.compose(p.set(x, y, z), q, s.set(sz * (k == 3 ? .7 : 1), th, sz * (k == 3 ? .7 : 1))); trunks.setMatrixAt(i, m4);
    const r = (k == 0 ? 4.2 : k == 1 ? 4.6 : 2.8) * sz;
    if (k == 3) { m4.compose(p.set(x, y + th, z), q, s.set(1, 1, 1)); palms.setMatrixAt(ci[3], m4); palms.setColorAt(ci[3]++, col.set('#5d8a3c')); return; }
    m4.compose(p.set(x, y + th + r * (k == 2 ? 1.1 : 0.7), z), q, s.set(r, r * (k == 2 ? 1.2 : 1) * (HSCALE * .85), r)); meshes[k].setMatrixAt(ci[k], m4);
    col.set(greens[(Math.random() * greens.length) | 0]).offsetHSL((Math.random() - .5) * .03, 0, (Math.random() - .5) * .06);
    if (Math.random() < 0.012) col.set(Math.random() < .5 ? '#d9693a' : '#e8a93c'); // flame-of-the-forest / gulmohar accents
    meshes[k].setColorAt(ci[k]++, col);
  });
  [...meshes, palms, trunks].forEach(m => { if (!m) return; m.castShadow = shadowsOn(); m.receiveShadow = true; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; scene.add(m); shadowCasters.push(m); });
}
function mergeGeos(gs) { const pos = [], nor = []; gs.forEach(g => { const n = g.toNonIndexed(); n.computeVertexNormals(); pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g; }

// ---------- Sahyadri backdrop ----------
// Karjat sits in a valley. The Western Ghats, and the Matheran
// tableland to the northeast, are drawn here as stepped heightfields: forested
// slopes, a broader crest on the tableland, and hazier colour farther away.
// They are still artistic, not the surveyed DEM. See sources.md.
{
  const yBase = -8;
  const plain = new THREE.Mesh(new THREE.CircleGeometry(9000, 80), new THREE.MeshStandardMaterial({ color: '#c6c2a4', roughness: 1 }));
  plain.rotation.x = -Math.PI / 2;
  plain.position.y = yBase;
  scene.add(plain);
  const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1))); return t * t * (3 - 2 * t); };
  const na = MOBILE ? 80 : 128;
  const nr = MOBILE ? 18 : 28;
  function addRidge(spec) {
    const { r0, r1, a0, a1, amp, radialPow, haze, rock, freq, base, peaks } = spec;
    const pos = [], col = [], idx = [];
    const soil = new THREE.Color('#6d5a42');
    const forest = new THREE.Color('#3f6a38');
    const slope = new THREE.Color('#5d7a48');
    const stone = new THREE.Color('#8d877c');
    const mist = new THREE.Color('#8ea4b6');
    const tmp = new THREE.Color();
    const span = a1 - a0;
    const full = Math.abs(span) > Math.PI * 1.98;
    for (let j = 0; j <= nr; j++) {
      const v = j / nr;
      const rad = r0 + (r1 - r0) * v;
      const radial = Math.sin(Math.PI * v) ** radialPow;
      for (let i = 0; i <= na; i++) {
        const u = i / na;
        const a = a0 + span * u;
        let along = base;
        for (const p of peaks) {
          let d = Math.abs(a - p.a);
          d = Math.min(d, Math.PI * 2 - d);
          along += p.amp * Math.exp(-(d * d) / (2 * p.w * p.w));
        }
        along = Math.min(1, along);
        const endFade = full ? 1 : Math.sin(Math.PI * u) ** 0.55;
        const h = Math.round((amp * radial * along * endFade * (1 + 0.045 * Math.sin(a * freq + v * 2.4))) / 40) * 40;
        pos.push(Math.cos(a) * rad, yBase + h, Math.sin(a) * rad);
        const t = amp > 0 ? Math.min(1, h / amp) : 0;
        tmp.copy(soil).lerp(forest, smoothstep(0.04, 0.28, t));
        tmp.lerp(slope, smoothstep(0.2, 0.62, t));
        tmp.lerp(stone, smoothstep(0.72, 1, t) * rock);
        tmp.lerp(mist, haze * (0.45 + 0.55 * (1 - t)));
        col.push(tmp.r, tmp.g, tmp.b);
      }
    }
    const stride = na + 1;
    for (let j = 0; j < nr; j++) {
      for (let i = 0; i < na; i++) {
        const a = j * stride + i;
        idx.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, fog: false, flatShading: true }));
    scene.add(mesh);
  }
  // The opening camera looks northeast. These layers sit in that view, each
  // farther ridge bluer and lighter. Fog is off on the meshes so the far plane
  // and the scene fog cannot erase them; the haze is in the colour.
  addRidge({
    r0: 1750, r1: 2550, a0: -1.7, a1: 0.45, amp: 520, radialPow: 0.8, haze: 0, rock: 0.1, freq: 4, base: 0.08,
    peaks: [{ a: -1.15, amp: 0.55, w: 0.1 }, { a: -0.78, amp: 1, w: 0.11 }, { a: -0.38, amp: 0.7, w: 0.1 }],
  });
  addRidge({
    r0: 2400, r1: 3600, a0: -1.55, a1: 0.3, amp: 860, radialPow: 0.65, haze: 0.48, rock: 0.25, freq: 2, base: 0.1,
    peaks: [{ a: -1.05, amp: 0.65, w: 0.14 }, { a: -0.55, amp: 1, w: 0.16 }],
  });
  addRidge({
    r0: 3200, r1: 4800, a0: -1.35, a1: 0.1, amp: 1040, radialPow: 0.45, haze: 0.78, rock: 0.5, freq: 1.5, base: 0.18,
    peaks: [{ a: -0.72, amp: 1, w: 0.28 }],
  });
}
makeLabel('N ↑', new THREE.Vector3(0, 40, -HALF - 30), 'north', 1);
GUEST_SPOTS.forEach((spot) => {
  const y = groundH(spot.x, spot.z);
  makeLabel(spot.name, new THREE.Vector3(spot.x, y + 26, spot.z), 'venue', 10);
});

// ---------- passport places, events, guest photos ----------
function localized(key, fallback) {
  if (!window.OF_t || !window.OF_lang || window.OF_lang() === 'en') return fallback;
  const hit = window.OF_t(key);
  return hit === key ? fallback : hit;
}
function slugId(name) {
  return String(name).toLowerCase().replace(/\(inferred\)/gi, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
}
function safePhotoPath(p) {
  if (!p || typeof p !== 'string') return '';
  if (p.includes('..') || p.includes('\\') || p.includes('://') || p.startsWith('/')) return '';
  if (!/^[\w./-]+$/.test(p)) return '';
  return p;
}
const areas = [];
const areaSeen = new Set();
function addArea(name, x, z, radius) {
  const id = slugId(name);
  if (!id || areaSeen.has(id)) return;
  areaSeen.add(id);
  areas.push({ id, name, x, z, radius, albumId: 'stamp-' + id });
}
GUEST_SPOTS.forEach((spot) => addArea(spot.name, spot.x, spot.z, spot.lawn ? 40 : 34));
const events = (Array.isArray(window.OF_EVENTS) ? window.OF_EVENTS : []).filter((ev) => ev && typeof ev.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(ev.id));
window.OFAlbumNames = {};
areas.forEach((a) => { window.OFAlbumNames[a.albumId] = a.name; });
events.forEach((ev) => { window.OFAlbumNames[ev.id] = ev.name; });

const PASS_KEY = 'oleander-farms-passport-v1';
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function loadPass() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(PASS_KEY) || '{}'); } catch { raw = {}; }
  const stamps = Array.isArray(raw.stamps) ? [...new Set(raw.stamps.filter((id) => areas.some((a) => a.id === id)))] : [];
  const id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id.toLowerCase() : crypto.randomUUID();
  const name = typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) : '';
  return { id, name, stamps, celebrated: !!raw.celebrated };
}
let pass = loadPass();
function savePass() {
  localStorage.setItem(PASS_KEY, JSON.stringify({ id: pass.id, name: pass.name, stamps: pass.stamps, celebrated: pass.celebrated }));
}
savePass();
function areaByName(name) { return areas.find((a) => a.name === name); }
function areaById(id) { return areas.find((a) => a.id === id); }

let eventSetups = [];
let setupLatch = {};

const flagMat = new THREE.MeshStandardMaterial({ color: '#8c3a4a', roughness: 0.7 });
const poleMat = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.8 });
events.forEach((ev) => {
  const area = areaByName(ev.area);
  if (!area) return;
  const grp = new THREE.Group();
  const y = groundH(area.x, area.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 8, 6), poleMat);
  pole.position.y = 4;
  const flag = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.8, 0.25), flagMat);
  flag.position.set(2.4, 7.2, 0);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 18), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  hit.position.y = 8;
  grp.add(pole, flag, hit);
  grp.position.set(area.x, y, area.z);
  grp.userData.event = ev;
  scene.add(grp);
  pickables.push(grp);
  const label = labelObjs.find((o) => o.userData.full === ev.area);
  if (!label) return;
  label.userData.eventId = ev.id;
  const line = document.createElement('span');
  line.className = 'lbl-event';
  line.hidden = true;
  line.textContent = ev.name;
  label.element.append(line);
});

// ---------- event setups ----------
const setupMat = {
  marigold: new THREE.MeshStandardMaterial({ color: '#e0a030', roughness: 0.72 }),
  brass: new THREE.MeshStandardMaterial({ color: '#c4a15a', roughness: 0.42, metalness: 0.35 }),
  cloth: new THREE.MeshStandardMaterial({ color: '#f7f1e6', roughness: 0.9 }),
  seat: new THREE.MeshStandardMaterial({ color: '#c9b79a', roughness: 0.86 }),
  cushion: new THREE.MeshStandardMaterial({ color: '#f3e2b0', roughness: 0.8 }),
  wood: new THREE.MeshStandardMaterial({ color: '#8d6b45', roughness: 0.82 }),
  post: new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.8 }),
  figure: new THREE.MeshStandardMaterial({ color: '#efe6d6', roughness: 0.75 }),
};
function setupMesh(geo, mat, x, y, z) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function addSeating(grp) {
  const seat = new THREE.BoxGeometry(1.35, 0.42, 0.62);
  const cushion = new THREE.CylinderGeometry(0.46, 0.5, 0.2, 14);
  const post = new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const block = setupMesh(seat, setupMat.seat, Math.cos(a) * 6.2, 0.21, Math.sin(a) * 6.2);
    block.rotation.y = Math.PI / 2 - a;
    grp.add(block);
    if (i % 3 === 0) {
      grp.add(setupMesh(cushion, i % 6 === 0 ? setupMat.marigold : setupMat.cushion, Math.cos(a) * 3.2, 0.1, Math.sin(a) * 3.2));
    }
  }
  for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]) {
    grp.add(setupMesh(post, setupMat.post, x, 1.25, z));
  }
  grp.add(setupMesh(new THREE.BoxGeometry(3.6, 0.08, 3.6), setupMat.marigold, 0, 2.54, 0));
}
function addCushions(grp) {
  const cushion = new THREE.CylinderGeometry(0.62, 0.68, 0.24, 14);
  const pot = new THREE.CylinderGeometry(0.28, 0.4, 0.62, 8);
  const ring = (D.gazebo ? D.gazebo.r : 7) + 5;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    grp.add(setupMesh(cushion, i % 2 ? setupMat.marigold : setupMat.cushion, Math.cos(a) * ring, 0.12, Math.sin(a) * ring));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    grp.add(setupMesh(pot, setupMat.brass, Math.cos(a) * (ring + 1.8), 0.31, Math.sin(a) * (ring + 1.8)));
  }
}
function addStage(grp) {
  grp.add(setupMesh(new THREE.BoxGeometry(5.4, 0.38, 3.2), setupMat.wood, 1.5, 0.19, 0));
  const bench = new THREE.BoxGeometry(4.6, 0.4, 0.5);
  grp.add(setupMesh(bench, setupMat.seat, 1.5, 0.2, 2.05));
  grp.add(setupMesh(bench, setupMat.seat, 1.5, 0.2, 2.9));
}
function addArch(grp) {
  const post = new THREE.CylinderGeometry(0.16, 0.16, 2.8, 8);
  grp.add(setupMesh(post, setupMat.post, -1.3, 1.4, 0));
  grp.add(setupMesh(post, setupMat.post, 1.3, 1.4, 0));
  grp.add(setupMesh(new THREE.TorusGeometry(1.3, 0.12, 8, 18, Math.PI), setupMat.marigold, 0, 2.8, 0));
  const person = new THREE.CapsuleGeometry(0.34, 1.15, 4, 8);
  for (let i = 0; i < 5; i++) grp.add(setupMesh(person, setupMat.figure, -2.2 + i * 1.1, 0.915, 2.6));
}
function addMandap(grp) {
  const post = new THREE.CylinderGeometry(0.14, 0.14, 3.4, 6);
  for (const [x, z] of [[-2.2, -2.2], [2.2, -2.2], [2.2, 2.2], [-2.2, 2.2]]) {
    grp.add(setupMesh(post, setupMat.post, x, 1.7, z));
  }
  grp.add(setupMesh(new THREE.BoxGeometry(5.2, 0.1, 5.2), setupMat.marigold, 0, 3.45, 0));
}
function addTables(grp) {
  const top = new THREE.CylinderGeometry(0.85, 0.85, 0.12, 16);
  const leg = new THREE.CylinderGeometry(0.08, 0.1, 0.72, 6);
  const chair = new THREE.BoxGeometry(0.48, 0.42, 0.48);
  for (const [x, z] of [[0, 0], [0, 1.9], [0, -1.9]]) {
    grp.add(setupMesh(leg, setupMat.wood, x, 0.36, z));
    grp.add(setupMesh(top, setupMat.cloth, x, 0.76, z));
    grp.add(setupMesh(chair, setupMat.seat, x + 1.15, 0.21, z));
    grp.add(setupMesh(chair, setupMat.seat, x - 1.15, 0.21, z));
  }
}
function buildEventSetups(mod) {
  if (eventSetups.length) return;
  eventSetups = mod.layoutSetups(events, areas, D.buildings);
  const setupBuilders = {
    [mod.SETUP_KIND.mehendi]: addSeating,
    [mod.SETUP_KIND.haldi]: addCushions,
    [mod.SETUP_KIND.sangeet]: addStage,
    [mod.SETUP_KIND.baraat]: addArch,
    [mod.SETUP_KIND.pheras]: addMandap,
    [mod.SETUP_KIND.reception]: addTables,
  };
  for (const setup of eventSetups) {
    const build = setupBuilders[setup.kind];
    if (!build) continue;
    const grp = new THREE.Group();
    build(grp);
    const y = groundH(setup.x, setup.z);
    grp.position.set(setup.x, y, setup.z);
    scene.add(grp);
  }
}
function visitSetups(mod) {
  if (!eventSetups.length) return;
  const gate = mod.visitGate({ x: camera.position.x, z: camera.position.z, setups: eventSetups, latched: setupLatch });
  setupLatch = gate.latched;
  if (!gate.openId) return;
  const ev = events.find((e) => e.id === gate.openId);
  if (ev) showEvent(ev);
}

let toastTimer = 0;
function toast(text) {
  if (document.body.classList.contains('tv')) return;
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  document.body.classList.add('toast-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    document.body.classList.remove('toast-on');
  }, 2400);
}
function updatePassportButton() {
  const count = document.getElementById('passport-count');
  if (count) count.textContent = pass.stamps.length + '/' + areas.length;
  const fill = document.getElementById('passport-fill');
  if (fill) fill.style.width = (areas.length ? (pass.stamps.length / areas.length) * 100 : 0) + '%';
  const prog = document.getElementById('passport-progress');
  if (prog) prog.textContent = pass.stamps.length + ' / ' + areas.length;
}
function renderStamps() {
  const grid = document.getElementById('passport-stamps');
  if (!grid) return;
  grid.replaceChildren();
  areas.forEach((area) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stamp' + (pass.stamps.includes(area.id) ? ' got' : '');
    btn.textContent = area.name;
    btn.addEventListener('click', () => openArea(area));
    grid.append(btn);
  });
  updatePassportButton();
  if (window.__renderCollection) window.__renderCollection();
}
function collect(id) {
  if (pass.stamps.includes(id)) return false;
  pass.stamps.push(id);
  const done = pass.stamps.length === areas.length;
  if (done && !pass.celebrated) pass.celebrated = true;
  savePass();
  renderStamps();
  if (done) showComplete();
  return true;
}
function focusArea(area) {
  if (window.__exitWalk) window.__exitWalk();
  viewKey = 'focus';
  const y = groundH(area.x, area.z);
  controls.autoRotate = false;
  const rot = document.getElementById('rot');
  if (rot) rot.classList.remove('on');
  controls.minDistance = 40;
  const offset = new THREE.Vector3(-70, 62, 100);
  if (offset.length() > controls.maxDistance) controls.maxDistance = offset.length() + 20;
  controls.target.set(area.x, y + 6, area.z);
  camera.position.set(area.x + offset.x, y + 6 + offset.y, area.z + offset.z);
  controls.update();
  selectVenueLabel(area.name);
  if (window.__markFocus) window.__markFocus(area);
  poke();
}
let rotBefore = false;
function refreshPassportContent() {
  renderStamps();
  const name = document.getElementById('passport-name');
  if (name && document.activeElement !== name) name.value = pass.name;
  if (window.OFPhotos) window.OFPhotos.mountMine(document.getElementById('passport-photos'));
}
function openPassport() {
  refreshPassportContent();
  if (window.OFGuest && window.OFGuest.showPassport) window.OFGuest.showPassport();
}
function closePassport() {}
function showComplete() {
  const el = document.getElementById('complete');
  if (!el) return;
  const n = document.getElementById('complete-count');
  if (n) n.textContent = areas.length + ' / ' + areas.length;
  el.hidden = false;
}
function closeComplete() {
  const el = document.getElementById('complete');
  if (el) el.hidden = true;
}
function guestSlot(parent, albumId) {
  const slot = document.createElement('div');
  slot.className = 'guest-slot';
  parent.append(slot);
  if (window.OFPhotos) window.OFPhotos.mount(slot, albumId);
}
let selectedKey = '';
function selectVenueLabel(name) {
  labelObjs.forEach((o) => {
    const on = !!name && o.userData.full === name;
    o.element.classList.toggle('on', on);
    const line = o.element.querySelector('.lbl-event');
    if (line) line.hidden = !on;
  });
}
function showPlace(area) {
  selectedKey = area.id;
  selectVenueLabel(area.name);
  if (window.OFGuest && window.OFGuest.noteDetail) window.OFGuest.noteDetail();
  const body = document.getElementById('info-body');
  const panel = document.getElementById('info');
  if (!body || !panel) return;
  body.replaceChildren();
  const title = document.createElement('b');
  title.textContent = localized('place.' + slugId(area.name), area.name);
  body.append(title);
  const text = INFO[area.name];
  if (text) {
    body.append(document.createElement('br'));
    const span = document.createElement('span');
    span.textContent = text;
    body.append(span);
  }
  guestSlot(body, area.albumId);
  panel.classList.add('visible');
  panel.style.opacity = '1';
  collect(area.id);
}
function showEvent(ev) {
  selectedKey = ev.id;
  selectVenueLabel(ev.area);
  if (window.OFGuest && window.OFGuest.noteDetail) window.OFGuest.noteDetail();
  const body = document.getElementById('info-body');
  const panel = document.getElementById('info');
  if (!body || !panel) return;
  body.replaceChildren();
  if (window.OFWear) window.OFWear.fill(body, ev);
  const path = safePhotoPath(ev.photo);
  if (path) {
    const img = document.createElement('img');
    img.className = 'decor';
    img.alt = ev.name;
    img.src = path;
    body.append(img);
  }
  guestSlot(body, ev.id);
  panel.classList.add('visible');
  panel.style.opacity = '1';
  const area = areaByName(ev.area);
  if (area) collect(area.id);
}
function openArea(area) {
  closePassport();
  focusArea(area);
  showPlace(area);
}
window.OFPassport = {
  identity() { return { id: pass.id, name: pass.name }; },
  setName(name) {
    pass.name = String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
    savePass();
    const input = document.getElementById('passport-name');
    if (input && document.activeElement !== input && input.value !== pass.name) input.value = pass.name;
    const named = pass.name;
    if (named) {
      fetch('/api/mine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passportId: pass.id, name: named }),
      }).catch(() => {});
    }
  },
};
const passportClose = document.getElementById('passport-close');
if (passportClose) passportClose.addEventListener('click', closePassport);
const passportName = document.getElementById('passport-name');
if (passportName) passportName.addEventListener('change', () => window.OFPassport.setName(passportName.value));
const completeClose = document.getElementById('complete-close');
if (completeClose) completeClose.addEventListener('click', closeComplete);
const completePassport = document.getElementById('complete-passport');
if (completePassport) completePassport.addEventListener('click', () => { closeComplete(); openPassport(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePassport(); closeComplete(); } });
updatePassportButton();
let nextVisit = 0.8;
function checkVisits(t) {
  if (t < nextVisit) return;
  nextVisit = t + 0.45;
  const passportEl = document.getElementById('passport');
  if (passportEl && !passportEl.hidden) return;
  if (camera.position.distanceTo(controls.target) > 420) return;
  areas.forEach((area) => {
    const dx = controls.target.x - area.x;
    const dz = controls.target.z - area.z;
    if (dx * dx + dz * dz < area.radius * area.radius) collect(area.id);
  });
}

// ---------- lighting presets ----------
const presets = {
  day: { sun: [520, 700, 380], sunCol: '#fff1d6', sunI: 2.6, hemi: .95, top: '#5d9be0', bot: '#6f8a4e', fog: '#d5deC4', exp: 1.05, win: 0 },
  golden: { sun: [-700, 260, 300], sunCol: '#ffb36b', sunI: 2.8, hemi: .55, top: '#6f86c9', bot: '#ffc996', fog: '#f0c9a0', exp: 1.1, win: 0.6 },
  night: { sun: [-300, 600, -400], sunCol: '#9fb4ff', sunI: 0.7, hemi: .4, top: '#0b1430', bot: '#2b3358', fog: '#1d2340', exp: 1.45, win: 2.6 },
};
let mode = params.get('t') || 'day';
function applyPreset(k) { const P = presets[k]; mode = k; document.body.classList.toggle('night', k === 'night'); sun.position.set(...P.sun); sun.color.set(P.sunCol); sun.intensity = P.sunI; hemi.intensity = P.hemi; skyUniforms.top.value.set(P.top); skyUniforms.bottom.value.set(P.bot); scene.fog.color.set(P.fog); renderer.toneMappingExposure = P.exp; winMats.forEach(m => m.emissiveIntensity = P.win); poolMat.emissiveIntensity = k === 'night' ? 1.2 : .35; updateEnv(); document.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === k)); const themeMeta = document.querySelector('meta[name="theme-color"]'); if (themeMeta) themeMeta.setAttribute('content', k === 'night' ? '#0b1430' : k === 'golden' ? '#f0c9a0' : '#efe7da'); }
applyPreset(mode);

// ---------- views ----------
const views = {
  hero: { pos: [-760, 250, 840], tgt: [10, 28, 10] },
  aerial: { pos: [0, 1250, 120], tgt: [0, 0, 0] },
  iso: { pos: [820, 720, 820], tgt: [0, 0, 0] },
  lake: { pos: [470, 95, 560], tgt: [130, 60, 270] },
};
let viewKey = 'hero';
function contentBand() {
  const topEl = document.getElementById('top');
  const dockEl = document.getElementById('dock');
  return {
    top: (topEl ? topEl.getBoundingClientRect().bottom : 0) + 8,
    bottom: (dockEl ? dockEl.getBoundingClientRect().top : innerHeight) - 8,
    left: 10,
    right: innerWidth - 10,
  };
}
// Portrait phones were leaving the farm as a short island in a beige sky.
// Look down steeply and sit as close as the visible gap allows, then refuse
// to zoom back out into that sky.
function frameHero() {
  applyFov();
  const v = views.hero;
  if (innerWidth > 800) {
    camera.position.set(...v.pos);
    controls.target.set(...v.tgt);
    const heroDist = new THREE.Vector3(...v.pos).distanceTo(new THREE.Vector3(...v.tgt));
    controls.maxPolarAngle = MAP_MAX_POLAR;
    controls.minPolarAngle = MAP_MIN_POLAR;
    controls.maxDistance = heroDist * 1.12;
    controls.minDistance = 60;
    controls.update();
    return;
  }
  const band = contentBand();
  const view = {
    left: band.left + 6,
    right: band.right - 6,
    top: band.top + 6,
    bottom: band.bottom - 6,
  };
  let tx = 0, tz = 0;
  GUEST_SPOTS.forEach((s) => { tx += s.x; tz += s.z; });
  tx /= GUEST_SPOTS.length;
  tz /= GUEST_SPOTS.length;
  const target = new THREE.Vector3(tx, 16, tz);
  const az = Math.atan2(v.pos[0] - v.tgt[0], v.pos[2] - v.tgt[2]);
  const corners = [
    new THREE.Vector3(-HALF, 10, -HALF), new THREE.Vector3(HALF, 10, -HALF),
    new THREE.Vector3(HALF, 10, HALF), new THREE.Vector3(-HALF, 10, HALF),
  ];
  const venues = GUEST_SPOTS.map((s) => new THREE.Vector3(s.x, 14, s.z));
  const projectAt = (dist, elevDeg) => {
    const elev = THREE.MathUtils.degToRad(elevDeg);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev));
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const pts = [];
    for (const c of corners.concat(venues)) {
      const p = c.clone().project(camera);
      pts.push({ x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight, venue: pts.length >= 4 });
    }
    const farm = pts.slice(0, 4);
    const pins = pts.slice(4);
    const minY = Math.min(...farm.map((p) => p.y));
    const maxY = Math.max(...farm.map((p) => p.y));
    const pinsIn = pins.every((p) => p.x >= view.left && p.x <= view.right && p.y >= view.top && p.y <= view.bottom);
    return { minY, maxY, height: maxY - minY, pinsIn };
  };
  let best = null;
  for (const elevDeg of [58, 66, 74]) {
    let lo = 160;
    let hi = 2200;
    if (!projectAt(hi, elevDeg).pinsIn) continue;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (projectAt(mid, elevDeg).pinsIn) hi = mid;
      else lo = mid;
    }
    const box = projectAt(hi, elevDeg);
    const cover = box.height / Math.max(1, view.bottom - view.top);
    if (!best || cover > best.cover) best = { dist: hi, elevDeg, cover };
  }
  const elevDeg = best ? best.elevDeg : 66;
  const dist = best ? best.dist : 900;
  const elev = THREE.MathUtils.degToRad(elevDeg);
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev));
  camera.position.copy(target).addScaledVector(dir, dist);
  controls.target.copy(target);
  controls.maxDistance = dist * 1.05;
  controls.minDistance = Math.max(60, dist * 0.42);
  controls.minPolarAngle = MAP_MIN_POLAR;
  controls.maxPolarAngle = MAP_MAX_POLAR;
  controls.update();
}
function setView(k) {
  viewKey = k;
  const v = views[k];
  camera.position.set(...v.pos);
  controls.target.set(...v.tgt);
  controls.update();
  if (k === 'hero') frameHero();
}
setView(params.get('view') || 'hero');
// Orbit only when a test or the debug switch asks. A default spin keeps the lawn in frame.
controls.autoRotate = params.get('rotate') === '1';
const northOffset = camera.position.clone().sub(controls.target);
const northTheta = Math.atan2(northOffset.x, northOffset.z);
function headingOffNorth() {
  const offset = camera.position.clone().sub(controls.target);
  let delta = Math.atan2(offset.x, offset.z) - northTheta;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}
function pointNorth() {
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  const offset = camera.position.clone().sub(controls.target);
  const radius = Math.hypot(offset.x, offset.z);
  const y = offset.y;
  offset.set(Math.sin(northTheta) * radius, y, Math.cos(northTheta) * radius);
  camera.position.copy(controls.target).add(offset);
  camera.lookAt(controls.target);
  controls.update();
  controls.enableDamping = damping;
  poke();
}
renderer.domElement.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
renderer.domElement.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
renderer.domElement.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
document.getElementById('compass')?.addEventListener('click', pointNorth);

const guestDot = new THREE.Group();
const guestHalo = new THREE.Mesh(
  new THREE.CircleGeometry(1, 32),
  new THREE.MeshBasicMaterial({ color: '#1a73e8', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })
);
guestHalo.rotation.x = -Math.PI / 2;
const guestMark = new THREE.Mesh(
  new THREE.CircleGeometry(3.2, 20),
  new THREE.MeshBasicMaterial({ color: '#1a73e8', depthWrite: false, side: THREE.DoubleSide })
);
guestMark.rotation.x = -Math.PI / 2;
guestMark.position.y = 0.4;
const guestCone = new THREE.Mesh(
  new THREE.ConeGeometry(3.4, 12, 3),
  new THREE.MeshBasicMaterial({ color: '#1a73e8', transparent: true, opacity: 0.45, depthWrite: false })
);
guestCone.rotation.x = -Math.PI / 2;
guestCone.position.y = 0.6;
const guestAim = new THREE.Group();
guestAim.add(guestCone);
guestAim.visible = false;
guestDot.name = 'you-are-here';
guestDot.add(guestHalo, guestMark, guestAim);
guestDot.visible = false;
scene.add(guestDot);
let guestHere = null;
let guestHeading = null;
let locateStop = null;
let headingStop = null;
let locateFlown = false;
let locateRecenter = false;
let locateNoteTimer = 0;
let followMe = false;
let walkStart = false;
let acceptedFix = null;
let useWalkFix = null;
function locateText(key) {
  const value = window.OF_t ? window.OF_t(key) : key;
  return value === key ? {
    'locate.privacy': 'Your location stays on this phone. It is not sent anywhere.',
    'locate.away': "You're not at Oleander Farms yet",
    'locate.denied': 'Location is turned off for this page.',
    'locate.unavailable': 'This phone could not find your location.',
    'locate.timeout': 'Still looking for your location. Try again in a moment.',
  }[key] || key : value;
}
function showLocateNote(key) {
  const note = document.getElementById('locate-note');
  if (!note) return;
  note.textContent = locateText(key);
  note.hidden = false;
  clearTimeout(locateNoteTimer);
  locateNoteTimer = setTimeout(() => { note.hidden = true; }, 6000);
}
function placeGuestDot() {
  const mini = document.getElementById('locate-mini');
  const miniDot = document.getElementById('locate-mini-dot');
  if (!guestHere || !guestDot.visible) {
    if (mini) mini.hidden = true;
    return;
  }
  const y = groundH(guestHere.x, guestHere.z) + 0.8;
  guestDot.position.set(guestHere.x, y, guestHere.z);
  const reach = Math.max(8, Math.min(120, guestHere.accuracy || 8));
  const mark = walking ? 0.45 : 1;
  guestMark.scale.set(mark, mark, 1);
  guestHalo.scale.set(reach * (walking ? 0.35 : 1), reach * (walking ? 0.35 : 1), 1);
  guestAim.visible = !walking && guestHeading != null;
  if (guestHeading != null) guestAim.rotation.y = -guestHeading;
  if (mini && miniDot) {
    mini.hidden = !walking;
    miniDot.style.left = `${((guestHere.x + HALF) / SIZE) * 100}%`;
    miniDot.style.top = `${((guestHere.z + HALF) / SIZE) * 100}%`;
  }
}
function syncFollow() {
  const button = document.getElementById('walk-follow');
  if (!button) return;
  button.setAttribute('aria-pressed', followMe ? 'true' : 'false');
}
function stopFollow() {
  if (!followMe) return;
  followMe = false;
  syncFollow();
}
function flyToGuest(x, z) {
  if (walking) return;
  viewKey = 'focus';
  controls.autoRotate = false;
  controls.minDistance = 40;
  const prev = controls.target.clone();
  const offset = camera.position.clone().sub(prev);
  const y = groundH(x, z) + 6;
  controls.target.set(x, y, z);
  if (offset.lengthSq() < 1) offset.set(-70, 62, 100);
  offset.setLength(110);
  camera.position.copy(controls.target).add(offset);
  controls.update();
  poke();
}
function stopLocate() {
  if (locateStop) locateStop();
  if (headingStop) headingStop();
  locateStop = null;
  headingStop = null;
  locateRecenter = false;
  walkStart = false;
  const button = document.getElementById('locate-btn');
  if (button) button.setAttribute('aria-pressed', 'false');
}
function applyGuestFix(fix) {
  const point = scenePoint(fix.lat, fix.lon);
  const here = onFarm(point.x, point.z, HALF);
  if (!here) {
    guestDot.visible = false;
    guestHere = null;
    walkStart = false;
    showLocateNote('locate.away');
    const mini = document.getElementById('locate-mini');
    if (mini) mini.hidden = true;
    return;
  }
  const next = { x: point.x, z: point.z, accuracy: fix.accuracy };
  const moved = shouldMove(acceptedFix, next);
  if (moved) acceptedFix = next;
  guestHere = next;
  guestDot.visible = true;
  placeGuestDot();
  if (walking && walkStart) {
    walkStart = false;
    if (useWalkFix) useWalkFix(next, true);
    return;
  }
  if (walking && followMe && moved && useWalkFix) {
    useWalkFix(next, false);
    return;
  }
  if (!walking && (!locateFlown || locateRecenter)) {
    locateFlown = true;
    locateRecenter = false;
    flyToGuest(point.x, point.z);
  }
}
function ensureLocateWatch() {
  if (locateStop) return;
  showLocateNote('locate.privacy');
  const button = document.getElementById('locate-btn');
  if (button) button.setAttribute('aria-pressed', 'true');
  requestHeading((radians) => { guestHeading = radians; }).then((stop) => {
    if (!locateStop) { stop(); return; }
    headingStop = stop;
  }).catch(() => {});
  locateStop = startWatch(applyGuestFix, (err) => {
    const code = err && err.code;
    showLocateNote(code === 1 ? 'locate.denied' : code === 3 ? 'locate.timeout' : 'locate.unavailable');
    walkStart = false;
    if (code !== 3) queueMicrotask(() => stopLocate());
  });
}
function beginLocate() {
  if (walking) {
    walkStart = true;
    if (locateStop && guestHere && onFarm(guestHere.x, guestHere.z, HALF)) {
      if (useWalkFix) useWalkFix(guestHere, true);
      walkStart = false;
      return;
    }
    ensureLocateWatch();
    return;
  }
  if (locateStop) {
    locateRecenter = true;
    if (guestHere) flyToGuest(guestHere.x, guestHere.z);
    return;
  }
  ensureLocateWatch();
}
document.getElementById('locate-btn')?.addEventListener('click', beginLocate);
document.getElementById('walk-locate-btn')?.addEventListener('click', beginLocate);
document.getElementById('walk-follow')?.addEventListener('click', () => {
  followMe = !followMe;
  syncFollow();
  if (!followMe) return;
  if (!locateStop) ensureLocateWatch();
  if (guestHere && onFarm(guestHere.x, guestHere.z, HALF) && useWalkFix) useWalkFix(guestHere, false);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopLocate(); });
window.__stopLocate = stopLocate;

// ---------- guest navigation ----------
const ROOM_KEY = 'oleander-farms-room';
let pathGroup = null;
let roomRing = null;
function clearPath() {
  if (pathGroup) { scene.remove(pathGroup); pathGroup = null; }
}
function highlightRoom(area) {
  if (roomRing) scene.remove(roomRing);
  roomRing = null;
  if (!area) return;
  const ring = new THREE.Mesh(new THREE.RingGeometry(7, 10.5, 28), new THREE.MeshBasicMaterial({ color: '#c4a265', side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(area.x, groundH(area.x, area.z) + 1.6, area.z);
  scene.add(ring);
  roomRing = ring;
}
function zoomBy(dir) {
  const offset = camera.position.clone().sub(controls.target);
  const next = THREE.MathUtils.clamp(offset.length() * (dir < 0 ? 0.78 : 1.28), controls.minDistance, controls.maxDistance);
  offset.setLength(next);
  camera.position.copy(controls.target).add(offset);
  controls.update();
}
const zoomHit = new THREE.Vector3();
const zoomPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function zoomToward(clientX, clientY, scale) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouse.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  zoomPlane.constant = -controls.target.y;
  const dist = camera.position.distanceTo(controls.target);
  const next = THREE.MathUtils.clamp(dist * scale, controls.minDistance, controls.maxDistance);
  if (ray.ray.intersectPlane(zoomPlane, zoomHit) && scale < 1) {
    controls.target.lerp(zoomHit, Math.min(0.62, 1 - next / dist));
  }
  const offset = camera.position.clone().sub(controls.target);
  offset.setLength(next);
  camera.position.copy(controls.target).add(offset);
  controls.update();
  poke();
}
function softenMap() {
  // Keep the pivot on the ground under the screen center. Do not slide it back
  // toward the venue center; a pan has to stay where the finger left it.
  const gy = groundH(controls.target.x, controls.target.z) + 6;
  controls.target.y += (gy - controls.target.y) * 0.1;
}
function translatedName(full) {
  let name = shortLabel(full);
  if (window.OF_lang && window.OF_lang() !== 'en' && window.OF_t) {
    const eventKey = 'event.' + slugId(full) + '.name';
    const placeKey = 'place.' + slugId(full);
    const eventHit = window.OF_t(eventKey);
    const placeHit = window.OF_t(placeKey);
    if (eventHit !== eventKey) name = eventHit;
    else if (placeHit !== placeKey) name = placeHit;
  }
  return name;
}
function relabel() {
  labelObjs.forEach((o) => {
    const full = o.userData.full || o.element.dataset.full || '';
    const selected = o.element.classList.contains('on');
    o.element.replaceChildren(document.createTextNode(translatedName(full)));
    if (selected) o.element.classList.add('on');
    if (!o.userData.eventId) return;
    const line = document.createElement('span');
    line.className = 'lbl-event';
    line.hidden = !selected;
    const key = 'event.' + o.userData.eventId + '.name';
    const hit = window.OF_t ? window.OF_t(key) : key;
    line.textContent = hit === key ? (events.find((ev) => ev.id === o.userData.eventId) || {}).name || '' : hit;
    o.element.append(line);
  });
}
const guide = window.OF_GUIDE || { entrance: 'Karjat–Chowk Road', rooms: [] };
function savedRoom() {
  const id = localStorage.getItem(ROOM_KEY);
  return id ? areas.find((a) => a.id === id) : null;
}
if (window.OFGuest) {
  window.OFView = { relabel };
  window.OFGuest.init({
    areas,
    events,
    rooms: guide.rooms,
    slug: slugId,
    areaByName,
    getRoom: () => localStorage.getItem(ROOM_KEY) || '',
    setRoom(area) { localStorage.setItem(ROOM_KEY, area.id); highlightRoom(area); },
    highlight: highlightRoom,
    goTo(area) {
      clearPath();
      focusArea(area);
    },
    showEvent,
    openPassport,
    toast,
    zoom: zoomBy,
    reset() { clearPath(); if (window.__exitWalk) window.__exitWalk(); setView('hero'); },
    clearPath,
    setLight: applyPreset,
    getLight: () => mode,
    toggleSpin() { controls.autoRotate = !controls.autoRotate; },
    spinning: () => controls.autoRotate,
    toggleLabels() {
      const on = labelRenderer.domElement.style.display !== 'none';
      labelRenderer.domElement.style.display = on ? 'none' : '';
    },
    labelsOn: () => labelRenderer.domElement.style.display !== 'none',
    setAngle: setView,
  });
  const remembered = savedRoom();
  if (remembered) highlightRoom(remembered);
}
if (params.get('labels') === '0') labelRenderer.domElement.style.display = 'none';
if (params.get('ui') === '0') {
  const dock = document.getElementById('dock');
  const tools = document.getElementById('header-tools');
  const zoom = document.getElementById('zoom-tools');
  if (dock) dock.style.display = 'none';
  if (tools) tools.style.display = 'none';
  if (zoom) zoom.style.display = 'none';
  document.getElementById('title').style.display = 'none';
  document.getElementById('info').style.display = 'none';
}

// ---------- moving guests, surprises, TV tour ----------
const actors = new THREE.Group();
actors.name = 'actors';
scene.add(actors);
const eggMeshes = {};
function spot(name) { return areas.find((area) => area.name === name); }
function makeCart(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(7, 2.2, 3.4), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
  body.position.y = 1.8;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.35, 3.8), new THREE.MeshStandardMaterial({ color: '#f7f1e6', roughness: 0.6 }));
  roof.position.y = 3.4;
  g.add(body, roof);
  return g;
}
function closedPath(names) {
  const pts = names.map(spot).filter(Boolean);
  if (pts.length < 2) return [];
  return pts.concat(pts[0]);
}
const cartRoutes = [
  { mesh: makeCart('#d7efe6'), path: closedPath(['Central Lawn', 'The Business Centre', 'The Lake Side', 'Hill Top']), speed: 0.035 },
];
cartRoutes.forEach((route) => { if (route.path.length) actors.add(route.mesh); });
function placeOn(mesh, x, z, angle) {
  mesh.position.set(x, groundH(x, z), z);
  mesh.rotation.y = angle || 0;
}
function along(path, t) {
  if (!path.length) return null;
  const span = path.length - 1;
  const x = ((t % 1) + 1) % 1 * span;
  const i = Math.min(span - 1, Math.floor(x));
  const f = x - i;
  const a = path[i];
  const b = path[i + 1];
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, angle: Math.atan2(b.x - a.x, b.z - a.z) };
}
function motionOn() {
  return !liteOn() && (!window.OF_FLAGS || window.OF_FLAGS.get('motion'));
}
function updateActors(nowMs) {
  actors.visible = motionOn();
  if (!actors.visible) return;
  cartRoutes.forEach((route, index) => {
    const at = along(route.path, nowMs / 1000 * route.speed + index * 0.2);
    if (at) placeOn(route.mesh, at.x, at.z, at.angle);
  });
}
function addEgg(id, x, z, mesh) {
  const y = groundH(x, z);
  mesh.position.set(x, y, z);
  mesh.userData.egg = id;
  const hit = new THREE.Mesh(new THREE.BoxGeometry(14, 12, 14), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  hit.position.y = 6;
  hit.userData.egg = id;
  mesh.add(hit);
  scene.add(mesh);
  pickables.push(mesh);
  eggMeshes[id] = mesh;
}
{
  const lawn = spot('Wedding Lawn');
  if (lawn) {
    const mandap = new THREE.Group();
    const cloth = new THREE.MeshStandardMaterial({ color: '#f4e2b0', roughness: 0.55, side: THREE.DoubleSide });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8, 3.2, 4), cloth);
    roof.position.y = 8;
    roof.rotation.y = Math.PI / 4;
    const poleMat = new THREE.MeshStandardMaterial({ color: '#f7f3ea' });
    for (let i = 0; i < 4; i++) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 7, 5), poleMat);
      pole.position.set((i % 2 ? 4 : -4), 3.5, i < 2 ? 4 : -4);
      mandap.add(pole);
    }
    mandap.add(roof);
    addEgg('mandap', lawn.x, lawn.z + 8, mandap);
  }
  const lake = spot('Lake');
  if (lake) {
    const bird = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), new THREE.MeshStandardMaterial({ color: '#2f6ea5', roughness: 0.5 }));
    body.scale.set(1, 0.8, 1.4);
    body.position.y = 1.2;
    const fan = new THREE.Mesh(new THREE.CircleGeometry(3.2, 7), new THREE.MeshStandardMaterial({ color: '#1f8a4c', side: THREE.DoubleSide, roughness: 0.6 }));
    fan.position.set(0, 2.2, -0.4);
    fan.rotation.y = 0.4;
    bird.add(body, fan);
    bird.userData.fan = fan;
    addEgg('peacock', lake.x + 18, lake.z - 10, bird);
  }
  const club = spot('Salt Coffee House');
  if (club) {
    const stall = new THREE.Group();
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 2.4), new THREE.MeshStandardMaterial({ color: '#c4553a', roughness: 0.7 }));
    counter.position.y = 1.2;
    const urn = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 1.4, 8), new THREE.MeshStandardMaterial({ color: '#e7e2d6', roughness: 0.4, metalness: 0.2 }));
    urn.position.set(1.4, 2.6, 0);
    stall.add(counter, urn);
    addEgg('chai', club.x + 16, club.z + 12, stall);
  }
  const gazebo = spot('The Gazebo');
  if (gazebo) {
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2, 0.4), new THREE.MeshStandardMaterial({ color: '#e6c56a', roughness: 0.35, metalness: 0.4 }));
    plaque.position.y = 1.2;
    addEgg('couple', gazebo.x + 12, gazebo.z + 6, plaque);
  }
}
const EGG_KEY = 'oleander-farms-eggs-v1';
function readEggs() {
  try {
    const raw = JSON.parse(localStorage.getItem(EGG_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}
function revealEgg(id) {
  if (window.OF_FLAGS && !window.OF_FLAGS.get('eggs')) return;
  const found = readEggs();
  if (!found.includes(id)) {
    found.push(id);
    try { localStorage.setItem(EGG_KEY, JSON.stringify(found)); } catch { /* ignore */ }
  }
  const mesh = eggMeshes[id];
  if (mesh && mesh.userData.fan) mesh.userData.fan.scale.set(1.6, 1.6, 1.6);
  toast(window.OF_t ? window.OF_t('eggs.' + id + '.toast') : id);
  const near = { mandap: 'Wedding Lawn', peacock: 'Lake', chai: 'Salt Coffee House', couple: 'The Gazebo' }[id];
  const area = near && spot(near);
  if (area) collect(area.id);
  if (window.__renderCollection) window.__renderCollection();
}
let tvCursor = 0;
let tvNextAt = 0;
function tvOn() { return document.body.classList.contains('tv') && (!window.OF_FLAGS || window.OF_FLAGS.get('tv')); }
function updateTv(nowMs) {
  const bar = document.getElementById('tv-bar');
  const title = document.getElementById('tv-title');
  const kicker = document.getElementById('tv-kicker');
  const exit = document.getElementById('tv-exit');
  if (exit && window.OF_t) exit.textContent = window.OF_t('tv.exit');
  if (!tvOn()) {
    if (updateTv.wasOn) {
      updateTv.wasOn = false;
      if (!walking) controls.enabled = true;
    }
    if (bar) bar.hidden = true;
    return;
  }
  updateTv.wasOn = true;
  controls.enabled = false;
  controls.autoRotate = false;
  if (bar) bar.hidden = false;
  const show = window.OFClock ? window.OFClock.current(events, nowMs, params.get('at')) : null;
  function phrase(ev, field, fallback) {
    const key = 'event.' + ev.id + '.' + field;
    if (window.OF_t) {
      const hit = window.OF_t(key);
      if (hit !== key) return hit;
    }
    return fallback || '';
  }
  if (title) {
    title.textContent = show && show.event
      ? phrase(show.event, 'name', show.event.name)
      : (window.OF_t ? window.OF_t('site.names') : 'Anjani & Varun');
  }
  if (kicker) {
    if (show && show.event) {
      const mark = show.live ? (window.OF_t ? window.OF_t('schedule.now') : 'Now') : (window.OF_t ? window.OF_t('schedule.next') : 'Up next');
      kicker.textContent = mark + ' · ' + [phrase(show.event, 'day', show.event.day), phrase(show.event, 'time', show.event.time)].filter(Boolean).join(' ');
    } else if (window.OF_t) kicker.textContent = window.OF_t('site.when');
  }
  if (nowMs < tvNextAt) return;
  tvNextAt = nowMs + 7000;
  if (!areas.length) return;
  const preferred = show && show.event && spot(show.event.area);
  const area = preferred && tvCursor % 2 === 0 ? preferred : areas[tvCursor % areas.length];
  tvCursor += 1;
  focusArea(area);
}
function applyFeatureLook() {
  if (dioramaPlinth) dioramaPlinth.visible = !window.OF_FLAGS || window.OF_FLAGS.get('diorama');
  const vignette = document.getElementById('vignette');
  if (vignette) vignette.hidden = liteOn() || (window.OF_FLAGS && !window.OF_FLAGS.get('diorama'));
  controls.minPolarAngle = MAP_MIN_POLAR;
  controls.maxPolarAngle = MAP_MAX_POLAR;
  renderer.shadowMap.enabled = shadowsOn();
  sun.castShadow = shadowsOn();
  renderer.setPixelRatio(Math.min(devicePixelRatio, pixelCap()));
  document.documentElement.classList.toggle('lite', liteOn());
  actors.visible = motionOn();
}
applyFeatureLook();
window.addEventListener('of-flags', applyFeatureLook);
window.addEventListener('of-tv', () => { tvNextAt = 0; });

// pick buildings: hover on desktop, tap on touch
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
const info = document.getElementById('info');
const infoBody = document.getElementById('info-body') || info;
function hideInfo() {
  selectedKey = '';
  selectVenueLabel('');
  info.classList.remove('visible');
  info.classList.remove('can-scroll');
  info.style.opacity = '0';
  if (infoBody) infoBody.replaceChildren();
  document.body.classList.remove('detail-open');
}
window.__clearInfo = hideInfo;
window.__hideInfo = hideInfo;
function pickLabel(cx, cy) {
  mouse.set(cx / innerWidth * 2 - 1, -cy / innerHeight * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(pickables, true)[0];
  if (hit) {
    let o = hit.object;
    while (o && !o.userData.event && !o.userData.group && !o.userData.label && !o.userData.egg && o.parent) o = o.parent;
    if (o && o.userData.egg) {
      revealEgg(o.userData.egg);
      return true;
    }
    if (o && o.userData.event) { showEvent(o.userData.event); return true; }
    const g = o && o.userData.group;
    const lab = o && (o.userData.label || (pickables.find(p => p.userData.group === g && p.userData.label) || {}).userData?.label);
    if (lab && GUEST_VENUES.has(lab)) {
      const area = areaByName(lab);
      if (area) showPlace(area);
      return true;
    }
  }
  return false;
}
let pointerDown = null;
const mapPointers = new Map();
let mapTap = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  mapPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, t: performance.now(), peers: mapPointers.size + 1 });
  if (mapPointers.size === 2) {
    for (const p of mapPointers.values()) p.peers = 2;
  }
  if (mapPointers.size === 1) pointerDown = { x: e.clientX, y: e.clientY, id: e.pointerId };
}, { passive: true });
renderer.domElement.addEventListener('pointerup', (e) => {
  const start = mapPointers.get(e.pointerId);
  mapPointers.delete(e.pointerId);
  if (walking || !start) { pointerDown = null; return; }
  const moved = Math.hypot(e.clientX - start.ox, e.clientY - start.oy);
  const quick = performance.now() - start.t < 280;
  if (mapPointers.size === 0 && start.peers >= 2 && moved < 16 && quick) {
    zoomToward((e.clientX + start.ox) / 2, (e.clientY + start.oy) / 2, 1.35);
    pointerDown = null;
    mapTap = null;
    return;
  }
  if (!pointerDown || e.pointerId !== pointerDown.id) return;
  pointerDown = null;
  if (moved > 10) return;
  if (quick && mapTap && performance.now() - mapTap.t < 320 && Math.hypot(e.clientX - mapTap.x, e.clientY - mapTap.y) < 30) {
    zoomToward(e.clientX, e.clientY, 0.72);
    mapTap = null;
    return;
  }
  mapTap = { t: performance.now(), x: e.clientX, y: e.clientY };
  if (tvOn()) {
    document.body.classList.remove('tv');
    window.dispatchEvent(new Event('of-tv'));
    controls.enabled = true;
    return;
  }
  if (!pickLabel(e.clientX, e.clientY)) {
    if (window.OFGuest && window.OFGuest.dismiss) window.OFGuest.dismiss(false);
    else hideInfo();
  }
}, { passive: true });
renderer.domElement.addEventListener('pointercancel', (e) => {
  mapPointers.delete(e.pointerId);
  pointerDown = null;
}, { passive: true });

function onResize() {
  if (!walking) applyFov();
  const w = window.visualViewport ? visualViewport.width : innerWidth;
  const h = window.visualViewport ? visualViewport.height : innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, pixelCap()));
  renderer.setSize(w, h);
  labelRenderer.setSize(w, h);
}
addEventListener('resize', onResize);
addEventListener('orientationchange', () => setTimeout(onResize, 250));
if (window.visualViewport) visualViewport.addEventListener('resize', onResize);

// Keep the page from scrolling under the canvas. Sheets, the dock, and the
// other controls opt out so a finger can scroll a long list on iOS Safari.
const TOUCH_SCROLL_UI = '#dock, #panel, #passport, #complete, #info, #top, #lang-picker, #zoom-tools, #search-wrap, #search-results, #map-2d, #flat, #tv-bar, #walk-arrows, #walk-btn, #walk-hint, #walk-locate, #locate-btn, #locate-note, .sheet, .photo-lightbox';
document.addEventListener('touchmove', (e) => {
  if (e.target.closest(TOUCH_SCROLL_UI)) return;
  e.preventDefault();
}, { passive: false });
// OrbitControls listens on the canvas. A touch that starts on a sheet stays there.
const appEl = document.getElementById('app');
if (appEl) {
  appEl.addEventListener('touchstart', (e) => {
    if (e.target.closest(TOUCH_SCROLL_UI)) e.stopPropagation();
  }, { capture: true, passive: true });
  appEl.addEventListener('touchmove', (e) => {
    if (e.target.closest(TOUCH_SCROLL_UI)) e.stopPropagation();
  }, { capture: true, passive: true });
}
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
const clock = new THREE.Clock();
function labelBoxesOverlap(a, b, gap) {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}
function controlObstacles() {
  const obstacles = [];
  document.querySelectorAll('#zoom-tools, #top, #credit').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || getComputedStyle(el).display === 'none') return;
    obstacles.push({ x: r.left - 14, y: r.top - 14, w: r.width + 28, h: r.height + 28 });
  });
  return obstacles;
}
function layoutLabels() {
  const titleEl = document.getElementById('title');
  const passEl = document.getElementById('top') || document.getElementById('lang-picker');
  const uiEl = document.getElementById('dock');
  const top = Math.max(titleEl ? titleEl.getBoundingClientRect().bottom : 0, passEl ? passEl.getBoundingClientRect().bottom : 0) + 6;
  const bottom = (uiEl ? uiEl.getBoundingClientRect().top : innerHeight) - 6;
  const left = 8, right = innerWidth - 8;
  const obstacles = controlObstacles();
  for (const o of labelObjs) {
    o.element.style.marginLeft = '0px';
    o.element.style.marginTop = '0px';
    if (o.element.style.display !== 'none') o.element.style.visibility = 'hidden';
  }
  const boxes = [];
  for (const o of labelObjs) {
    const el = o.element;
    if (el.style.display === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const venueLabel = (o.userData.priority || 0) >= 10;
    if (!venueLabel && (cx < 0 || cx > innerWidth || cy < 0 || cy > innerHeight)) continue;
    let dx = 0, dy = 0;
    if (r.left < left) dx = left - r.left;
    if (r.right + dx > right) dx += right - (r.right + dx);
    if (r.top < top) dy = top - r.top;
    if (r.bottom + dy > bottom) dy += bottom - (r.bottom + dy);
    if (r.width > right - left || r.height > bottom - top) continue;
    boxes.push({ el, pri: o.userData.priority || 0, x: r.left + dx, y: r.top + dy, w: r.width, h: r.height, dx, dy });
  }
  boxes.sort((a, b) => b.pri - a.pri);
  const kept = [];
  function trySpot(b, x, y) {
    const trial = { x, y, w: b.w, h: b.h };
    if (trial.y < top || trial.y + trial.h > bottom) return null;
    if (trial.x < left || trial.x + trial.w > right) return null;
    if (kept.some((k) => labelBoxesOverlap(k, trial, 6))) return null;
    if (obstacles.some((k) => labelBoxesOverlap(k, trial, 2))) return null;
    return trial;
  }
  // Venue labels stay on their spot. Only a short vertical nudge is allowed,
  // so a neighbour can clear them without walking the name into the mountains.
  const venues = boxes.filter((b) => b.pri >= 10).map((b) => {
    const x = Math.min(Math.max(b.x, left), Math.max(left, right - b.w));
    const y = Math.min(Math.max(b.y, top), Math.max(top, bottom - b.h));
    return { b, x, y, ay: y };
  });
  const MAX_NUDGE = 22;
  for (let iter = 0; iter < 20; iter++) {
    let moved = false;
    for (let i = 0; i < venues.length; i++) {
      for (let j = i + 1; j < venues.length; j++) {
        const A = venues[i], B = venues[j];
        const ra = { x: A.x, y: A.y, w: A.b.w, h: A.b.h };
        const rb = { x: B.x, y: B.y, w: B.b.w, h: B.b.h };
        if (!labelBoxesOverlap(ra, rb, 6)) continue;
        const overlap = Math.min(ra.y + ra.h, rb.y + rb.h) - Math.max(ra.y, rb.y) + 8;
        const push = Math.ceil(overlap / 2);
        if (A.ay <= B.ay) { A.y -= push; B.y += push; }
        else { B.y -= push; A.y += push; }
        for (const P of [A, B]) {
          P.y = Math.min(Math.max(P.y, P.ay - MAX_NUDGE), P.ay + MAX_NUDGE);
          P.y = Math.min(Math.max(P.y, top), Math.max(top, bottom - P.b.h));
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  // The zoom stack sits on the lower right. Slide a label off it without
  // walking the name away from its venue.
  for (const P of venues) {
    for (const o of obstacles) {
      if (!labelBoxesOverlap({ x: P.x, y: P.y, w: P.b.w, h: P.b.h }, o, 4)) continue;
      P.x += (o.x - 6) - (P.x + P.b.w);
    }
    P.x = Math.min(Math.max(P.x, left), Math.max(left, right - P.b.w));
    P.y = Math.min(Math.max(P.y, top), Math.max(top, bottom - P.b.h));
  }
  for (const P of venues) {
    P.b.el.style.visibility = 'visible';
    P.b.el.style.marginLeft = (P.b.dx + P.x - P.b.x) + 'px';
    P.b.el.style.marginTop = (P.b.dy + P.y - P.b.y) + 'px';
    kept.push({ x: P.x, y: P.y, w: P.b.w, h: P.b.h });
  }
  for (const b of boxes) {
    if (b.pri >= 10) continue;
    const x = Math.min(Math.max(b.x, left), Math.max(left, right - b.w));
    let placed = trySpot(b, x, b.y);
    if (!placed) {
      const shifts = [];
      obstacles.forEach((obs) => {
        if (labelBoxesOverlap({ x: b.x, y: b.y, w: b.w, h: b.h }, obs, 2)) shifts.push([obs.x + obs.w + 4, b.y]);
      });
      const steps = b.pri >= 10 ? 6 : 3;
      for (let i = 1; i <= steps; i++) {
        shifts.push([x, b.y + i * (b.h + 6)], [x, b.y - i * (b.h + 6)]);
      }
      for (const [sx, sy] of shifts) {
        placed = trySpot(b, sx, sy);
        if (placed) break;
      }
    }
    if (!placed) continue;
    b.el.style.visibility = 'visible';
    b.el.style.marginLeft = (b.dx + placed.x - b.x) + 'px';
    b.el.style.marginTop = (b.dy + placed.y - b.y) + 'px';
    kept.push(placed);
  }
}
let rafId = 0;
let lastDraw = 0;
let idle = false;
let idleTimer = 0;
let fpsFrames = 0;
let fpsStamp = 0;
let fpsArmed = 0;
let labelAt = 0;
let walking = false;
let stepWalking = null;
function poke() {
  idle = false;
  clearTimeout(idleTimer);
  if (!document.body.classList.contains('tv')) idleTimer = setTimeout(() => { idle = true; }, 12000);
  if (!rafId && !document.hidden) rafId = requestAnimationFrame(loop);
}
['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((type) => window.addEventListener(type, poke, { passive: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden) poke(); });
function loop(now) {
  rafId = 0;
  const showing = walking || document.body.classList.contains('view-3d') || document.body.classList.contains('tv');
  if (document.hidden || !showing) return;
  if (idle && !walking && !document.body.classList.contains('tv')) return;
  const cap = liteOn() ? 24 : (fidelityProbe || fidelity === 'high' ? 60 : (MOBILE ? 30 : 40));
  if (now - lastDraw < 1000 / cap) {
    rafId = requestAnimationFrame(loop);
    return;
  }
  lastDraw = now;
  const t = clock.getElapsedTime();
  if (!liteOn() && !MOBILE) fountains.forEach((f, i) => { f.scale.y = 0.9 + Math.sin(t * 3 + i) * .15; });
  updateActors(Date.now());
  updateTv(Date.now());
  if (!walking) checkVisits(t);
  if (walking && stepWalking) stepWalking();
  else {
    if (controls.tickGesture) controls.tickGesture();
    controls.update();
    softenMap();
  }
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  const compass = document.getElementById('compass');
  if (compass) {
    const show = !walking && Math.abs(headingOffNorth()) > 0.18;
    compass.hidden = !show;
    if (show) compass.style.transform = `rotate(${-headingOffNorth()}rad)`;
  }
  placeGuestDot();
  const labelWait = liteOn() || MOBILE ? 500 : 250;
  if (now - labelAt > labelWait) { labelAt = now; layoutLabels(); }
  fpsFrames += 1;
  if (!fpsStamp) fpsStamp = now;
  if (!fpsArmed) fpsArmed = now + 1500;
  if (fidelityProbe) {
    fidelityProbe.samples.push(now - fidelityProbe.last);
    fidelityProbe.last = now;
    if (now - fidelityProbe.start >= 2000) finishFidelityProbe();
  }
  if (now - fpsStamp > 1500 && now > fpsArmed) {
    window.__fps = fpsFrames * 1000 / (now - fpsStamp);
    if (window.__fps < 20 && window.OF_FLAGS && window.OF_FLAGS.autoLite) {
      window.OF_FLAGS.autoLite(true);
      try { localStorage.removeItem(FID_KEY); } catch { /* private mode */ }
    }
    fpsFrames = 0;
    fpsStamp = now;
  }
  rafId = requestAnimationFrame(loop);
}
let walkApi = null;
function syncWalkButton() {
  const btn = document.getElementById('walk-btn');
  if (!btn) return;
  const key = walking ? 'walk.exit' : 'walk.enter';
  const fallback = walking ? 'Exit' : 'Walk';
  btn.textContent = window.OF_t ? window.OF_t(key) : fallback;
  if (btn.textContent === key) btn.textContent = fallback;
}
window.__syncWalkButton = syncWalkButton;
function showWalkHint() {
  const hint = document.getElementById('walk-hint');
  if (!hint) return;
  const text = window.OF_t ? window.OF_t('walk.hint') : 'Drag to look. Use the stick or the arrow keys to move.';
  hint.textContent = text === 'walk.hint' ? 'Drag to look. Use the stick or the arrow keys to move.' : text;
  hint.hidden = false;
  hint.classList.add('show');
  clearTimeout(showWalkHint.timer);
  showWalkHint.timer = setTimeout(() => { hint.classList.remove('show'); hint.hidden = true; }, 4200);
}
async function ensureWalk() {
  if (walkApi) return walkApi;
  if (ensureWalk.loading) return ensureWalk.loading;
  ensureWalk.loading = import('./walk.js').then((mod) => {
    walkApi = installWalk(mod);
    return walkApi;
  });
  try { return await ensureWalk.loading; }
  finally { ensureWalk.loading = null; }
}
function installWalk(mod) {
  const WALK_EYE = 1.6;
  const WALK_MARGIN = 0.8;
  const LOOK_SPEED = 0.0022;
  const waters = [D.lake, D.ponds[0], D.ponds[1]];
  const keys = new Set();
  const dir = new THREE.Vector3();
  let x = 0, z = 0, yaw = 0, pitch = 0, stamp = 0;
  let savedPose = null;
  let savedAuto = false;
  let savedZoom = '';
  let lookPointer = null;
  let lookLast = null;
  let hinted = false;
  function ancestorIds(node) {
    const ids = [];
    let el = node && node.nodeType === 1 ? node : node && node.parentElement;
    while (el) {
      if (el.id) ids.push(el.id);
      el = el.parentElement;
    }
    return ids;
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.85, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  ring.renderOrder = 3;
  scene.add(ring);
  let yawVel = 0;
  let pitchVel = 0;
  let glide = null;
  let stepRepeat = 0;
  let walkFov = 70;
  const fingers = new Map();
  let pinch = null;
  function showRing(pt) {
    if (!pt) { ring.visible = false; return; }
    ring.visible = true;
    ring.position.set(pt.x, pt.y + 0.4, pt.z);
  }
  function groundAt(cx, cy) {
    const w = window.visualViewport ? visualViewport.width : innerWidth;
    const h = window.visualViewport ? visualViewport.height : innerHeight;
    mouse.set((cx / w) * 2 - 1, -(cy / h) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObject(terrain, false)[0];
    return hit ? hit.point : null;
  }
  function setWalkFov(next) {
    walkFov = Math.max(34, Math.min(88, next));
    camera.fov = walkFov;
    camera.updateProjectionMatrix();
  }
  function faceStep(dir) {
    stopFollow();
    glide = { x: x + Math.sin(yaw) * 5 * dir, z: z - Math.cos(yaw) * 5 * dir };
  }
  useWalkFix = (here, asStart) => {
    const spot = mod.snapWalkable({
      x: here.x, z: here.z, buildings: D.buildings, waters, margin: WALK_MARGIN,
    });
    if (asStart) {
      x = spot.x;
      z = spot.z;
      if (guestHeading != null) yaw = guestHeading;
      pitch = -0.12;
      glide = null;
      aim();
      return;
    }
    const route = mod.planRoute({
      x, z, tx: spot.x, tz: spot.z,
      buildings: D.buildings, waters, margin: WALK_MARGIN, half: HALF,
    });
    const rest = route.slice(1);
    const first = rest.shift() || spot;
    glide = { x: first.x, z: first.z, rest };
  };
  function hideWalkChrome() {
    ring.visible = false;
    glide = null;
    yawVel = 0;
    pitchVel = 0;
    clearInterval(stepRepeat);
    const arrows = document.getElementById('walk-arrows');
    if (arrows) arrows.hidden = true;
  }
  function footH(px, pz) {
    let h = groundH(px, pz);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      h = Math.max(h, groundH(px + Math.cos(a) * 2.5, pz + Math.sin(a) * 2.5));
    }
    return h;
  }
  function aim() {
    const eye = footH(x, z) + WALK_EYE;
    camera.position.set(x, eye, z);
    const cp = Math.cos(pitch);
    dir.set(Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    camera.lookAt(x + dir.x, eye + dir.y, z + dir.z);
  }
  function enter() {
    if (walking) return;
    savedPose = { position: camera.position.clone(), target: controls.target.clone() };
    savedAuto = controls.autoRotate;
    const zoom = document.getElementById('zoom-tools');
    if (zoom) { savedZoom = zoom.style.display; zoom.style.display = 'none'; }
    controls.enabled = false;
    controls.autoRotate = false;
    yawVel = 0;
    pitchVel = 0;
    glide = null;
    buildEventSetups(mod);
    let cx = 0;
    let cz = 0;
    GUEST_SPOTS.forEach((s) => { cx += s.x; cz += s.z; });
    cx /= GUEST_SPOTS.length || 1;
    cz /= GUEST_SPOTS.length || 1;
    const spot = mod.openSpawn({
      x: cx,
      z: cz,
      trees: D.trees,
      buildings: D.buildings,
      waters,
      setups: eventSetups,
    });
    x = spot.x;
    z = spot.z;
    yaw = spot.yaw;
    pitch = spot.pitch;
    camera.near = 0.1;
    setWalkFov(70);
    aim();
    const arrows = document.getElementById('walk-arrows');
    if (arrows) arrows.hidden = false;
    const walkLocate = document.getElementById('walk-locate');
    if (walkLocate) walkLocate.hidden = false;
    walking = true;
    document.body.classList.add('walking');
    stamp = performance.now();
    syncWalkButton();
    poke();
    if (!hinted) { hinted = true; showWalkHint(); }
  }
  function exit() {
    if (!walking || !savedPose) return;
    walking = false;
    document.body.classList.remove('walking');
    if (document.pointerLockElement) document.exitPointerLock();
    lookPointer = null;
    lookLast = null;
    hideWalkChrome();
    const hint = document.getElementById('walk-hint');
    if (hint) { hint.classList.remove('show'); hint.hidden = true; }
    camera.near = 5;
    applyFov();
    controls.enabled = true;
    controls.enableDamping = false;
    camera.position.copy(savedPose.position);
    controls.target.copy(savedPose.target);
    controls.update();
    controls.enableDamping = true;
    controls.autoRotate = savedAuto;
    const zoom = document.getElementById('zoom-tools');
    if (zoom) zoom.style.display = savedZoom;
    const walkLocate = document.getElementById('walk-locate');
    if (walkLocate) walkLocate.hidden = true;
    followMe = false;
    walkStart = false;
    syncFollow();
    const mini = document.getElementById('locate-mini');
    if (mini) mini.hidden = true;
    syncWalkButton();
    poke();
  }
  window.__exitWalk = exit;
  stepWalking = () => {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - stamp) / 1000));
    stamp = now;
    if (lookPointer == null) {
      yaw += yawVel * dt;
      pitch = Math.max(-1.2, Math.min(1.05, pitch + pitchVel * dt));
      const coast = Math.exp(-2.4 * dt);
      yawVel *= coast;
      pitchVel *= coast;
      if (Math.abs(yawVel) < 0.01) yawVel = 0;
      if (Math.abs(pitchVel) < 0.01) pitchVel = 0;
    }
    let moveX = 0;
    let moveZ = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ -= 1;
    const keyed = moveX !== 0 || moveZ !== 0;
    if (keyed) glide = null;
    if (keyed) {
      const speed = mod.moveSpeed({
        throttle: 1,
        faster: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        edge: false,
      });
      const next = mod.stepWalk({
        x, z, yaw, moveX, moveZ, dt, speed,
        buildings: D.buildings,
        waters,
        margin: WALK_MARGIN,
      });
      x = next.x;
      z = next.z;
    } else if (glide) {
      const stepped = mod.glideStep({
        x, z, tx: glide.x, tz: glide.z, yaw, dt, speed: 12,
        buildings: D.buildings, waters, margin: WALK_MARGIN,
      });
      x = stepped.x;
      z = stepped.z;
      if (stepped.done) {
        if (glide.rest && glide.rest.length) {
          const next = glide.rest.shift();
          glide.x = next.x;
          glide.z = next.z;
        } else glide = null;
      }
    }
    aim();
    visitSetups(mod);
  };
  function bindStep(id, dir) {
    const btn = document.getElementById(id);
    if (!btn || btn.dataset.bound) return;
    btn.dataset.bound = '1';
    const start = (e) => {
      if (!walking) return;
      e.preventDefault();
      e.stopPropagation();
      faceStep(dir);
      clearInterval(stepRepeat);
      stepRepeat = setInterval(() => { if (walking) faceStep(dir); }, 420);
    };
    const stop = () => clearInterval(stepRepeat);
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
  }
  bindStep('walk-forward', 1);
  bindStep('walk-back', -1);
  if (!installWalk.bound) {
    installWalk.bound = true;
    const walkUi = '#top, #credit, #dock, #walk-btn, #walk-arrows, #walk-hint, #walk-locate, #zoom-tools, #locate-btn, #locate-note, #search-wrap, #panel, #info';
    addEventListener('keydown', (e) => {
      const field = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable);
      if (field || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(Shift(Left|Right)|Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code)) {
        keys.add(e.code);
        if (walking) e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => { keys.delete(e.code); });
    addEventListener('blur', () => { keys.clear(); });
    renderer.domElement.addEventListener('wheel', (e) => {
      if (!walking) return;
      e.preventDefault();
      setWalkFov(walkFov + Math.sign(e.deltaY) * 3);
    }, { passive: false });
    addEventListener('pointerdown', (e) => {
      if (!walking || !mod.allowsLook(ancestorIds(e.target))) return;
      if (e.target.closest(walkUi)) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size >= 2) {
        const pts = [...fingers.values()];
        pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, fov: walkFov };
        lookPointer = null;
        lookLast = null;
        ring.visible = false;
        return;
      }
      lookPointer = e.pointerId;
      lookLast = { x: e.clientX, y: e.clientY, moved: 0, t: performance.now() };
      yawVel = 0;
      pitchVel = 0;
      showRing(groundAt(e.clientX, e.clientY));
    });
    addEventListener('pointermove', (e) => {
      if (!walking) return;
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && fingers.size >= 2) {
        const pts = [...fingers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        setWalkFov(pinch.fov * (pinch.dist / dist));
        return;
      }
      if (e.pointerType === 'mouse' && e.buttons === 0 && !e.target.closest(walkUi)) {
        showRing(groundAt(e.clientX, e.clientY));
      }
      if (lookPointer !== e.pointerId || !lookLast) return;
      const dx = e.clientX - lookLast.x;
      const dy = e.clientY - lookLast.y;
      lookLast.moved += Math.hypot(dx, dy);
      const elapsed = Math.max(0.008, (performance.now() - lookLast.t) / 1000);
      lookLast.x = e.clientX;
      lookLast.y = e.clientY;
      lookLast.t = performance.now();
      if (lookLast.moved < 8) return;
      ring.visible = false;
      const turnYaw = -dx * LOOK_SPEED;
      const turnPitch = -dy * LOOK_SPEED;
      yaw += turnYaw;
      pitch = Math.max(-1.2, Math.min(1.05, pitch + turnPitch));
      yawVel = Math.max(-2.4, Math.min(2.4, turnYaw / elapsed));
      pitchVel = Math.max(-2.4, Math.min(2.4, turnPitch / elapsed));
    });
    const endLook = (e) => {
      const was = lookPointer === e.pointerId ? lookLast : null;
      fingers.delete(e.pointerId);
      if (fingers.size < 2) pinch = null;
      if (e.pointerId !== lookPointer) return;
      lookPointer = null;
      lookLast = null;
      if (!was || was.moved >= 10 || pinch) { ring.visible = false; return; }
      const spot = groundAt(e.clientX, e.clientY);
      if (!spot) { ring.visible = false; return; }
      showRing(spot);
      stopFollow();
      glide = { x: spot.x, z: spot.z };
    };
    addEventListener('pointerup', endLook);
    addEventListener('pointercancel', endLook);
  }
  return { enter, exit };
}
const walkBtn = document.getElementById('walk-btn');
if (walkBtn) walkBtn.addEventListener('click', () => {
  ensureWalk().then((api) => {
    if (!api) return;
    if (walking) api.exit();
    else api.enter();
  }).catch(() => {});
});
syncWalkButton();
window.__poke = poke;
window.__orbit = (deg, r = 1150, h = 640) => { const a = THREE.MathUtils.degToRad(deg); controls.autoRotate = false; controls.target.set(0, 0, 0); camera.position.set(Math.sin(a) * r, h, Math.cos(a) * r); camera.lookAt(0, 0, 0); controls.update(); renderer.render(scene, camera); labelRenderer.render(scene, camera); };
window.__ready = true;
function upgradeTerrain() {
  if (terrainSegs >= 144) return;
  const next = buildTerrainGeometry(144);
  const prev = terrain.geometry;
  terrain.geometry = next;
  prev.dispose();
  terrainSegs = 144;
}
function upgradePixels() {
  fidelity = 'detail';
  if (sharpGround && groundTex.image !== sharpGround) {
    groundTex.image = sharpGround;
    groundTex.anisotropy = 4;
    groundTex.needsUpdate = true;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const w = window.visualViewport ? visualViewport.width : innerWidth;
  const h = window.visualViewport ? visualViewport.height : innerHeight;
  renderer.setSize(w, h);
}
function enableRichLighting() {
  fidelity = 'high';
  if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
  updateEnv();
  sun.shadow.mapSize.set(1024, 1024);
  renderer.shadowMap.enabled = true;
  sun.castShadow = true;
  shadowCasters.forEach((mesh) => { mesh.castShadow = true; });
}
function finishFidelityProbe() {
  const probe = fidelityProbe;
  fidelityProbe = null;
  if (!probe) return;
  const samples = probe.samples.slice(1);
  if (samples.length < 8) return;
  const avg = samples.reduce((sum, n) => sum + n, 0) / samples.length;
  const fps = 1000 / avg;
  window.__probeFps = Math.round(fps);
  if (fps < 50) return;
  enableRichLighting();
  try { localStorage.setItem(FID_KEY, 'high'); } catch { /* private mode */ }
}
let fidelityProbe = null;
function scheduleFidelityUpgrade() {
  if (!MOBILE || liteOn() || connectionStaysLite() || fidelity === 'high') return;
  const run = () => {
    upgradeTerrain();
    upgradePixels();
    fidelityProbe = { start: performance.now(), last: performance.now(), samples: [] };
    poke();
  };
  const kick = () => {
    if (window.requestIdleCallback) requestIdleCallback(() => run(), { timeout: 1500 });
    else setTimeout(run, 220);
  };
  requestAnimationFrame(() => requestAnimationFrame(kick));
}
scheduleFidelityUpgrade();
window.__stats = () => ({
  dpr: renderer.getPixelRatio(),
  shadows: !!renderer.shadowMap.enabled,
  grid: terrainSegs,
  fidelity,
  pixels: renderer.domElement.width * renderer.domElement.height,
});
if (window.__mapReady) window.__mapReady();
else if (window.__hideFlat) window.__hideFlat();
poke();
applyFeatureLook();
const queued = window.__pendingGo && window.__pendingGo();
if (queued && queued.area) {
  focusArea(queued.area);
  if (window.__clearPending) window.__clearPending();
}
if (document.body.classList.contains('tv')) { tvNextAt = 0; updateTv(Date.now()); }
window.__setView = setView; window.__preset = applyPreset; window.__controls = controls; window.__camera = camera;
window.__areas = areas;
window.__passportState = () => ({ id: pass.id, name: pass.name, stamps: pass.stamps.slice(), total: areas.length, celebrated: pass.celebrated });
window.__collect = (id) => collect(id);
window.__refreshPassport = refreshPassportContent;
window.__openEvent = (id) => { const ev = events.find((e) => e.id === id); if (ev) showEvent(ev); };
window.__screen = (x, y, z) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind: v.z > 1 };
};
