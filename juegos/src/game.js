/* =====================================================================
   RUINAS SALVAJES 3D — supervivencia postapocalíptica en tercera persona
   ---------------------------------------------------------------------
   Three.js (incrustado) + texturas, sonido y geometría 100 % procedurales.
   Pensado para celular (joystick táctil + botones) y también PC.

   Índice:
     1. Configuración y utilidades       9. Jugador (modelo, movimiento, cámara)
     2. Renderizador, escena y luces     10. Combate (rifle, cuchillo, señuelo, ruido)
     3. Texturas procedurales            11. Enemigos: modelo e IA con campo de flujo
     4. Materiales                       12. Partículas, trazadoras y efectos
     5. Colisiones y rejilla de navegación 13. Ciclo día/noche y atmósfera
     6. Generación de la ciudad          14. Entrada: táctil, teclado y ratón
     7. Vegetación instanciada           15. HUD
     8. Botín y recursos                 16. Estados y bucle principal
   ===================================================================== */
(() => {
'use strict';

// =====================================================================
// 1. CONFIGURACIÓN Y UTILIDADES
// =====================================================================
const IS_TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
const Q = IS_TOUCH
  ? { shadow: 1024, dpr: 1.3, grass: 2600, leaves: 9, ferns: 520, enemyCap: 10, shadowLeaves: false }
  : { shadow: 2048, dpr: 1.75, grass: 5200, leaves: 16, ferns: 950, enemyCap: 13, shadowLeaves: true };

const CFG = {
  HALF: 130,                 // medio lado del mapa jugable (m)
  DAY_LENGTH: 300,           // segundos reales por día
  START_TIME: 0.16,          // 0 amanecer · 0.55 atardecer · 0.68 noche
  PLAYER: { r: 0.38, walk: 3.3, run: 6.2, crouch: 1.7, hp: 100, stamina: 100 },
  RIFLE: { mag: 10, delay: 0.22, reload: 1.3, dmg: 40, head: 2.6, range: 90, noise: 42 },
  MELEE: { range: 2.1, dmg: 60, cost: 14, delay: 0.45 },
  GRENADE: { fuse: 1.6, radius: 8, dmg: 230, speed: 15, noise: 40 },
};

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const d2 = (ax, az, bx, bz) => { const x = bx - ax, z = bz - az; return x * x + z * z; };
const dst = (ax, az, bx, bz) => Math.sqrt(d2(ax, az, bx, bz));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash2(x, y, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 982451653); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// Ruido de valor "tileable" (se repite cada p unidades) para texturas sin costuras
function tnoise(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y), u = smooth(x - xi), v = smooth(y - yi);
  const h = (a, b) => hash2(((a % p) + p) % p, ((b % p) + p) % p, s);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function tfbm(x, y, p, s, oct = 4) { let v = 0, amp = 0.5, f = 1, n = 0; for (let o = 0; o < oct; o++) { v += amp * tnoise(x * f, y * f, p * f, s + o * 31); n += amp; amp *= 0.5; f *= 2; } return v / n; }
let srng = Math.random;
const sr = (a = 1, b) => b === undefined ? srng() * a : a + srng() * (b - a);

// =====================================================================
// 2. RENDERIZADOR, ESCENA Y LUCES
// =====================================================================
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.dpr));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 700);
scene.fog = new THREE.FogExp2(0xcfcbbb, 0.0085);
const U = { time: { value: 0 } };   // uniformes compartidos (viento)

const sun = new THREE.DirectionalLight(0xfff1d6, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 260 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xcfd8e0, 0x4a5a32, 1.0);
scene.add(hemi);
const flash = new THREE.SpotLight(0xffe2b0, 0, 46, 0.42, 0.55, 1.2);   // linterna
scene.add(flash, flash.target);
const muzzleLight = new THREE.PointLight(0xffc070, 0, 18, 1.5);
scene.add(muzzleLight);

// Cielo con degradado y disco solar
const sky = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, sunVis: { value: 1 } },
  vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunVis; varying vec3 vDir;
    void main(){ vec3 d = normalize(vDir); float h = clamp(d.y, 0.0, 1.0);
      vec3 c = mix(horizon, top, pow(h, 0.55)); if (d.y < 0.0) c = horizon * 0.8;
      float s = max(dot(d, normalize(sunDir)), 0.0);
      c += sunCol * (pow(s, 900.0) * 6.0 + pow(s, 14.0) * 0.45 + pow(s, 3.0) * 0.12) * sunVis;
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
sky.renderOrder = -1;
scene.add(sky);

// =====================================================================
// 3. TEXTURAS PROCEDURALES (lienzos 2D → texturas)
// =====================================================================
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function toTex(c, repeat = true) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Rellena un lienzo con ruido fbm coloreado por fn(n, x, y) → [r,g,b]
function noiseCanvas(S, P, seed, fn, oct = 4) {
  const c = mkCanvas(S, S), g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = tfbm(x / S * P, y / S * P, P, seed, oct), col = fn(n, x, y), i = (y * S + x) * 4;
    d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return [c, g];
}
const grain = () => (Math.random() - 0.5) * 18;
const TEX = {};

function texFacade() {   // 4×4 vanos de ventana (16 m × 14 m)
  const S = 1024, bay = 256;
  const [c, g] = noiseCanvas(S, 8, 11, n => { const v = 150 + n * 70 + grain(); return [v, v * 0.97, v * 0.9]; }, 3);
  const R = mulberry32(77);
  for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) {
    const X = bx * bay, Y = by * bay;
    g.fillStyle = 'rgba(40,36,30,0.35)'; g.fillRect(X, Y + bay - 26, bay, 26);            // losa de forjado
    g.fillStyle = 'rgba(255,250,235,0.12)'; g.fillRect(X, Y + bay - 28, bay, 3);
    const wx = X + 34, wy = Y + 40, ww = bay - 68, wh = bay - 92, r = R();
    // marco
    g.fillStyle = '#5c5a54'; g.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
    if (r < 0.5) {            // vidrio sucio intacto con reflejo
      const gr = g.createLinearGradient(wx, wy, wx + ww, wy + wh); gr.addColorStop(0, '#3a4a52'); gr.addColorStop(0.45, '#1d272c'); gr.addColorStop(1, '#2a363b');
      g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(200,215,220,0.10)'; g.beginPath(); g.moveTo(wx, wy + wh * 0.6); g.lineTo(wx + ww * 0.6, wy); g.lineTo(wx + ww * 0.8, wy); g.lineTo(wx, wy + wh * 0.85); g.fill();
    } else if (r < 0.82) {   // ventana rota: agujero negro con astillas
      g.fillStyle = '#07090a'; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(70,90,95,0.8)';
      for (let k = 0; k < 4; k++) { const sx = wx + R() * ww, side = R() < 0.5 ? wy : wy + wh; g.beginPath(); g.moveTo(sx - 14, side); g.lineTo(sx + 14, side); g.lineTo(sx + R() * 10 - 5, side + (side === wy ? 1 : -1) * (20 + R() * 50)); g.fill(); }
    } else {                 // vegetación saliendo de la ventana
      g.fillStyle = '#0a0d0b'; g.fillRect(wx, wy, ww, wh);
      for (let k = 0; k < 70; k++) { g.fillStyle = `hsl(${85 + R() * 35},${40 + R() * 25}%,${16 + R() * 22}%)`; g.beginPath(); g.ellipse(wx + R() * ww, wy + wh * 0.4 + R() * wh * 0.9, 6 + R() * 12, 4 + R() * 7, R() * 3, 0, 7); g.fill(); }
    }
    // parteluces
    g.fillStyle = '#4c4a45'; g.fillRect(wx + ww / 2 - 3, wy, 6, wh); g.fillRect(wx, wy + wh * 0.38, ww, 5);
    // chorreones de suciedad bajo la ventana
    for (let k = 0; k < 5; k++) {
      const sx = wx + R() * ww, len = 40 + R() * 110, gr = g.createLinearGradient(0, wy + wh + 8, 0, wy + wh + 8 + len);
      gr.addColorStop(0, 'rgba(30,28,22,0.45)'); gr.addColorStop(1, 'rgba(30,28,22,0)');
      g.fillStyle = gr; g.fillRect(sx, wy + wh + 8, 3 + R() * 8, len);
    }
  }
  // grietas y musgo
  g.strokeStyle = 'rgba(25,22,18,0.6)'; g.lineWidth = 2;
  for (let k = 0; k < 14; k++) { let x = R() * S, y = R() * S; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 8; j++) { x += R() * 40 - 20; y += R() * 40 - 10; g.lineTo(x, y); } g.stroke(); }
  for (let k = 0; k < 220; k++) { g.fillStyle = `rgba(${50 + R() * 30},${80 + R() * 40},${30 + R() * 20},${0.15 + R() * 0.35})`; g.beginPath(); g.arc(R() * S, R() * S, 3 + R() * 14, 0, 7); g.fill(); }
  return toTex(c);
}
function texConcrete() {
  const [c, g] = noiseCanvas(512, 6, 21, n => { const v = 120 + n * 90 + grain(); return [v, v * 0.98, v * 0.93]; });
  const R = mulberry32(5);
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${40 + R() * 30},${60 + R() * 40},${25},${0.1 + R() * 0.25})`; g.beginPath(); g.ellipse(R() * 512, R() * 512, 10 + R() * 50, 6 + R() * 30, R() * 3, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(20,20,18,0.5)'; g.lineWidth = 1.5;
  for (let k = 0; k < 8; k++) { let x = R() * 512, y = R() * 512; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 7; j++) { x += R() * 50 - 25; y += R() * 50 - 25; g.lineTo(x, y); } g.stroke(); }
  return toTex(c);
}
function texAsphalt(lines) {   // 512 px = 14 m de ancho × 14 m de largo
  const S = 512;
  const [c, g] = noiseCanvas(S, 8, 31, n => { const v = 46 + n * 40 + grain() * 1.4; return [v, v * 1.02, v * 1.06]; });
  const R = mulberry32(lines ? 9 : 19);
  for (let k = 0; k < 20; k++) { g.fillStyle = `rgba(0,0,0,${0.08 + R() * 0.12})`; g.fillRect(R() * S, R() * S, 30 + R() * 90, 20 + R() * 60); }   // parches
  if (lines) {
    g.fillStyle = 'rgba(210,180,90,0.7)'; g.fillRect(S / 2 - 7, 30, 6, 200); g.fillRect(S / 2 + 3, 30, 6, 200);   // doble línea central
    g.fillStyle = 'rgba(225,222,210,0.55)';
    for (let y = 0; y < S; y += 64) { if (R() < 0.8) g.fillRect(S * 0.25 - 3, y + 6, 6, 36); if (R() < 0.8) g.fillRect(S * 0.75 - 3, y + 6, 6, 36); }
    g.fillRect(14, 0, 5, S); g.fillRect(S - 19, 0, 5, S);
    // desgaste de la pintura
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(50,52,55,${0.5 + R() * 0.5})`; g.fillRect(R() * S, R() * S, 2 + R() * 6, 2 + R() * 6); }
  }
  // grietas finas
  g.strokeStyle = 'rgba(10,10,8,0.7)'; g.lineWidth = 1.6;
  for (let k = 0; k < 10; k++) { let x = R() * S, y = R() * S; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 10; j++) { x += R() * 30 - 15; y += R() * 30 - 15; g.lineTo(x, y); } g.stroke(); }
  return toTex(c);
}
function texSidewalk() {   // 512 px = 4 m
  const S = 512, [c, g] = noiseCanvas(S, 4, 41, n => { const v = 128 + n * 60 + grain(); return [v, v * 0.97, v * 0.9]; });
  const R = mulberry32(3);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = `rgba(${R() < 0.5 ? 0 : 255},${R() < 0.5 ? 0 : 255},0,${R() * 0.06})`; g.fillRect(x * 128, y * 128, 128, 128); }
  g.strokeStyle = 'rgba(40,50,28,0.75)'; g.lineWidth = 4;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, S); g.moveTo(0, i * 128); g.lineTo(S, i * 128); g.stroke(); }
  g.strokeStyle = 'rgba(80,120,45,0.6)'; g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 128 + 2, 0); g.lineTo(i * 128 + 2, S); g.stroke(); }
  return toTex(c);
}
function texGround() {   // 512 px = 8 m: tierra, musgo y hojarasca
  const S = 512, [c, g] = noiseCanvas(S, 6, 51, n => { const m = smooth(clamp((n - 0.4) * 3, 0, 1)); return [lerp(78, 52, m) + grain(), lerp(66, 78, m) + grain(), lerp(44, 34, m) + grain()]; });
  const R = mulberry32(8);
  for (let k = 0; k < 1300; k++) { g.fillStyle = pick(['rgba(120,90,45,0.6)', 'rgba(150,115,55,0.55)', 'rgba(70,95,40,0.6)', 'rgba(95,70,40,0.6)', 'rgba(170,140,70,0.5)']); g.beginPath(); g.ellipse(R() * S, R() * S, 2 + R() * 5, 1 + R() * 2.5, R() * 3, 0, 7); g.fill(); }
  return toTex(c);
}
function texCrack() {   // calcomanía con transparencia: fisura con hierba
  const S = 512, c = mkCanvas(S, S), g = c.getContext('2d'), R = mulberry32(13);
  const branch = (x, y, a, len, w) => {
    const pts = [[x, y]];
    for (let i = 0; i < len; i++) { a += (R() - 0.5) * 0.7; x += Math.cos(a) * 16; y += Math.sin(a) * 16; pts.push([x, y]); if (R() < 0.12 && w > 2) branch(x, y, a + (R() < 0.5 ? 1 : -1) * 0.9, len * 0.4 | 0, w * 0.6); }
    g.strokeStyle = 'rgba(16,14,10,0.95)'; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
    g.strokeStyle = 'rgba(105,102,92,0.5)'; g.lineWidth = w + 6; g.globalCompositeOperation = 'destination-over'; g.stroke(); g.globalCompositeOperation = 'source-over';
    for (const p of pts) for (let k = 0; k < 5; k++) { g.strokeStyle = `hsl(${80 + R() * 40},${45 + R() * 20}%,${22 + R() * 20}%)`; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + R() * 16 - 8, p[1] + R() * 16 - 8); g.stroke(); }
  };
  branch(20, S / 2, 0, 30, 9);
  return toTex(c, false);
}
function texVine() {
  const W = 256, H = 512, c = mkCanvas(W, H), g = c.getContext('2d'), R = mulberry32(23);
  for (let s = 0; s < 6; s++) {
    let x = 20 + R() * (W - 40), y = 0; const len = H * (0.5 + R() * 0.5);
    g.strokeStyle = '#2e3a1c'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y);
    const pts = [];
    while (y < len) { y += 10; x += Math.sin(y * 0.05 + s) * 3; g.lineTo(x, y); pts.push([x, y]); }
    g.stroke();
    for (const [px, py] of pts) {
      const n = py < len * 0.7 ? 3 : 1;
      for (let k = 0; k < n; k++) { g.fillStyle = `hsl(${88 + R() * 30},${40 + R() * 25}%,${16 + R() * 22}%)`; g.beginPath(); g.ellipse(px + R() * 26 - 13, py + R() * 10, 5 + R() * 6, 3 + R() * 3, R() * 3, 0, 7); g.fill(); }
    }
  }
  return toTex(c, false);
}
function texLeaves() {
  const S = 256, c = mkCanvas(S, S), g = c.getContext('2d'), R = mulberry32(29);
  for (let k = 0; k < 340; k++) {
    const a = R() * 6.28, r = Math.sqrt(R()) * S * 0.46, x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    const l = 24 + R() * 26 - r / S * 14;
    g.fillStyle = `hsl(${88 + R() * 30},${38 + R() * 25}%,${l}%)`;
    g.save(); g.translate(x, y); g.rotate(R() * 6.28); g.beginPath(); g.ellipse(0, 0, 6 + R() * 7, 2.5 + R() * 3, 0, 0, 7); g.fill(); g.restore();
  }
  return toTex(c, false);
}
function texFern() {   // una fronda vertical (base abajo)
  const W = 128, H = 256, c = mkCanvas(W, H), g = c.getContext('2d'), R = mulberry32(37);
  g.strokeStyle = '#3d5a22'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, H); g.quadraticCurveTo(W / 2 + 6, H / 2, W / 2, 6); g.stroke();
  for (let y = H - 14; y > 10; y -= 9) {
    const t = 1 - y / H, l = (1 - Math.abs(t - 0.45) * 1.6) * 52 + 8;
    for (const s of [-1, 1]) { g.fillStyle = `hsl(${92 + R() * 22},${42 + R() * 18}%,${20 + R() * 16}%)`; g.beginPath(); g.ellipse(W / 2 + s * l / 2, y - 3, l / 2, 4.5, s * -0.35, 0, 7); g.fill(); }
  }
  return toTex(c, false);
}
function texGrass() {
  const S = 256, c = mkCanvas(S, S), g = c.getContext('2d'), R = mulberry32(41);
  for (let k = 0; k < 70; k++) {
    const x = 10 + R() * (S - 20), h = S * (0.45 + R() * 0.55), bend = (R() - 0.5) * 50, w = 3 + R() * 4;
    g.fillStyle = `hsl(${70 + R() * 40},${35 + R() * 30}%,${18 + R() * 24}%)`;
    g.beginPath(); g.moveTo(x - w, S); g.quadraticCurveTo(x + bend * 0.3, S - h * 0.5, x + bend, S - h); g.quadraticCurveTo(x + bend * 0.3 + 1, S - h * 0.5, x + w, S); g.fill();
  }
  return toTex(c, false);
}
function texRust() {
  const [c, g] = noiseCanvas(256, 4, 61, n => { const r = smooth(clamp((n - 0.5) * 3.5, 0, 1)); return [lerp(205, 150, r) + grain(), lerp(205, 82, r) + grain(), lerp(200, 40, r) + grain()]; });
  const R = mulberry32(2);
  for (let k = 0; k < 30; k++) { g.fillStyle = `rgba(60,90,35,${0.2 + R() * 0.3})`; g.beginPath(); g.arc(R() * 256, R() * 50, 4 + R() * 10, 0, 7); g.fill(); }
  return toTex(c);
}
function texPlaster() {   // 512 px = 4 m: yeso viejo con manchas de humedad, zócalo y descascarado
  const S = 512, [c, g] = noiseCanvas(S, 6, 71, n => { const v = 175 + n * 45 + grain() * 0.6; return [v, v * 0.97, v * 0.9]; }, 3);
  const R = mulberry32(17);
  for (let k = 0; k < 14; k++) { const x = R() * S, gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, 'rgba(90,80,60,0.35)'); gr.addColorStop(1, 'rgba(90,80,60,0)'); g.fillStyle = gr; g.fillRect(x, 0, 6 + R() * 30, S * (0.3 + R() * 0.7)); }
  for (let k = 0; k < 10; k++) { g.fillStyle = `rgba(${120 + R() * 30},${115 + R() * 20},${100},0.9)`; g.beginPath(); g.ellipse(R() * S, R() * S, 10 + R() * 30, 6 + R() * 18, R() * 3, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(40,38,34,0.85)'; g.fillRect(0, S - 22, S, 22);
  g.strokeStyle = 'rgba(30,28,24,0.6)'; g.lineWidth = 1.5;
  for (let k = 0; k < 6; k++) { let x = R() * S, y = R() * S; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 8; j++) { x += R() * 30 - 15; y += R() * 30 - 8; g.lineTo(x, y); } g.stroke(); }
  return toTex(c);
}
function texTile() {   // 512 px = 4 m: baldosas sucias, algunas rotas
  const S = 512, [c, g] = noiseCanvas(S, 4, 81, n => { const v = 120 + n * 50 + grain(); return [v * 0.95, v * 0.92, v * 0.85]; }, 3);
  const R = mulberry32(27), T = 64;
  for (let y = 0; y < S; y += T) for (let x = 0; x < S; x += T) {
    const r = R(); g.fillStyle = r < 0.08 ? 'rgba(30,28,24,0.75)' : `rgba(${R() < 0.5 ? 0 : 255},${R() < 0.5 ? 0 : 240},${200},${R() * 0.06})`; g.fillRect(x + 2, y + 2, T - 4, T - 4);
  }
  g.strokeStyle = 'rgba(35,33,28,0.8)'; g.lineWidth = 3;
  for (let i = 0; i <= S; i += T) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.moveTo(0, i); g.lineTo(S, i); g.stroke(); }
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${70 + R() * 30},${60 + R() * 20},${40},${0.2 + R() * 0.3})`; g.beginPath(); g.ellipse(R() * S, R() * S, 4 + R() * 26, 3 + R() * 14, R() * 3, 0, 7); g.fill(); }
  return toTex(c);
}
function texGlow() {
  const c = mkCanvas(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = toTex(c, false); return t;
}
function texBeam() {
  const c = mkCanvas(64, 256), g = c.getContext('2d');
  const gx = g.createLinearGradient(0, 0, 64, 0); gx.addColorStop(0, 'rgba(255,255,255,0)'); gx.addColorStop(0.5, 'rgba(255,255,255,1)'); gx.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gx; g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in';
  const gy = g.createLinearGradient(0, 0, 0, 256); gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.3, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0.2)');
  g.fillStyle = gy; g.fillRect(0, 0, 64, 256);
  return toTex(c, false);
}
function buildTextures() {
  TEX.facade = texFacade(); TEX.concrete = texConcrete(); TEX.road = texAsphalt(true); TEX.roadPlain = texAsphalt(false);
  TEX.sidewalk = texSidewalk(); TEX.ground = texGround(); TEX.crack = texCrack(); TEX.vine = texVine();
  TEX.plaster = texPlaster(); TEX.tile = texTile(); TEX.leaves = texLeaves(); TEX.fern = texFern(); TEX.grass = texGrass(); TEX.rust = texRust(); TEX.glow = texGlow(); TEX.beam = texBeam();
}

// =====================================================================
// 4. MATERIALES
// =====================================================================
const MAT = {};
// Viento: desplaza los vértices según la altura (hierba, helechos, hojas)
function addWind(mat, k, base = 0) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = U.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hh = max(position.y + ${base.toFixed(2)}, 0.0);
      vec2 ip = vec2(0.0);
      #ifdef USE_INSTANCING
        ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      #endif
      float w = sin(uTime * 1.6 + ip.x * 0.31 + ip.y * 0.23) + 0.45 * sin(uTime * 2.7 + ip.x * 0.9);
      transformed.x += w * hh * ${k.toFixed(3)};
      transformed.z += cos(uTime * 1.2 + ip.y * 0.37) * hh * ${(k * 0.6).toFixed(3)};`);
  };
  mat.customProgramCacheKey = () => 'wind' + k + '_' + base;
  return mat;
}
function buildMaterials() {
  const S = THREE.MeshStandardMaterial;
  MAT.facade = new S({ map: TEX.facade, vertexColors: true, roughness: 0.93 });
  MAT.concrete = new S({ map: TEX.concrete, vertexColors: true, roughness: 0.95 });
  MAT.road = new S({ map: TEX.road, roughness: 0.92 });
  MAT.roadPlain = new S({ map: TEX.roadPlain, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  MAT.interior = new S({ map: TEX.plaster, vertexColors: true, roughness: 0.97 });
  MAT.floor = new S({ map: TEX.tile, vertexColors: true, roughness: 0.8 });
  MAT.prop = new S({ map: TEX.concrete, vertexColors: true, roughness: 0.85 });
  MAT.sidewalk = new S({ map: TEX.sidewalk, vertexColors: true, roughness: 0.95 });
  MAT.ground = new S({ map: TEX.ground, vertexColors: true, roughness: 1 });
  MAT.crack = new S({ map: TEX.crack, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  MAT.vine = addWind(new S({ map: TEX.vine, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 }), 0.0, 0);
  MAT.leaves = addWind(new S({ map: TEX.leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }), 0.05, 0.5);
  MAT.blob = new S({ color: 0x2c4a1e, roughness: 0.9, flatShading: false });
  MAT.fern = addWind(new S({ map: TEX.fern, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 }), 0.07, 0);
  MAT.grass = addWind(new S({ map: TEX.grass, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9 }), 0.09, 0);
  MAT.bark = new S({ color: 0x4a3a2a, roughness: 1 });
  MAT.metal = new S({ color: 0x3c3f3e, roughness: 0.6, metalness: 0.6 });
  MAT.cable = new S({ color: 0x121212, roughness: 0.8 });
  MAT.car = new S({ map: TEX.rust, vertexColors: true, roughness: 0.7, metalness: 0.12 });
  MAT.rubble = new S({ map: TEX.concrete, roughness: 1, color: 0xb8b2a6 });
  MAT.beam = new THREE.MeshBasicMaterial({ map: TEX.beam, color: 0xffe2b0, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  MAT.eye = new THREE.MeshBasicMaterial({ color: 0xff3a22, toneMapped: false });
  MAT.glow = new THREE.SpriteMaterial({ map: TEX.glow, color: 0xff3322, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
}

// =====================================================================
// 5. COLISIONES Y REJILLA DE NAVEGACIÓN
// =====================================================================
const COL_CELL = 8, colGrid = new Map();
const colKey = (cx, cz) => (cx + 200) * 1000 + (cz + 200);
// tipos: r = rectángulo (x0,z0,x1,z1,y0,y1) · c = círculo (x,z,r,y0,y1) · o = caja orientada (x,z,ang,hl,hw,y0,y1)
function colAdd(o) {
  let x0, z0, x1, z1;
  if (o.k === 'r') { x0 = o.x0; z0 = o.z0; x1 = o.x1; z1 = o.z1; }
  else { const r = o.k === 'c' ? o.r : Math.hypot(o.hl, o.hw); x0 = o.x - r; z0 = o.z - r; x1 = o.x + r; z1 = o.z + r; }
  for (let cx = Math.floor(x0 / COL_CELL); cx <= Math.floor(x1 / COL_CELL); cx++)
    for (let cz = Math.floor(z0 / COL_CELL); cz <= Math.floor(z1 / COL_CELL); cz++) {
      const k = colKey(cx, cz); let a = colGrid.get(k); if (!a) colGrid.set(k, a = []); a.push(o);
    }
  return o;
}
function colEach(x0, z0, x1, z1, fn) {
  for (let cx = Math.floor(x0 / COL_CELL); cx <= Math.floor(x1 / COL_CELL); cx++)
    for (let cz = Math.floor(z0 / COL_CELL); cz <= Math.floor(z1 / COL_CELL); cz++) {
      const a = colGrid.get(colKey(cx, cz)); if (a) for (const o of a) if (fn(o)) return true;
    }
  return false;
}
function circleHits(o, x, z, r) {
  if (o.k === 'r') { const cx = clamp(x, o.x0, o.x1), cz = clamp(z, o.z0, o.z1); return d2(x, z, cx, cz) < r * r; }
  if (o.k === 'c') return d2(x, z, o.x, o.z) < (r + o.r) * (r + o.r);
  const dx = x - o.x, dz = z - o.z, c = Math.cos(o.ang), s = Math.sin(o.ang);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const qx = clamp(lx, -o.hl, o.hl), qz = clamp(lz, -o.hw, o.hw);
  return d2(lx, lz, qx, qz) < r * r;
}
// --- Superficies caminables elevadas (losas de autopista y rampas) ---
// Cada superficie: heightAt(x, z) → altura del piso en ese punto, o null si está fuera.
const SURF = [];
const STEP = 0.6;             // escalón máximo que se sube caminando
function surfaceAt(x, z, y) {  // piso más alto bajo los pies (que no esté por encima de la cabeza)
  let best = 0;
  for (const s of SURF) { const h = s.heightAt(x, z); if (h !== null && h <= y + STEP && h > best) best = h; }
  return best;
}
function blocked(x, z, r, y = 0) {   // ¿un cuerpo de radio r con los pies a altura y choca aquí?
  if (Math.abs(x) > CFG.HALF - 2 || Math.abs(z) > CFG.HALF - 2) return true;
  const feet = y + 0.45, head = y + 1.7;
  if (colEach(x - r, z - r, x + r, z + r, o => o.y1 > feet && o.y0 < head && circleHits(o, x, z, r))) return true;
  for (const s of SURF) { const h = s.heightAt(x, z); if (h !== null && h > y + STEP && h - s.thick < head) return true; }
  return VEH.length ? vehBlocks(x, z, r, y) : false;
}
function moveBody(b, dx, dz) {
  const y = b.y || 0;
  if (dx && !blocked(b.x + dx, b.z, b.r, y)) b.x += dx; else if (dx && !blocked(b.x + dx * 0.35, b.z, b.r, y)) b.x += dx * 0.35;
  if (dz && !blocked(b.x, b.z + dz, b.r, y)) b.z += dz; else if (dz && !blocked(b.x, b.z + dz * 0.35, b.r, y)) b.z += dz * 0.35;
}
// Gravedad: sube escalones/rampas, baja pegado a la rampa y cae desde los bordes.
// Devuelve la velocidad de impacto al aterrizar (para el daño por caída), o 0.
function applyGravity(b, dt) {
  const g = surfaceAt(b.x, b.z, b.y);
  if (b.y - g < 0.35 && b.vy <= 0) { b.y = g; b.vy = 0; return 0; }
  b.vy -= 22 * dt; b.y += b.vy * dt;
  if (b.y <= g) { const v = -b.vy; b.y = g; b.vy = 0; return v; }
  return 0;
}
function solidAt(x, y, z) {   // punto sólido en 3D (balas, cámara)
  if (y < 0) return true;
  if (colEach(x, z, x, z, o => y >= o.y0 && y <= o.y1 && circleHits(o, x, z, 0.001))) return true;
  for (const s of SURF) { const h = s.heightAt(x, z); if (h !== null && y <= h && y >= h - s.thick) return true; }
  return false;
}
// Rampas (los tramos derrumbados de las autopistas): de (bx,bz) a nivel del suelo hasta (tx,tz) a altura h
const RAMPS = [];
function rampAt(x, z, pad = 0) {
  for (const r of RAMPS) { const dx = x - r.bx, dz = z - r.bz, s = dx * r.ux + dz * r.uz, t = -dx * r.uz + dz * r.ux; if (s >= -pad && s <= r.len + pad && Math.abs(t) <= r.w + pad) return r; }
  return null;
}
// Rejilla de navegación de 2 m: celdas sólidas = edificios y muros
const NAV = { cell: 2, n: 130, solid: null, flow: null, q: null };
const navIdx = (x, z) => { const cx = Math.floor((x + CFG.HALF) / NAV.cell), cz = Math.floor((z + CFG.HALF) / NAV.cell); return (cx < 0 || cz < 0 || cx >= NAV.n || cz >= NAV.n) ? -1 : cz * NAV.n + cx; };
function navSolidAt(x, z) { const i = navIdx(x, z); return i < 0 || NAV.solid[i] === 1; }
function navMarkRect(x0, z0, x1, z1) {
  const c = NAV.cell, H = CFG.HALF;
  for (let cz = Math.floor((z0 + H) / c); cz <= Math.floor((z1 + H) / c); cz++)
    for (let cx = Math.floor((x0 + H) / c); cx <= Math.floor((x1 + H) / c); cx++)
      if (cx >= 0 && cz >= 0 && cx < NAV.n && cz < NAV.n) NAV.solid[cz * NAV.n + cx] = 1;
}
function losClear(x0, z0, x1, z1, elevated = false) {
  if (elevated) return true;   // arriba de la autopista no hay muros de por medio
  const n = Math.ceil(dst(x0, z0, x1, z1) / 1.2);
  for (let i = 1; i < n; i++) { const t = i / n; if (navSolidAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false; }
  return true;
}
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
// Campo de flujo (BFS) hacia un objetivo: cada celda guarda su distancia en pasos
function computeFlow(px, pz, F = NAV.flow, maxD = 60) {
  const N = NAV.n, S = NAV.solid, Qe = NAV.q;
  F.fill(-1);
  const s = navIdx(px, pz); if (s < 0) return;
  let h = 0, t = 0; F[s] = 0; Qe[t++] = s;
  while (h < t) {
    const i = Qe[h++], x = i % N, z = (i / N) | 0, dd = F[i];
    if (dd > maxD) continue;
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const ni = nz * N + nx; if (F[ni] !== -1 || S[ni]) continue;
      if (dx && dz && (S[z * N + nx] || S[nz * N + x])) continue;
      F[ni] = dd + 1; Qe[t++] = ni;
    }
  }
}
function flowNext(x, z, F = NAV.flow) {
  const N = NAV.n, i = navIdx(x, z); if (i < 0) return null;
  const cur = F[i]; if (cur <= 0) return null;
  const cx = i % N, cz = (i / N) | 0; let best = cur, bi = -1;
  for (const [dx, dz] of DIRS) {
    const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
    const v = F[nz * N + nx];
    if (v >= 0 && v < best) { if (dx && dz && (NAV.solid[cz * N + nx] || NAV.solid[nz * N + cx])) continue; best = v; bi = nz * N + nx; }
  }
  if (bi < 0) return null;
  return [(bi % N + 0.5) * NAV.cell - CFG.HALF, (((bi / N) | 0) + 0.5) * NAV.cell - CFG.HALF];
}

// =====================================================================
// 6. GENERACIÓN DE LA CIUDAD
// =====================================================================
const WORLD = { buildings: [], trees: [], cars: [], patches: [], plants: [], pickups: [], beams: [], lots: [], deckRects: [], deckCarSpots: [], deckLoot: [], interiors: [] };
const AVE_X = [-92, 0, 92], STR_Z = [-95, -35, 30, 95], RH = 7, SW = 3, CORR = RH + SW;
const START = { x: 3.2, z: 64 };
const dummy = new THREE.Object3D();
function mtx(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz, 'YXZ'); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); return dummy.matrix.clone();
}
const WHITE = new THREE.Color(1, 1, 1);
// Fusiona muchas geometrías en una sola (una llamada de dibujo)
function mergeParts(parts) {
  let n = 0; const gs = [];
  for (const p of parts) { const g = p.g.index ? p.g.toNonIndexed() : p.g.clone(); g.applyMatrix4(p.m); gs.push([g, p.c || WHITE]); n += g.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of gs) {
    const k = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    for (let i = 0; i < k; i++) { const j = (o + i) * 3; col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b; }
    o += k; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
// Coordenadas de textura en espacio mundial (el concreto encaja entre piezas)
function worldUV(geo, s) {
  const p = geo.attributes.position, nn = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(nn.getX(i)), ay = Math.abs(nn.getY(i)), az = Math.abs(nn.getZ(i));
    if (ay > ax && ay > az) uv.setXY(i, x / s, z / s); else if (ax > az) uv.setXY(i, z / s, y / s); else uv.setXY(i, x / s, y / s);
  }
  uv.needsUpdate = true; return geo;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);

// Muros de edificio con UV por vano de ventana y degradado de suciedad/musgo
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const DOOR_W = 4.8, DOOR_H = 3.3, WALL_T = 0.45, ROOM_H = 4.2;
function buildingGeometry(list) {
  const P = [], N = [], UV = [], C = [];
  const quad = (a, b, c, d, n, ua, ub, uc, ud, ca, cb, cc, cd) => {
    for (const [v, u, col] of [[a, ua, ca], [b, ub, cb], [c, uc, cc], [a, ua, ca], [c, uc, cc], [d, ud, cd]]) { P.push(v[0], v[1], v[2]); N.push(n[0], n[1], n[2]); UV.push(u[0], u[1]); C.push(col[0], col[1], col[2]); }
  };
  for (const b of list) {
    const corners = [[b.x0, b.z1, b.x1, b.z1], [b.x1, b.z1, b.x1, b.z0], [b.x1, b.z0, b.x0, b.z0], [b.x0, b.z0, b.x0, b.z1]];
    const t = b.tint, low = [t[0] * 0.42, t[1] * 0.5, t[2] * 0.36], mid = [t[0] * 0.9, t[1] * 0.9, t[2] * 0.88];
    let along = 0;
    for (const [ax, az, bx, bz] of corners) {
      const len = Math.hypot(bx - ax, bz - az), n = [-(bz - az) / len, 0, (bx - ax) / len];
      const u0 = along / 16 + b.uo, u1 = (along + len) / 16 + b.uo; along += len;
      const ys = [0, Math.min(5, b.h), b.h], side = corners.findIndex(cc => cc[0] === ax && cc[1] === az && cc[2] === bx && cc[3] === bz);
      for (let s = 0; s < 2; s++) {
        const y0 = ys[s], y1 = ys[s + 1]; if (y1 <= y0) continue;
        const c0 = s === 0 ? low : mid, c1 = s === 0 ? mid : t;
        // pieza rectangular del muro entre las distancias q0..q1 a lo largo del lado y alturas h0..h1
        const piece = (q0, q1, h0, h1) => {
          const k0 = q0 / len, k1 = q1 / len, p0 = [ax + (bx - ax) * k0, az + (bz - az) * k0], p1 = [ax + (bx - ax) * k1, az + (bz - az) * k1];
          const cA = lerp3(c0, c1, (h0 - y0) / (y1 - y0)), cB = lerp3(c0, c1, (h1 - y0) / (y1 - y0));
          const ua = u0 + (u1 - u0) * k0, ub = u0 + (u1 - u0) * k1, va = h0 / 14 + b.vo, vb = h1 / 14 + b.vo;
          quad([p0[0], h0, p0[1]], [p1[0], h0, p1[1]], [p1[0], h1, p1[1]], [p0[0], h1, p0[1]], n, [ua, va], [ub, va], [ub, vb], [ua, vb], cA, cA, cB, cB);
        };
        if (s === 0 && b.door && b.door.side === side) {   // hueco de la puerta
          const { s0, s1 } = b.door;
          piece(0, s0, y0, y1); piece(s1, len, y0, y1); piece(s0, s1, DOOR_H, y1);
        } else piece(0, len, y0, y1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeBoundingSphere(); return g;
}

const PARTS = { concrete: [], sidewalk: [], metal: [], bark: [], cable: [] };
const INST = { trunks: [], blobs: [], leaves: [], ferns: [], grass: [], vines: [], rubble: [], cracks: [], harvest: [] };

function generateCity(seed) {
  srng = mulberry32(seed);
  NAV.solid = new Uint8Array(NAV.n * NAV.n); NAV.flow = new Int16Array(NAV.n * NAV.n); NAV.q = new Int32Array(NAV.n * NAV.n);
  const H = CFG.HALF;

  // --- 6.1 Calles y aceras ---
  const roadMeshes = new THREE.Group(); scene.add(roadMeshes);
  const roadLen = H * 2 + 40;
  for (const x of AVE_X) {
    const g = new THREE.PlaneGeometry(RH * 2, roadLen); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, MAT.road); m.position.set(x, 0.02, 0); m.receiveShadow = true; roadMeshes.add(m);
  }
  MAT.road.map.repeat.set(1, roadLen / 14);
  for (const z of STR_Z) {
    const g = new THREE.PlaneGeometry(RH * 2, roadLen); g.rotateX(-Math.PI / 2); g.rotateY(Math.PI / 2);
    const m = new THREE.Mesh(g, MAT.road); m.position.set(0, 0.03, z); m.receiveShadow = true; roadMeshes.add(m);
    for (const x of AVE_X) {   // cruces sin marcas
      const pg = new THREE.PlaneGeometry(RH * 2, RH * 2); pg.rotateX(-Math.PI / 2);
      const pm = new THREE.Mesh(pg, MAT.roadPlain); pm.position.set(x, 0.04, z); pm.receiveShadow = true; roadMeshes.add(pm);
    }
  }
  const walkCol = new THREE.Color(1, 1, 1);
  const sidewalk = (x0, z0, x1, z1) => {
    if (x1 - x0 < 0.2 || z1 - z0 < 0.2) return;
    PARTS.sidewalk.push({ g: BOX, m: mtx((x0 + x1) / 2, 0.09, (z0 + z1) / 2, 0, 0, 0, x1 - x0, 0.18, z1 - z0), c: walkCol.clone().multiplyScalar(sr(0.85, 1)) });
  };
  const zCuts = [-H - 20, ...STR_Z.flatMap(z => [z - RH, z + RH]), H + 20];
  for (const x of AVE_X) for (let i = 0; i < zCuts.length; i += 2) { sidewalk(x - CORR, zCuts[i], x - RH, zCuts[i + 1]); sidewalk(x + RH, zCuts[i], x + CORR, zCuts[i + 1]); }
  const xCuts = [-H - 20, ...AVE_X.flatMap(x => [x - CORR, x + CORR]), H + 20];
  for (const z of STR_Z) for (let i = 0; i < xCuts.length; i += 2) { sidewalk(xCuts[i], z - CORR, xCuts[i + 1], z - RH); sidewalk(xCuts[i], z + RH, xCuts[i + 1], z + CORR); }

  // --- 6.2 Suelo (tierra y musgo con variación de color a gran escala) ---
  const gg = new THREE.PlaneGeometry(700, 700, 90, 90); gg.rotateX(-Math.PI / 2);
  const gp = gg.attributes.position, gcol = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) { const n = tfbm(gp.getX(i) / 40 + 50, gp.getZ(i) / 40 + 50, 64, 7, 3); gcol[i * 3] = 0.75 + n * 0.4; gcol[i * 3 + 1] = 0.8 + n * 0.35; gcol[i * 3 + 2] = 0.65 + n * 0.3; }
  gg.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  const uvs = gg.attributes.uv; for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) * 87.5, uvs.getY(i) * 87.5);
  const ground = new THREE.Mesh(gg, MAT.ground); ground.receiveShadow = true; scene.add(ground);

  // --- 6.3 Manzanas y edificios ---
  const intervals = (cuts) => { const out = []; let s = -H; for (const c of cuts) { out.push([s, c - CORR]); s = c + CORR; } out.push([s, H]); return out; };
  const xs = intervals(AVE_X), zs = intervals(STR_Z);
  const lots = [];
  const split = (x0, z0, x1, z1, depth) => {
    const w = x1 - x0, d = z1 - z0;
    if (depth > 3 || (w < 34 && d < 34)) { lots.push([x0, z0, x1, z1]); return; }
    if (w >= d) { const m = sr(x0 + w * 0.35, x0 + w * 0.65); split(x0, z0, m, z1, depth + 1); split(m, z0, x1, z1, depth + 1); }
    else { const m = sr(z0 + d * 0.35, z0 + d * 0.65); split(x0, z0, x1, m, depth + 1); split(x0, m, x1, z1, depth + 1); }
  };
  for (const [x0, x1] of xs) for (const [z0, z1] of zs) if (x1 - x0 > 8 && z1 - z0 > 8) split(x0, z0, x1, z1, 0);
  const tints = [[0.95, 0.92, 0.85], [0.82, 0.82, 0.8], [0.9, 0.84, 0.74], [0.74, 0.76, 0.78], [0.86, 0.8, 0.72], [0.7, 0.68, 0.64]];
  const nearStart = (x0, z0, x1, z1) => START.x > x0 - 6 && START.x < x1 + 6 && START.z > z0 - 6 && START.z < z1 + 6;
  for (const [a, b, c, d] of lots) {
    const x0 = a + 1.2, z0 = b + 1.2, x1 = c - 1.2, z1 = d - 1.2;
    if (x1 - x0 < 6 || z1 - z0 < 6) continue;
    const edge = Math.abs(a) >= H - 1 || Math.abs(c) >= H - 1 || Math.abs(b) >= H - 1 || Math.abs(d) >= H - 1;
    const r = srng();
    const lot = { x0, z0, x1, z1, type: 'building' };
    if (!edge && r < 0.2) lot.type = 'park';
    else if (!edge && r < 0.34) lot.type = 'ruin';
    if (nearStart(x0, z0, x1, z1) && lot.type === 'building') lot.type = 'park';
    WORLD.lots.push(lot);
    if (lot.type === 'building') {
      const down = clamp((20 - (z0 + z1) / 2) / 120, 0, 1);    // más alto hacia el centro (norte)
      const h = sr(16, 34) + down * sr(15, 70) + (srng() < 0.15 ? sr(20, 40) : 0);
      addBuilding(x0, z0, x1, z1, h, spickT(tints));
      // remate en ruinas: volumen superior parcial
      if (srng() < 0.55 && h > 24) {
        const fx = sr(0.3, 0.7), fz = sr(0.3, 0.7);
        const ux0 = srng() < 0.5 ? x0 : x0 + (x1 - x0) * fx, ux1 = ux0 === x0 ? x0 + (x1 - x0) * fx : x1;
        const uz0 = srng() < 0.5 ? z0 : z0 + (z1 - z0) * fz, uz1 = uz0 === z0 ? z0 + (z1 - z0) * fz : z1;
        WORLD.buildings.push(makeB(ux0, uz0, ux1, uz1, h + sr(4, 14), WORLD.buildings[WORLD.buildings.length - 1].tint, h));
      }
    } else if (lot.type === 'ruin') makeRuin(lot);
  }
  // perfil lejano de la ciudad (sin colisión, se pierde en la niebla)
  for (let i = 0; i < 70; i++) {
    const a = sr(0, Math.PI * 2), r = sr(175, 330), cx = Math.cos(a) * r, cz = Math.sin(a) * r, w = sr(18, 40), d = sr(18, 40);
    WORLD.buildings.push(makeB(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, sr(40, 150), spickT(tints), 0, true));
  }
  // azoteas y muros como mallas fusionadas
  const wallMesh = new THREE.Mesh(buildingGeometry(WORLD.buildings), MAT.facade);
  wallMesh.castShadow = true; wallMesh.receiveShadow = true; scene.add(wallMesh);
  // interiores (una sola malla) y muebles
  for (const [buf, mat] of [[IGEO, MAT.interior], [FGEO, MAT.floor]]) {
    if (!buf.P.length) continue;
    const ig = new THREE.BufferGeometry();
    ig.setAttribute('position', new THREE.Float32BufferAttribute(buf.P, 3)); ig.setAttribute('normal', new THREE.Float32BufferAttribute(buf.N, 3));
    ig.setAttribute('uv', new THREE.Float32BufferAttribute(buf.UV, 2)); ig.setAttribute('color', new THREE.Float32BufferAttribute(buf.C, 3));
    ig.computeBoundingSphere();
    const im = new THREE.Mesh(ig, mat); im.receiveShadow = true; scene.add(im);
  }
  if (PROPS.length) { const pm = new THREE.Mesh(worldUV(mergeParts(PROPS), 2), MAT.prop); pm.castShadow = true; pm.receiveShadow = true; scene.add(pm); }
  const roofParts = [];
  for (const b of WORLD.buildings) {
    roofParts.push({ g: BOX, m: mtx((b.x0 + b.x1) / 2, b.h - 0.3, (b.z0 + b.z1) / 2, 0, 0, 0, b.x1 - b.x0 + 0.4, 0.6, b.z1 - b.z0 + 0.4), c: new THREE.Color(b.tint[0] * 0.8, b.tint[1] * 0.8, b.tint[2] * 0.76) });
    if (b.far) continue;
    // parapeto y equipos de azotea
    const n = Math.floor(sr(1, 4));
    for (let i = 0; i < n; i++) { const w = sr(2, 5), d = sr(2, 4), hh = sr(1, 3.5); roofParts.push({ g: BOX, m: mtx(sr(b.x0 + 3, b.x1 - 3), b.h + hh / 2, sr(b.z0 + 3, b.z1 - 3), sr(0, 3), 0, 0, w, hh, d), c: new THREE.Color(0.7, 0.68, 0.64) }); }
    if (b.h < 40 && srng() < 0.5) {   // vegetación en la azotea
      for (let i = 0; i < 3; i++) addTree(sr(b.x0 + 3, b.x1 - 3), sr(b.z0 + 3, b.z1 - 3), sr(3, 5), sr(2, 3.5), b.h);
      for (let i = 0; i < 12; i++) addGrass(sr(b.x0 + 1, b.x1 - 1), sr(b.z0 + 1, b.z1 - 1), sr(0.6, 1.1), b.h);
    }
    // lianas colgando de las fachadas
    const nv = Math.floor(sr(2, 7 + b.h / 15));
    for (let i = 0; i < nv; i++) {
      const side = Math.floor(sr(0, 4)), len = sr(6, Math.min(b.h * 0.9, 34)), w = sr(2.5, 6);
      let x, z, ry;
      if (side === 0) { x = sr(b.x0 + 2, b.x1 - 2); z = b.z1 + 0.12; ry = 0; }
      else if (side === 1) { x = b.x1 + 0.12; z = sr(b.z0 + 2, b.z1 - 2); ry = Math.PI / 2; }
      else if (side === 2) { x = sr(b.x0 + 2, b.x1 - 2); z = b.z0 - 0.12; ry = Math.PI; }
      else { x = b.x0 - 0.12; z = sr(b.z0 + 2, b.z1 - 2); ry = -Math.PI / 2; }
      INST.vines.push(mtx(x, b.h + 0.3, z, ry, 0, 0, w, len, 1));
    }
    // vegetación al pie del muro
    for (let i = 0; i < (b.x1 - b.x0 + b.z1 - b.z0) / 3; i++) {
      const s = srng(), side = Math.floor(sr(0, 4));
      const x = side < 2 ? lerp(b.x0, b.x1, s) : (side === 2 ? b.x0 - 0.6 : b.x1 + 0.6), z = side >= 2 ? lerp(b.z0, b.z1, s) : (side === 0 ? b.z0 - 0.6 : b.z1 + 0.6);
      if (srng() < 0.5) addFern(x, z, sr(0.8, 1.6)); else addGrass(x, z, sr(0.5, 1));
    }
  }
  const roofMesh = new THREE.Mesh(worldUV(mergeParts(roofParts), 6), MAT.concrete);
  roofMesh.castShadow = true; roofMesh.receiveShadow = true; scene.add(roofMesh);

  // --- 6.4 Autopistas elevadas ---
  addHighway('z', -4.5, 9.5, 11, [2, 20]);
  addHighway('x', -35, 13.5, 11, [36, 58]);

  // --- 6.5 Parques y zonas de hierba alta (sigilo) ---
  for (const lot of WORLD.lots) {
    if (lot.type !== 'park') continue;
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2, w = lot.x1 - lot.x0, d = lot.z1 - lot.z0;
    const nT = Math.floor(w * d / 70);
    for (let i = 0; i < nT; i++) addTree(sr(lot.x0 + 2, lot.x1 - 2), sr(lot.z0 + 2, lot.z1 - 2), sr(6, 12), sr(3.5, 7));
    const np = Math.max(1, Math.floor(w * d / 260));
    for (let i = 0; i < np; i++) addPatch(sr(lot.x0 + 4, lot.x1 - 4), sr(lot.z0 + 4, lot.z1 - 4), sr(5, Math.min(w, d) * 0.45));
    for (let i = 0; i < w * d / 22; i++) addFern(sr(lot.x0, lot.x1), sr(lot.z0, lot.z1), sr(0.8, 1.8));
    for (let i = 0; i < 2; i++) WORLD.plants.push({ x: sr(lot.x0 + 2, lot.x1 - 2), z: sr(lot.z0 + 2, lot.z1 - 2), harvested: false });
  }
  // hierba que invade el asfalto y las aceras
  for (let i = 0; i < 16; i++) { const x = pickS(AVE_X) + sr(-9, 9), z = sr(-H + 10, H - 10); if (Math.abs(z - START.z) > 6) addPatch(x, z, sr(2.5, 5)); }
  for (let i = 0; i < 10; i++) { const z = pickS(STR_Z) + sr(-9, 9), x = sr(-H + 10, H - 10); addPatch(x, z, sr(2.5, 5)); }
  addPatch(-8, 44, 4); addPatch(9, 40, 3.5);   // cerca del inicio, para enseñar el sigilo

  // --- 6.6 Árboles de vereda con raíces que rompen la acera ---
  for (const x of AVE_X) for (const side of [-1, 1]) for (let z = -H + 6; z < H - 6; z += sr(9, 16)) {
    const tx = x + side * (RH + 1.6);
    if (STR_Z.some(s => Math.abs(z - s) < CORR + 2)) continue;
    if (x === 0 && side === -1) continue;   // bajo la autopista
    if (srng() < 0.7) addTree(tx, z + sr(-1, 1), sr(6, 10), sr(3, 5.5), 0, true);
  }
  for (const z of STR_Z) for (const side of [-1, 1]) for (let x = -H + 6; x < H - 6; x += sr(10, 18)) {
    const tz = z + side * (RH + 1.6);
    if (AVE_X.some(s => Math.abs(x - s) < CORR + 2)) continue;
    if (z === -35) continue;
    if (srng() < 0.6) addTree(x, tz, sr(6, 10), sr(3, 5.5), 0, true);
  }
  // árboles que reventaron el asfalto
  for (let i = 0; i < 10; i++) { const x = pickS(AVE_X) + sr(-5, 5), z = sr(-H + 10, H - 10); if (x > -10 && x < 1) continue; if (Math.abs(z - START.z) > 10) addTree(x, z, sr(7, 11), sr(4, 6.5), 0, true); }
  // muralla de selva en el borde
  for (let a = 0; a < 300; a++) { const s = sr(-H, H), e = srng() < 0.5 ? -1 : 1, off = sr(H - 3, H + 12); if (srng() < 0.5) addTree(s, e * off, sr(9, 15), sr(5, 8)); else addTree(e * off, s, sr(9, 15), sr(5, 8)); }

  // --- 6.7 Autos abandonados ---
  buildCars();

  // --- 6.8 Farolas y cables ---
  for (const x of AVE_X) for (const side of [-1, 1]) for (let z = -H + 10; z < H - 10; z += 26) {
    if (STR_Z.some(s => Math.abs(z - s) < CORR + 1)) continue;
    const px = x + side * (RH + 0.6), bent = srng() < 0.3 ? sr(0.15, 0.5) * (srng() < 0.5 ? -1 : 1) : 0;
    PARTS.metal.push({ g: new THREE.CylinderGeometry(0.09, 0.13, 7.5, 6), m: mtx(px, 3.75, z, 0, bent * 0.3, bent) });
    if (!bent) PARTS.metal.push({ g: BOX, m: mtx(px - side * 1.2, 7.4, z, 0, 0, 0, 2.6, 0.14, 0.25) });
  }
  for (let i = 0; i < 14; i++) {   // cables colgando entre edificios
    const z = sr(-H + 10, H - 10), x = pickS(AVE_X), y0 = sr(8, 14), y1 = sr(8, 14);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x - CORR - 1, y0, z), new THREE.Vector3(x, Math.min(y0, y1) - sr(2, 5), z + sr(-3, 3)), new THREE.Vector3(x + CORR + 1, y1, z + sr(-6, 6)));
    PARTS.cable.push({ g: new THREE.TubeGeometry(curve, 16, 0.035, 4), m: new THREE.Matrix4() });
  }

  // --- 6.9 Grietas sobre calles y aceras ---
  for (let i = 0; i < 170; i++) {
    const onAve = srng() < 0.6, x = onAve ? pickS(AVE_X) + sr(-9, 9) : sr(-H, H), z = onAve ? sr(-H, H) : pickS(STR_Z) + sr(-9, 9);
    INST.cracks.push(mtx(x, 0.2, z, sr(0, 6.28), 0, 0, sr(3, 8), 1, sr(2, 5)));
  }

  // --- 6.10 Mallas fusionadas e instanciadas ---
  const mk = (parts, mat, uvS, shadow = true) => { if (!parts.length) return; const g = mergeParts(parts); if (uvS) worldUV(g, uvS); const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m; };
  mk(PARTS.concrete, MAT.concrete, 6);
  mk(PARTS.sidewalk, MAT.sidewalk, 4, false);
  mk(PARTS.metal, MAT.metal, 0);
  mk(PARTS.bark, MAT.bark, 0);
  mk(PARTS.cable, MAT.cable, 0, false);
  buildInstances();
  buildBeams();
}
function spickT(a) { return a[Math.floor(srng() * a.length)]; }
function pickS(a) { return a[Math.floor(srng() * a.length)]; }
function makeB(x0, z0, x1, z1, h, tint, base = 0, far = false) {
  const v = sr(0.85, 1.08);
  return { x0, z0, x1, z1, h, base, far, tint: [tint[0] * v, tint[1] * v, tint[2] * v], uo: Math.floor(sr(0, 4)) / 4, vo: Math.floor(sr(0, 4)) / 4 };
}
function addBuilding(x0, z0, x1, z1, h, tint) {
  const b = makeB(x0, z0, x1, z1, h, tint);
  WORLD.buildings.push(b);
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const enterable = w >= 10 && d >= 10 && w <= 46 && d <= 46 && (srng() < 0.55 || dst(cx, cz, START.x, START.z) < 55);
  if (!enterable) {
    colAdd({ k: 'r', x0, z0, x1, z1, y0: 0, y1: h + 20 });
    navMarkRect(x0 - 0.5, z0 - 0.5, x1 + 0.5, z1 + 0.5);
    return;
  }
  // La puerta mira hacia la calle más cercana (lados: 0 = +z, 1 = +x, 2 = -z, 3 = -x)
  const dist = [
    Math.min(...STR_Z.filter(v => v > z1).map(v => v - z1), 1e9), Math.min(...AVE_X.filter(v => v > x1).map(v => v - x1), 1e9),
    Math.min(...STR_Z.filter(v => v < z0).map(v => z0 - v), 1e9), Math.min(...AVE_X.filter(v => v < x0).map(v => x0 - v), 1e9)];
  const side = dist.indexOf(Math.min(...dist)), len = side % 2 === 0 ? w : d;
  const s0 = sr(1.8, len - 1.8 - DOOR_W);
  b.door = { side, s0, s1: s0 + DOOR_W };
  buildInterior(b);
}
// Interior de un edificio: planta baja hueca con habitaciones, muebles y botín
const IGEO = { P: [], N: [], UV: [], C: [] }, FGEO = { P: [], N: [], UV: [], C: [] }, PROPS = [];
let IBUF = IGEO;
function iquad(a, bb, c, d, n, col, uvs) {
  const verts = [[a, uvs[0]], [bb, uvs[1]], [c, uvs[2]], [a, uvs[0]], [c, uvs[2]], [d, uvs[3]]];
  for (const [v, u] of verts) { IBUF.P.push(v[0], v[1], v[2]); IBUF.N.push(n[0], n[1], n[2]); IBUF.UV.push(u[0], u[1]); IBUF.C.push(col[0], col[1], col[2]); }
}
// Muro vertical alineado a un eje: run = 'x' (a lo largo de x en z = fixed) o 'z'; ns = signo de la normal
function iwall(run, fixed, lo, hi, y0, y1, ns, col) {
  if (hi - lo < 0.01 || y1 - y0 < 0.01) return;
  const S = 4, uv = [[lo / S, y0 / S], [hi / S, y0 / S], [hi / S, y1 / S], [lo / S, y1 / S]], uvr = [[hi / S, y0 / S], [lo / S, y0 / S], [lo / S, y1 / S], [hi / S, y1 / S]];
  const top = [col[0] * 1.1, col[1] * 1.1, col[2] * 1.1];
  if (run === 'x') {
    if (ns > 0) iquad([lo, y0, fixed], [hi, y0, fixed], [hi, y1, fixed], [lo, y1, fixed], [0, 0, 1], col, uv);
    else iquad([hi, y0, fixed], [lo, y0, fixed], [lo, y1, fixed], [hi, y1, fixed], [0, 0, -1], col, uvr);
  } else {
    if (ns > 0) iquad([fixed, y0, hi], [fixed, y0, lo], [fixed, y1, lo], [fixed, y1, hi], [1, 0, 0], col, uvr);
    else iquad([fixed, y0, lo], [fixed, y0, hi], [fixed, y1, hi], [fixed, y1, lo], [-1, 0, 0], col, uv);
  }
}
function iflat(x0, z0, x1, z1, y, up, col) {
  const S = 4;
  if (up) iquad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], col, [[x0 / S, z1 / S], [x1 / S, z1 / S], [x1 / S, z0 / S], [x0 / S, z0 / S]]);
  else iquad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, -1, 0], col, [[x0 / S, z0 / S], [x1 / S, z0 / S], [x1 / S, z1 / S], [x0 / S, z1 / S]]);
}
function wallRect(x0, z0, x1, z1, y0, y1, nav = true) {
  colAdd({ k: 'r', x0, z0, x1, z1, y0, y1 });
  if (nav && y0 < 1) navMarkRect(x0 - 0.3, z0 - 0.3, x1 + 0.3, z1 + 0.3);
}
function buildInterior(b) {
  const { x0, z0, x1, z1, h } = b, T = WALL_T, IH = ROOM_H;
  const ix0 = x0 + T, ix1 = x1 - T, iz0 = z0 + T, iz1 = z1 - T;
  const { side, s0, s1 } = b.door;
  // intervalo del hueco en coordenadas del mundo, sobre el eje que recorre ese lado
  const run = side % 2 === 0 ? 'x' : 'z';
  let dlo, dhi;
  if (side === 0) { dlo = x0 + s0; dhi = x0 + s1; } else if (side === 1) { dlo = z1 - s1; dhi = z1 - s0; }
  else if (side === 2) { dlo = x1 - s1; dhi = x1 - s0; } else { dlo = z0 + s0; dhi = z0 + s1; }
  const wallC = [0.62, 0.6, 0.55].map(v => v * sr(0.8, 1.1)), floorC = [0.6, 0.58, 0.54], ceilC = [0.42, 0.41, 0.4];
  // colisión: cuatro muros gruesos (con hueco) + losa del techo
  const sides = [
    { run: 'x', fo: z1, fi: iz1, lo: x0, hi: x1, ns: -1, rect: (a, c) => [a, iz1, c, z1] },
    { run: 'z', fo: x1, fi: ix1, lo: z0, hi: z1, ns: -1, rect: (a, c) => [ix1, a, x1, c] },
    { run: 'x', fo: z0, fi: iz0, lo: x0, hi: x1, ns: 1, rect: (a, c) => [a, z0, c, iz0] },
    { run: 'z', fo: x0, fi: ix0, lo: z0, hi: z1, ns: 1, rect: (a, c) => [x0, a, ix0, c] },
  ];
  sides.forEach((sd, i) => {
    const ilo = sd.run === 'x' ? ix0 : iz0, ihi = sd.run === 'x' ? ix1 : iz1;
    if (i === side) {
      wallRect(...sd.rect(sd.lo, dlo), 0, h + 20); wallRect(...sd.rect(dhi, sd.hi), 0, h + 20);
      wallRect(...sd.rect(dlo, dhi), DOOR_H, h + 20, false);
      iwall(sd.run, sd.fi, ilo, dlo, 0, IH, sd.ns, wallC); iwall(sd.run, sd.fi, dhi, ihi, 0, IH, sd.ns, wallC);
      iwall(sd.run, sd.fi, dlo, dhi, DOOR_H, IH, sd.ns, wallC);
      // jambas y dintel a través del espesor del muro
      const f0 = Math.min(sd.fo, sd.fi), f1 = Math.max(sd.fo, sd.fi), other = sd.run === 'x' ? 'z' : 'x';
      iwall(other, dlo, f0, f1, 0, DOOR_H, 1, wallC); iwall(other, dhi, f0, f1, 0, DOOR_H, -1, wallC);
      if (sd.run === 'x') iflat(dlo, f0, dhi, f1, DOOR_H, false, ceilC); else iflat(f0, dlo, f1, dhi, DOOR_H, false, ceilC);
    } else {
      wallRect(...sd.rect(sd.lo, sd.hi), 0, h + 20);
      iwall(sd.run, sd.fi, ilo, ihi, 0, IH, sd.ns, wallC);
    }
  });
  colAdd({ k: 'r', x0: ix0, z0: iz0, x1: ix1, z1: iz1, y0: IH, y1: h + 20 });
  IBUF = FGEO; iflat(ix0, iz0, ix1, iz1, 0.03, true, floorC); IBUF = IGEO;
  iflat(ix0, iz0, ix1, iz1, IH, false, ceilC);
  // tabique que divide en dos ambientes (con paso libre de 4 m)
  const W = ix1 - ix0, D = iz1 - iz0, doorMid = (dlo + dhi) / 2;
  const blockedZones = [];
  if (Math.max(W, D) >= 17) {
    const alongX = W >= D, pt = 0.15, gap = 4.8;
    const pos = alongX ? lerp(ix0, ix1, sr(0.42, 0.6)) : lerp(iz0, iz1, sr(0.42, 0.6));
    const lo = alongX ? iz0 : ix0, hi = alongX ? iz1 : ix1, gapAtLo = srng() < 0.5;
    const a = gapAtLo ? lo + gap : lo, c = gapAtLo ? hi : hi - gap;
    if (alongX) { wallRect(pos - pt, a, pos + pt, c, 0, IH); iwall('z', pos - pt, a, c, 0, IH, -1, wallC); iwall('z', pos + pt, a, c, 0, IH, 1, wallC); iwall('x', gapAtLo ? a : c, pos - pt, pos + pt, 0, IH, gapAtLo ? -1 : 1, wallC); }
    else { wallRect(a, pos - pt, c, pos + pt, 0, IH); iwall('x', pos - pt, a, c, 0, IH, -1, wallC); iwall('x', pos + pt, a, c, 0, IH, 1, wallC); iwall('z', gapAtLo ? a : c, pos - pt, pos + pt, 0, IH, gapAtLo ? -1 : 1, wallC); }
    blockedZones.push(alongX ? [pos - 2.5, lo, pos + 2.5, hi] : [lo, pos - 2.5, hi, pos + 2.5]);
  }
  // zona libre frente a la puerta (para no bloquear la entrada)
  const dz = side === 0 ? [dlo - 1, iz1 - 4, dhi + 1, iz1] : side === 2 ? [dlo - 1, iz0, dhi + 1, iz0 + 4] : side === 1 ? [ix1 - 4, dlo - 1, ix1, dhi + 1] : [ix0, dlo - 1, ix0 + 4, dhi + 1];
  blockedZones.push(dz);
  const free = (x0_, z0_, x1_, z1_) => !blockedZones.some(q => x1_ > q[0] && x0_ < q[2] && z1_ > q[1] && z0_ < q[3]);
  // muebles: estanterías, escritorios y cajas
  const kinds = [[2.4, 0.6, 2.2, [0.33, 0.3, 0.27]], [1.7, 0.85, 0.85, [0.36, 0.27, 0.19]], [1, 1, 1, [0.45, 0.36, 0.24]], [1.2, 1.2, 0.7, [0.4, 0.4, 0.38]]];
  const n = Math.floor(W * D / 45) + 2;
  for (let i = 0, tries = 0; i < n && tries < 40; tries++) {
    const k = kinds[Math.floor(srng() * kinds.length)], rot = srng() < 0.5;
    const kw = rot ? k[1] : k[0], kd = rot ? k[0] : k[1];
    // las estanterías van pegadas a la pared
    let x, z;
    if (k === kinds[0] && srng() < 0.7) { const wallSide = Math.floor(srng() * 4); x = wallSide === 1 ? ix1 - kw / 2 - 0.05 : wallSide === 3 ? ix0 + kw / 2 + 0.05 : sr(ix0 + kw / 2 + 0.3, ix1 - kw / 2 - 0.3); z = wallSide === 0 ? iz1 - kd / 2 - 0.05 : wallSide === 2 ? iz0 + kd / 2 + 0.05 : sr(iz0 + kd / 2 + 0.3, iz1 - kd / 2 - 0.3); }
    else { x = sr(ix0 + kw / 2 + 0.6, ix1 - kw / 2 - 0.6); z = sr(iz0 + kd / 2 + 0.6, iz1 - kd / 2 - 0.6); }
    const r0 = [x - kw / 2, z - kd / 2, x + kw / 2, z + kd / 2];
    if (!free(r0[0] - 0.9, r0[1] - 0.9, r0[2] + 0.9, r0[3] + 0.9)) continue;
    blockedZones.push(r0);
    const tipped = k === kinds[0] && srng() < 0.3;   // estantería volcada
    const hh = tipped ? 0.6 : k[2];
    PROPS.push({ g: BOX, m: mtx(x, hh / 2, z, 0, 0, 0, kw, hh, kd), c: new THREE.Color(...k[3]) });
    if (k === kinds[0] && !tipped) for (let sh = 1; sh < 4; sh++) PROPS.push({ g: BOX, m: mtx(x, sh * 0.55, z, 0, 0, 0, kw + 0.04, 0.04, kd + 0.04), c: new THREE.Color(0.22, 0.2, 0.18) });
    colAdd({ k: 'r', x0: r0[0], z0: r0[1], x1: r0[2], z1: r0[3], y0: 0, y1: hh });
    i++;
  }
  // escombros, hojas y plantas que entraron por la puerta
  for (let i = 0; i < 14; i++) { const sz = sr(0.15, 0.5); INST.rubble.push(mtx(sr(ix0 + 0.5, ix1 - 0.5), sz * 0.2, sr(iz0 + 0.5, iz1 - 0.5), sr(0, 6), sr(0, 6), 0, sz, sz * 0.6, sz)); }
  const dx = run === 'x' ? doorMid : (side === 1 ? ix1 - 1.5 : ix0 + 1.5), dzz = run === 'x' ? (side === 0 ? iz1 - 1.5 : iz0 + 1.5) : doorMid;
  for (let i = 0; i < 6; i++) addFern(dx + sr(-2, 2), dzz + sr(-1.2, 1.2), sr(0.6, 1.1));
  // punto exterior frente a la puerta (para el minimapa y la IA)
  const out = side === 0 ? [doorMid, z1 + 1.5] : side === 2 ? [doorMid, z0 - 1.5] : side === 1 ? [x1 + 1.5, doorMid] : [x0 - 1.5, doorMid];
  const loot = [];
  for (let i = 0; i < 2; i++) for (let t = 0; t < 20; t++) { const lx = sr(ix0 + 1, ix1 - 1), lz = sr(iz0 + 1, iz1 - 1); if (free(lx - 0.5, lz - 0.5, lx + 0.5, lz + 0.5) || t === 19) { loot.push([lx, lz]); break; } }
  WORLD.interiors.push({ b, ix0, iz0, ix1, iz1, ih: IH, side, dlo, dhi, door: out, inside: [dx, dzz], loot });
}
function interiorAt(x, z, y = 0) {
  if (y > ROOM_H - 0.5) return null;
  for (const it of WORLD.interiors) if (x > it.ix0 && x < it.ix1 && z > it.iz0 && z < it.iz1) return it;
  return null;
}
function makeRuin(lot) {
  const { x0, z0, x1, z1 } = lot;
  const c = new THREE.Color(0.78, 0.75, 0.7);
  // muros rotos en pie
  const n = Math.floor(sr(2, 5));
  for (let i = 0; i < n; i++) {
    const horiz = srng() < 0.5, len = sr(5, 12), h = sr(3, 9), th = 0.6;
    const x = sr(x0 + 2, x1 - 2), z = sr(z0 + 2, z1 - 2);
    const w = horiz ? len : th, d = horiz ? th : len;
    PARTS.concrete.push({ g: BOX, m: mtx(x, h / 2, z, 0, 0, 0, w, h, d), c });
    colAdd({ k: 'r', x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2, y0: 0, y1: h });
    navMarkRect(x - w / 2 - 0.3, z - d / 2 - 0.3, x + w / 2 + 0.3, z + d / 2 + 0.3);
    for (let k = 0; k < 2; k++) INST.vines.push(mtx(horiz ? x + sr(-len / 3, len / 3) : x + 0.35, h, horiz ? z + 0.35 : z + sr(-len / 3, len / 3), horiz ? 0 : Math.PI / 2, 0, 0, sr(2, 4), h * sr(0.5, 1), 1));
  }
  // losas caídas y montañas de escombro
  for (let i = 0; i < 5; i++) {
    const x = sr(x0 + 3, x1 - 3), z = sr(z0 + 3, z1 - 3), w = sr(3, 7), d = sr(2, 5), tilt = sr(0.1, 0.5);
    PARTS.concrete.push({ g: BOX, m: mtx(x, 0.6, z, sr(0, 6.28), tilt, sr(-0.2, 0.2), w, 0.45, d), c });
    colAdd({ k: 'c', x, z, r: Math.min(w, d) * 0.45, y0: 0, y1: 1.5 });
  }
  for (let i = 0; i < 40; i++) { const s = sr(0.3, 1.4); INST.rubble.push(mtx(sr(x0, x1), s * 0.3, sr(z0, z1), sr(0, 6), sr(0, 6), 0, s, s * 0.7, s)); }
  addPatch((x0 + x1) / 2, (z0 + z1) / 2, Math.min(x1 - x0, z1 - z0) * 0.4);
  for (let i = 0; i < 3; i++) addTree(sr(x0 + 2, x1 - 2), sr(z0 + 2, z1 - 2), sr(5, 9), sr(3, 5));
  WORLD.plants.push({ x: sr(x0 + 2, x1 - 2), z: sr(z0 + 2, z1 - 2), harvested: false });
}
function addHighway(axis, c, y, width, gap) {
  const H = CFG.HALF, half = width / 2, col = new THREE.Color(0.86, 0.84, 0.8), moss = new THREE.Color(0.55, 0.7, 0.42);
  const P = (along, across, yy) => axis === 'z' ? [c + across, yy, along] : [along, yy, c + across];
  const box = (a0, a1, acr, w, y0, h, colr = col) => {
    const len = a1 - a0, mid = (a0 + a1) / 2, [x, yy, z] = P(mid, acr, y0 + h / 2);
    PARTS.concrete.push({ g: BOX, m: axis === 'z' ? mtx(x, yy, z, 0, 0, 0, w, h, len) : mtx(x, yy, z, 0, 0, 0, len, h, w), c: colr });
  };
  const alongOf = (x, z) => axis === 'z' ? z : x, acrossOf = (x, z) => axis === 'z' ? x - c : z - c;
  const segs = [[-H - 60, gap[0]], [gap[1], H + 60]];
  segs.forEach(([a, b], si) => {
    box(a, b, 0, width, y - 0.9, 0.9);                       // losa
    box(a, b, -half + 0.2, 0.4, y, 1.0); box(a, b, half - 0.2, 0.4, y, 1.0);   // barreras
    box(a, b, -half * 0.55, 1.2, y - 1.9, 1.0); box(a, b, half * 0.55, 1.2, y - 1.9, 1.0);  // vigas
    WORLD.deckRects.push({ axis, c, a, b, y, half, reachable: si === 1 });
    const rect = (a0, a1, c0, c1, y0, y1) => { const [x0, , z0] = P(a0, c0, 0), [x1, , z1] = P(a1, c1, 0); colAdd({ k: 'r', x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0, y1 }); };
    rect(a, b, -half, half, y - 1.9, y);                     // losa y vigas (balas, cámara)
    rect(a, b, -half, -half + 0.4, y, y + 1.0);              // barreras laterales: no dejan caer
    rect(a, b, half - 0.4, half, y, y + 1.0);
    // la losa es un piso caminable
    SURF.push({ thick: 0.9, heightAt: (x, z) => { const s = alongOf(x, z), t = acrossOf(x, z); return (s >= a && s <= b && Math.abs(t) <= half) ? y : null; } });
    // musgo y vegetación sobre la losa
    for (let s = Math.max(a, -H); s < Math.min(b, H); s += sr(3, 7)) {
      const [x, yy, z] = P(s, sr(-half + 1, half - 1), y);
      if (srng() < 0.5) addGrass(x, z, sr(0.5, 1), yy); else addFern(x, z, sr(0.6, 1.3), yy);
      if (srng() < 0.6) { const side = srng() < 0.5 ? -1 : 1, [vx, , vz] = P(s, side * (half + 0.1), 0); INST.vines.push(mtx(vx, y + 0.9, vz, axis === 'z' ? Math.PI / 2 : 0, 0, 0, sr(2, 4.5), sr(3, y - 1.5), 1)); }
    }
    // autos atascados sobre la autopista y botín (solo en el tramo al que se puede subir)
    for (let s = Math.max(a, -H + 10); s < Math.min(b, H - 10); s += sr(10, 22)) {
      if (Math.abs(s - gap[0]) < 7 || Math.abs(s - gap[1]) < 7 || srng() < 0.35) continue;
      const [x, , z] = P(s, (srng() < 0.5 ? -1 : 1) * 2.6, 0);
      WORLD.deckCarSpots.push({ x, z, y, ang: (axis === 'z' ? Math.PI / 2 : 0) + sr(-0.25, 0.25) + (srng() < 0.5 ? Math.PI : 0) });
    }
    if (si === 1) for (let k = 0; k < 4; k++) { const [x, , z] = P(sr(gap[1] + 6, Math.min(b, H - 8)), sr(-half + 1.2, half - 1.2), 0); WORLD.deckLoot.push({ x, z, y }); }
  });
  // pilares
  for (let s = -H + 12; s < H; s += 22) {
    if (s > gap[0] - 4 && s < gap[1] + 4) continue;
    const [x, , z] = P(s, 0, 0);
    if (d2(x, z, START.x, START.z) < 16) continue;
    PARTS.concrete.push({ g: BOX, m: mtx(x, (y - 1.9) / 2, z, 0, 0, 0, 1.8, y - 1.9, 1.8), c: col });
    PARTS.concrete.push({ g: BOX, m: axis === 'z' ? mtx(x, y - 2.4, z, 0, 0, 0, width * 0.8, 1, 2) : mtx(x, y - 2.4, z, 0, 0, 0, 2, 1, width * 0.8), c: col });
    colAdd({ k: 'c', x, z, r: 1.1, y0: 0, y1: y - 1.9 });
    for (let k = 0; k < 2; k++) addFern(x + sr(-1.5, 1.5), z + sr(-1.5, 1.5), sr(0.8, 1.4));
    INST.vines.push(mtx(x + 0.92, y - 2, z, Math.PI / 2, 0, 0, 1.6, y * sr(0.4, 0.9), 1));
  }
  // --- Tramo derrumbado = RAMPA: losa inclinada que llega al suelo y permite subir ---
  const g0 = gap[0], g1 = gap[1], a0 = g0 - 2, a1 = g1 + 0.5, L = a1 - a0, ro = 1.5, w = width * 0.35;
  const tilt = Math.atan2(y, L);
  const [sx, , sz] = P((a0 + a1) / 2, ro, 0), cy = y / 2 - 0.3 / Math.cos(tilt);
  PARTS.concrete.push({ g: BOX, m: axis === 'z' ? mtx(sx, cy, sz, 0, -tilt, 0, w * 2, 0.6, Math.hypot(L, y)) : mtx(sx, cy, sz, 0, 0, tilt, Math.hypot(L, y), 0.6, w * 2), c: col.clone().lerp(moss, 0.35) });
  // varillas de acero retorcidas en el borde roto
  for (let k = 0; k < 7; k++) { const [x, , z] = P(g0 + sr(-0.2, 0.3), sr(-half + 0.5, half - 0.5), 0); PARTS.metal.push({ g: new THREE.CylinderGeometry(0.03, 0.03, sr(0.8, 2), 4), m: mtx(x, y - 0.4, z, sr(0, 6), sr(-1.2, 1.2), sr(-1.2, 1.2)) }); }
  const [bx, , bz] = P(a0, ro, 0), [tx, , tz] = P(a1, ro, 0);
  const ramp = { bx, bz, tx, tz, ux: axis === 'x' ? 1 : 0, uz: axis === 'z' ? 1 : 0, len: L, w, h: y, flow: null };
  RAMPS.push(ramp);
  SURF.push({ thick: 0.8, heightAt: (x, z) => { const dx = x - bx, dz = z - bz, s = dx * ramp.ux + dz * ramp.uz, t = -dx * ramp.uz + dz * ramp.ux; return (s >= 0 && s <= L && Math.abs(t) <= w) ? y * s / L : null; } });
  { const [x0, , z0] = P(a0 + 3, ro - w, 0), [x1, , z1] = P(a1, ro + w, 0); navMarkRect(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)); }
  // escombros al costado de la rampa (sin tapar el carril de subida)
  for (let i = 0; i < 60; i++) {
    const t = sr(-half - 2, half + 2); if (t > ro - w - 0.6 && t < ro + w + 0.6) continue;
    const sz2 = sr(0.4, 1.6), [x, , z] = P(sr(g0 - 2, g1 + 2), t, 0); INST.rubble.push(mtx(x, sz2 * 0.25, z, sr(0, 6), sr(0, 6), 0, sz2, sz2 * 0.7, sz2));
  }
  { const [x0, , z0] = P(g0 - 1, -half, 0), [x1, , z1] = P(g1 + 1, ro - w - 0.4, 0); colAdd({ k: 'r', x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0: 0, y1: 1.6 }); }
  addPatch(...P((g0 + g1) / 2, -half - 2, 0).filter((_, i) => i !== 1), 4);
}
// Árboles: tronco + masas de follaje + tarjetas de hojas
function addTree(x, z, h, cr, base = 0, roots = false) {
  if (base === 0) {
    if (d2(x, z, START.x, START.z) < 9) return;
    if (interiorAt(x, z)) return;
    if (WORLD.trees.some(t => d2(t.x, t.z, x, z) < 9)) return;
    if (navSolidAt(x, z) && Math.abs(x) < CFG.HALF - 2 && Math.abs(z) < CFG.HALF - 2) return;
  }
  const tr = 0.18 + cr * 0.05;
  WORLD.trees.push({ x, z, h, cr, base });
  INST.trunks.push(mtx(x, base, z, sr(0, 6), sr(-0.06, 0.06), sr(-0.06, 0.06), tr, h, tr));
  if (base === 0 && Math.abs(x) < CFG.HALF && Math.abs(z) < CFG.HALF) colAdd({ k: 'c', x, z, r: tr * 1.3, y0: 0, y1: h });
  const top = base + h, nb = 3 + Math.floor(cr / 2);
  for (let i = 0; i < nb; i++) {
    const a = sr(0, 6.28), r = sr(0, cr * 0.55), s = cr * sr(0.45, 0.7);
    INST.blobs.push({ m: mtx(x + Math.cos(a) * r, top + sr(-0.4, 1.2) * cr * 0.4, z + Math.sin(a) * r, sr(0, 6), 0, 0, s, s * 0.75, s), c: new THREE.Color().setHSL(sr(0.22, 0.3), sr(0.35, 0.5), sr(0.17, 0.27)) });
  }
  for (let i = 0; i < Q.leaves; i++) {
    const u = sr(-1, 1), th = sr(0, 6.28), rr = Math.sqrt(1 - u * u), R = cr * sr(0.75, 1.05);
    const px = x + Math.cos(th) * rr * R, py = top + u * R * 0.6 + cr * 0.15, pz = z + Math.sin(th) * rr * R, s = cr * sr(0.8, 1.2);
    INST.leaves.push({ m: mtx(px, py, pz, sr(0, 6.28), sr(-1.2, 1.2), sr(-0.6, 0.6), s, s, s), c: new THREE.Color().setHSL(sr(0.2, 0.3), sr(0.4, 0.6), sr(0.55, 0.85)) });
  }
  if (roots && base === 0) {
    for (let i = 0; i < 4; i++) {
      const a = sr(0, 6.28), L = sr(1.5, 3.5);
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, 0.4, z), new THREE.Vector3(x + Math.cos(a) * L * 0.4, 0.35, z + Math.sin(a) * L * 0.4), new THREE.Vector3(x + Math.cos(a + 0.3) * L, 0.05, z + Math.sin(a + 0.3) * L));
      PARTS.bark.push({ g: new THREE.TubeGeometry(curve, 6, tr * 0.45, 5), m: new THREE.Matrix4() });
    }
    INST.cracks.push(mtx(x + sr(-1, 1), 0.2, z + sr(-1, 1), sr(0, 6.28), 0, 0, sr(3, 5), 1, sr(2, 4)));
    for (let i = 0; i < 4; i++) addFern(x + sr(-1.6, 1.6), z + sr(-1.6, 1.6), sr(0.7, 1.3));
  }
}
function addFern(x, z, s, y = 0) { if (INST.ferns.length < Q.ferns) INST.ferns.push(mtx(x, y, z, sr(0, 6.28), 0, 0, s, s, s)); }
function addGrass(x, z, s, y = 0) { if (INST.grass.length < Q.grass) INST.grass.push(mtx(x, y, z, sr(0, 6.28), 0, 0, s * sr(0.8, 1.3), s, s * sr(0.8, 1.3))); }
function addPatch(x, z, r) {
  WORLD.patches.push({ x, z, r });
  const n = Math.min(Math.floor(r * r * 2.2), 260);
  for (let i = 0; i < n; i++) { const a = sr(0, 6.28), d = Math.sqrt(srng()) * r; addGrass(x + Math.cos(a) * d, z + Math.sin(a) * d, sr(0.9, 1.5) * (1 - d / r * 0.4)); }
  for (let i = 0; i < n / 8; i++) { const a = sr(0, 6.28), d = Math.sqrt(srng()) * r; addFern(x + Math.cos(a) * d, z + Math.sin(a) * d, sr(0.9, 1.6)); }
}
// Autos: una geometría fusionada instanciada con color por auto
let carMesh = null;
function buildCars() {
  const H = CFG.HALF, cols = [0x7a3a26, 0x4a5a5a, 0x8a7a4a, 0x3d4a3a, 0x5a4a5e, 0x9a6a3a, 0x4e5560, 0x6e6e64, 0x2f3f4f, 0x8a2e24];
  const place = (x, z, ang, y = 0) => {
    if (d2(x, z, START.x, START.z) < 30) return;
    if (WORLD.cars.some(c => d2(c.x, c.z, x, z) < 30 && Math.abs(c.y - y) < 2)) return;
    if (y === 0 && rampAt(x, z, 4)) return;          // no tapar la subida a la autopista
    if (blocked(x, z, 1.2, y)) return;
    const car = { x, z, y, ang, looted: false, color: new THREE.Color(pick(cols)) };
    car.col = colAdd({ k: 'o', x, z, ang, hl: 2.15, hw: 0.95, y0: y, y1: y + 1.5 });
    WORLD.cars.push(car);
  };
  for (const x of AVE_X) for (let z = -H + 8; z < H - 8; z += sr(8, 20)) {
    if (STR_Z.some(s => Math.abs(z - s) < CORR + 2) || srng() > 0.6) continue;
    const lane = srng() < 0.5 ? -3.5 : 3.5, crash = srng() < 0.15 ? sr(-0.9, 0.9) : sr(-0.15, 0.15);
    place(x + lane, z, Math.PI / 2 + crash + (lane > 0 ? 0 : Math.PI));
  }
  for (const z of STR_Z) for (let x = -H + 8; x < H - 8; x += sr(8, 20)) {
    if (AVE_X.some(s => Math.abs(x - s) < CORR + 2) || srng() > 0.55) continue;
    const lane = srng() < 0.5 ? -3.5 : 3.5, crash = srng() < 0.15 ? sr(-0.9, 0.9) : sr(-0.15, 0.15);
    place(x, z + lane, crash + (lane > 0 ? Math.PI : 0));
  }
  for (const c of WORLD.deckCarSpots) place(c.x, c.z, c.ang, c.y);
  // modelo: carrocería, cabina, vidrios oscuros y ruedas
  const parts = [], dark = new THREE.Color(0.07, 0.08, 0.08), glass = new THREE.Color(0.12, 0.15, 0.16), body = WHITE;
  parts.push({ g: BOX, m: mtx(0, 0.62, 0, 0, 0, 0, 4.3, 0.62, 1.85), c: body });
  parts.push({ g: BOX, m: mtx(-0.25, 1.2, 0, 0, 0, 0, 2.2, 0.55, 1.65), c: body });
  parts.push({ g: BOX, m: mtx(-0.25, 1.17, 0, 0, 0, 0, 2.24, 0.45, 1.69), c: glass });
  parts.push({ g: BOX, m: mtx(0.95, 1.08, 0, 0, 0, -0.5, 0.5, 0.42, 1.6), c: glass });
  parts.push({ g: BOX, m: mtx(1.6, 0.92, 0, 0, 0, 0.08, 1.1, 0.08, 1.78), c: body });
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10); wheel.rotateX(Math.PI / 2);
  for (const [wx, wz] of [[1.35, 0.85], [-1.35, 0.85], [1.35, -0.85], [-1.35, -0.85]]) parts.push({ g: wheel, m: mtx(wx, 0.3, wz, 0, 0, 0, 1, 0.82, 1), c: dark });
  const geo = mergeParts(parts);
  // UV de óxido por caras
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.25 + p.getZ(i) * 0.2, p.getY(i) * 0.4 + p.getZ(i) * 0.15);
  CAR_GEO = geo;
  carMesh = new THREE.InstancedMesh(geo, MAT.car, WORLD.cars.length);
  WORLD.cars.forEach((c, i) => { carMesh.setMatrixAt(i, mtx(c.x, c.y, c.z, c.ang, 0, sr(-0.03, 0.03))); carMesh.setColorAt(i, c.color); c.i = i; });
  carMesh.castShadow = true; carMesh.receiveShadow = true; carMesh.frustumCulled = false; scene.add(carMesh);
}
function instanced(geo, mat, list, opts = {}) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((it, i) => { if (it.m) { m.setMatrixAt(i, it.m); if (it.c) m.setColorAt(i, it.c); } else m.setMatrixAt(i, it); });
  m.castShadow = !!opts.cast; m.receiveShadow = opts.receive !== false; m.frustumCulled = false; scene.add(m); return m;
}
let harvestMesh = null;
function buildInstances() {
  const trunk = new THREE.CylinderGeometry(0.7, 1, 1, 7); trunk.translate(0, 0.5, 0);
  instanced(trunk, MAT.bark, INST.trunks, { cast: true });
  const blob = new THREE.IcosahedronGeometry(1, IS_TOUCH ? 0 : 1);
  const bp = blob.attributes.position;
  for (let i = 0; i < bp.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(bp, i); const k = 1 + (hash2(Math.round(v.x * 50), Math.round(v.y * 50 + v.z * 30), 5) - 0.5) * 0.35; bp.setXYZ(i, v.x * k, v.y * k, v.z * k); }
  blob.computeVertexNormals();
  instanced(blob, MAT.blob, INST.blobs, { cast: true });
  instanced(new THREE.PlaneGeometry(1, 1), MAT.leaves, INST.leaves, { cast: Q.shadowLeaves });
  // helecho: frondas inclinadas alrededor del centro
  const fp = [];
  for (let i = 0; i < 7; i++) { const g = new THREE.PlaneGeometry(0.45, 1); g.translate(0, 0.5, 0); fp.push({ g, m: mtx(0, 0, 0, i / 7 * Math.PI * 2 + sr(0, 0.4), sr(0.7, 1.1), 0) }); }
  const fernGeo = mergeParts(fp);
  instanced(fernGeo, MAT.fern, INST.ferns);
  const gp = [];
  for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0); gp.push({ g, m: mtx(0, 0, 0, i / 3 * Math.PI) }); }
  instanced(mergeParts(gp), MAT.grass, INST.grass);
  const vine = new THREE.PlaneGeometry(1, 1); vine.translate(0, -0.5, 0);
  instanced(vine, MAT.vine, INST.vines);
  instanced(new THREE.DodecahedronGeometry(1, 0), MAT.rubble, INST.rubble, { cast: true });
  const crack = new THREE.PlaneGeometry(1, 1); crack.rotateX(-Math.PI / 2); crack.translate(0, -0.15, 0);
  instanced(crack, MAT.crack, INST.cracks, { receive: true });
  // plantas de fibra recolectables (más claras)
  const hm = MAT.fern.clone(); hm.color = new THREE.Color(1.25, 1.35, 0.85); addWind(hm, 0.07, 0);
  harvestMesh = new THREE.InstancedMesh(fernGeo, hm, WORLD.plants.length);
  WORLD.plants.forEach((p, i) => { harvestMesh.setMatrixAt(i, mtx(p.x, 0, p.z, sr(0, 6), 0, 0, 1.8, 1.5, 1.8)); p.i = i; });
  harvestMesh.frustumCulled = false; scene.add(harvestMesh);
}
// Rayos de sol entre edificios (planos aditivos orientados a cámara sobre su eje)
function buildBeams() {
  const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0);
  for (let i = 0; i < 26; i++) {
    const onAve = srng() < 0.6, x = onAve ? pickS(AVE_X) + sr(-8, 8) : sr(-120, 120), z = onAve ? sr(-120, 120) : pickS(STR_Z) + sr(-8, 8);
    const m = new THREE.Mesh(g, MAT.beam); m.scale.set(sr(2.5, 6), sr(40, 70), 1); m.position.set(x, 0, z); m.renderOrder = 2;
    scene.add(m); WORLD.beams.push(m);
  }
}

// =====================================================================
// 8. BOTÍN Y RECURSOS
// =====================================================================
const LOOT_GEO = {}, LOOT_MAT = {};
function buildLootAssets() {
  LOOT_GEO.box = new THREE.BoxGeometry(0.5, 0.3, 0.32);
  LOOT_GEO.ring = new THREE.RingGeometry(0.42, 0.52, 24); LOOT_GEO.ring.rotateX(-Math.PI / 2);
  LOOT_MAT.ammo = new THREE.MeshStandardMaterial({ color: 0x4b5232, roughness: 0.7 });
  LOOT_MAT.bandage = new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.7 });
  LOOT_MAT.scrap = new THREE.MeshStandardMaterial({ color: 0x8d8d86, roughness: 0.5, metalness: 0.7 });
  LOOT_MAT.battery = new THREE.MeshStandardMaterial({ color: 0x2d6f8a, roughness: 0.5, metalness: 0.3 });
  LOOT_MAT.grenade = new THREE.MeshStandardMaterial({ color: 0x4a5a2e, roughness: 0.5, metalness: 0.4 });
  LOOT_MAT.fiber = new THREE.MeshStandardMaterial({ color: 0x7fae4a, roughness: 0.9 });
  LOOT_MAT.ring = new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false });
}
function spawnPickup(x, z, type, y = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  const body = new THREE.Mesh(LOOT_GEO.box, LOOT_MAT[type]); body.position.y = 0.3; body.castShadow = true; g.add(body);
  if (type === 'bandage') { const cr = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.31, 0.2), new THREE.MeshBasicMaterial({ color: 0xc0392b })); cr.position.y = 0.3; g.add(cr); }
  const ring = new THREE.Mesh(LOOT_GEO.ring, LOOT_MAT.ring); ring.position.y = 0.05; g.add(ring);
  scene.add(g);
  WORLD.pickups.push({ x, z, y, type, g, body, ring, ph: rand(6) });
}
function seedLoot() {
  for (const p of WORLD.pickups) scene.remove(p.g);
  WORLD.pickups.length = 0;
  const types = ['ammo', 'ammo', 'ammo', 'scrap', 'scrap', 'fiber', 'bandage', 'bandage', 'battery', 'grenade'];
  let tries = 0;
  while (WORLD.pickups.length < 46 && tries++ < 3000) {
    const x = rand(-120, 120), z = rand(-120, 120);
    if (blocked(x, z, 0.8) || WORLD.pickups.some(p => d2(p.x, p.z, x, z) < 400)) continue;
    spawnPickup(x, z, pick(types));
  }
  // los interiores y la autopista guardan mejor botín: vale la pena el riesgo
  const good = ['ammo', 'ammo', 'bandage', 'battery', 'scrap', 'ammo', 'bandage', 'grenade'];
  for (const it of WORLD.interiors) for (const [x, z] of it.loot) if (Math.random() < 0.8) spawnPickup(x, z, pick(good));
  for (const l of WORLD.deckLoot) spawnPickup(l.x, l.z, pick(good), l.y);
  spawnPickup(START.x - 1.5, START.z - 9, 'ammo');
  spawnPickup(START.x + 2.5, START.z - 16, 'bandage');
}

// =====================================================================
// 9. JUGADOR: modelo, movimiento y cámara
// =====================================================================
function capsule(r, len, mat) { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat); m.castShadow = true; return m; }
function boxM(w, h, d, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; return m; }
function makeSurvivor() {
  const S = (c, r = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const jacket = S(0x55573c), pants = S(0x3a3b2c), boots = S(0x2a2018), pack = S(0x6b5636), roll = S(0x445236), skin = S(0xb58a6a, 0.7), hair = S(0x2a1e14, 0.9), gun = S(0x1c1d1b, 0.5), wood = S(0x4a3a28, 0.7), strap = S(0x2e2a1e);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const legs = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.11, 0.9, 0); body.add(pivot);
    const leg = capsule(0.085, 0.62, pants); leg.position.y = -0.42; pivot.add(leg);
    const boot = boxM(0.13, 0.12, 0.27, boots, 0, -0.84, -0.04); pivot.add(boot);
    legs.push(pivot);
  }
  body.add(boxM(0.32, 0.2, 0.2, pants, 0, 0.92, 0));
  const torso = new THREE.Group(); torso.position.y = 0.98; body.add(torso);
  const chest = capsule(0.19, 0.3, jacket); chest.scale.set(1.15, 1, 0.8); chest.position.y = 0.3; torso.add(chest);
  torso.add(boxM(0.4, 0.3, 0.27, S(0x4a4a32), 0, 0.3, 0));
  for (const s of [-1, 1]) torso.add(boxM(0.1, 0.1, 0.06, S(0x5e5a3e), s * 0.1, 0.25, -0.16));
  // mochila (lo más visible desde atrás)
  const packBody = capsule(0.17, 0.26, pack); packBody.scale.set(1.2, 1, 0.75); packBody.position.set(0, 0.28, 0.24); torso.add(packBody);
  torso.add(boxM(0.36, 0.1, 0.24, S(0x5a4830), 0, 0.5, 0.25));
  torso.add(boxM(0.28, 0.2, 0.08, S(0x5c4a2e), 0, 0.2, 0.38));
  torso.add(boxM(0.09, 0.22, 0.14, pack, -0.24, 0.2, 0.24)); torso.add(boxM(0.09, 0.22, 0.14, pack, 0.24, 0.2, 0.24));
  const bed = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.46, 12), roll); bed.rotation.z = Math.PI / 2; bed.position.set(0, 0.0, 0.26); bed.castShadow = true; torso.add(bed);
  torso.add(boxM(0.47, 0.03, 0.17, strap, 0, 0.0, 0.26));
  torso.add(boxM(0.05, 0.5, 0.03, strap, -0.12, 0.38, 0.37)); torso.add(boxM(0.05, 0.5, 0.03, strap, 0.12, 0.38, 0.37));
  torso.add(boxM(0.34, 0.05, 0.03, strap, 0, 0.12, 0.37));
  // cabeza
  const head = new THREE.Group(); head.position.y = 0.72; torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skin); skull.castShadow = true; head.add(skull);
  const hr = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 12), hair); hr.scale.set(1, 0.85, 1.05); hr.position.set(0, 0.03, 0.02); head.add(hr);
  head.add(boxM(0.05, 0.08, 0.06, skin, 0, -0.13, 0));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), S(0x3c4230)); cap.position.y = 0.02; cap.castShadow = true; head.add(cap);
  head.add(boxM(0.2, 0.02, 0.12, S(0x3c4230), 0, 0.03, -0.14));
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.04, 6, 14), S(0x6a5a44)); scarf.rotation.x = Math.PI / 2; scarf.position.y = -0.15; head.add(scarf);
  // brazos y rifle
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.25, 0.52, -0.02); torso.add(pivot);
    const arm = capsule(0.065, 0.42, jacket); arm.position.y = -0.27; pivot.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin); hand.position.y = -0.53; pivot.add(hand);
    arms.push(pivot);
  }
  const rifle = new THREE.Group(); rifle.position.set(0.1, 0.36, -0.28); torso.add(rifle);
  rifle.add(boxM(0.06, 0.1, 0.55, gun, 0, 0, 0));
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8), gun); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.48); rifle.add(barrel);
  rifle.add(boxM(0.05, 0.11, 0.28, wood, 0, -0.03, 0.38));
  rifle.add(boxM(0.04, 0.16, 0.08, gun, 0, -0.12, -0.05));
  rifle.add(boxM(0.06, 0.06, 0.24, wood, 0, -0.02, -0.25));
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.2, 10), gun); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.08, -0.04); rifle.add(scope);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, -0.72); rifle.add(muzzle);
  scene.add(root);
  return { root, body, legs, arms, torso, rifle, muzzle, head };
}

const P = {
  x: START.x, z: START.z, y: 0, vy: 0, indoor: null, onDeck: false, r: CFG.PLAYER.r, yaw: 0, hp: 100, stamina: 100, battery: 100,
  mag: 10, reserve: 30, scrap: 2, fiber: 2, bandages: 1, decoys: 1, grenades: 2, gAim: false, gT: 0,
  light: true, crouch: false, aim: false, running: false, exhausted: false, moving: false, inGrass: false, vis: 1,
  reloadT: 0, fireT: 0, meleeT: 0, swingT: 0, healT: 0, stDelay: 0, stepT: 0, phase: 0, recoil: 0, lastShot: 0,
  interact: null, interactT: 0, alive: true, model: null, veh: null, useWas: false,
};
const CAM = { yaw: 0, pitch: 0.12, dist: 3.4, fov: 62 };

function resetPlayer() {
  Object.assign(P, { x: START.x, z: START.z, y: 0, vy: 0, yaw: 0, hp: 100, stamina: 100, battery: 100, mag: 10, reserve: 30, scrap: 2, fiber: 2, bandages: 1, decoys: 1, grenades: 2, gAim: false, gT: 0,
    light: true, crouch: false, aim: false, running: false, exhausted: false, reloadT: 0, fireT: 0, meleeT: 0, swingT: 0, healT: 0, interact: null, interactT: 0, alive: true, lastShot: -10 });
  CAM.yaw = 0; CAM.pitch = 0.12;
  P.model.root.rotation.set(0, 0, 0);
}
const fwd = yaw => [-Math.sin(yaw), -Math.cos(yaw)];

function updatePlayer(dt) {
  const C = CFG.PLAYER;
  if (P.veh) {   // manejando: sin caminar ni disparar
    const press = input.use && !P.useWas; P.useWas = input.use;
    P.aim = false; P.crouch = false;
    updateDriving(dt);
    if (!P.veh) return;
    if (press) { leaveVehicle(false); if (!P.veh) return; }
    P.stDelay -= dt; if (P.stDelay <= 0) P.stamina = Math.min(C.stamina, P.stamina + 22 * dt);
    if (P.exhausted && P.stamina > 30) P.exhausted = false;
    if (P.healT > 0) { P.healT -= dt; if (P.healT <= 0) { P.hp = Math.min(C.hp, P.hp + 35); toast('+35 salud', '#9fd36a'); Sfx.play('heal'); } }
    P.indoor = interiorAt(P.x, P.z, P.y); P.onDeck = P.y > 4; P.inGrass = false;
    P.vis = 1.3; P.interact = null; P.interactT = 0;
    for (let i = WORLD.pickups.length - 1; i >= 0; i--) {
      const it = WORLD.pickups[i];
      if (d2(it.x, it.z, P.x, P.z) < 6 && Math.abs((it.y || 0) - P.y) < 1.5) { applyPickup(it.type); scene.remove(it.g); WORLD.pickups.splice(i, 1); }
    }
    return;
  }
  P.useWas = input.use;
  // dirección relativa a la cámara
  let ix = input.mx, iz = input.mz;
  const mag = Math.min(1, Math.hypot(ix, iz));
  const [fx, fz] = fwd(CAM.yaw), rx = Math.cos(CAM.yaw), rz = -Math.sin(CAM.yaw);
  let mx = rx * ix + fx * -iz, mz = rz * ix + fz * -iz;
  const ml = Math.hypot(mx, mz); if (ml > 0) { mx /= ml; mz /= ml; }
  P.moving = mag > 0.12;
  P.running = P.moving && (input.run || input.joyRun) && !P.exhausted && P.healT <= 0 && !P.aim;
  if (P.running && P.crouch) P.crouch = false;
  let spd = P.running ? C.run : P.crouch ? C.crouch : C.walk * Math.max(0.35, mag);
  if (P.aim) spd *= 0.6;
  if (P.healT > 0) spd *= 0.45;
  if (P.moving) moveBody(P, mx * spd * dt, mz * spd * dt);
  // gravedad, rampas y caídas
  const impact = applyGravity(P, dt);
  if (impact > 11) {
    const dmg = Math.round((impact - 11) * 6);
    P.hp -= dmg; G.hurt = 0.8; G.shake = Math.max(G.shake, 2); Sfx.play('hurt');
    toast(`Caída: -${dmg} salud`, '#ff8a6a');
    makeNoise(P.x, P.z, 10, 'step', P.y);
    if (P.hp <= 0) { P.hp = 0; P.alive = false; G.state = 'over'; G.overT = 0; input.fire = false; P.aim = false; }
  } else if (impact > 4) Sfx.play('melee', 0.5);
  // zonas: autopista e interiores (avisos la primera vez)
  P.indoor = interiorAt(P.x, P.z, P.y);
  P.onDeck = P.y > 4;
  if (P.onDeck && !G.flags.deck) { G.flags.deck = true; toast('Estás en la autopista: ves toda la avenida. Ellos solo suben por la rampa.', '#e8b04a'); }
  if (P.indoor && !G.flags.indoor) { G.flags.indoor = true; toast('Interior: oscuro y con botín. Cuidado con los nidos.', '#e8b04a'); }
  if (P.running) { P.stamina -= 13 * dt; P.stDelay = 0.8; if (P.stamina <= 0) { P.stamina = 0; P.exhausted = true; toast('Sin aliento…', '#e8b04a'); } }
  P.stDelay -= dt; if (P.stDelay <= 0) P.stamina = Math.min(C.stamina, P.stamina + 16 * dt);
  if (P.exhausted && P.stamina > 30) P.exhausted = false;
  if (P.moving) P.phase += dt * spd * 2.4;

  // orientación: apunta con la cámara al disparar/apuntar; si no, mira hacia donde camina
  const combat = P.aim || G.time - P.lastShot < 1.2 || input.fire;
  const target = combat ? CAM.yaw : (P.moving ? Math.atan2(-mx, -mz) : P.yaw);
  P.yaw += angDiff(P.yaw, target) * Math.min(1, dt * (combat ? 18 : 10));

  // sigilo
  P.inGrass = P.y < 0.5 && WORLD.patches.some(p => d2(p.x, p.z, P.x, P.z) < p.r * p.r);
  let vis = 1;
  if (P.crouch) vis *= 0.55;
  if (P.inGrass) vis *= P.crouch ? 0.45 : 0.72;
  if (P.running) vis *= 1.25;
  if (P.indoor && !P.light) vis *= 0.7;   // la penumbra interior te oculta
  if (P.light && G.dark > 0.3) vis *= 1.45;
  P.vis = vis;

  P.stepT -= dt;
  if (P.moving && P.stepT <= 0) { P.stepT = 0.4; const r = P.running ? 14 : P.crouch ? 0 : 5; if (r) makeNoise(P.x, P.z, r, 'step', P.y); }

  // armas
  P.fireT -= dt; P.meleeT -= dt; P.swingT -= dt; P.recoil = Math.max(0, P.recoil - dt * 6);
  if (P.reloadT > 0) { P.reloadT -= dt; if (P.reloadT <= 0) { const n = Math.min(CFG.RIFLE.mag - P.mag, P.reserve); P.mag += n; P.reserve -= n; } }
  if (P.healT > 0) { P.healT -= dt; if (P.healT <= 0) { P.hp = Math.min(C.hp, P.hp + 35); toast('+35 salud', '#9fd36a'); Sfx.play('heal'); } }
  if (input.fire && P.fireT <= 0 && P.reloadT <= 0 && P.healT <= 0) fire();

  // linterna
  if (P.light && G.dark > 0.25) {
    P.battery -= 0.5 * dt;
    if (P.battery <= 0) {
      P.battery = 0; P.light = false;
      if (autoCraft(2)) { P.light = true; toast('Batería agotada: pusiste una nueva (3 chatarra + 1 fibra)', '#7fb6e0'); }
      else { toast('La linterna se apagó. Junta 3 chatarra + 1 fibra o busca baterías azules.', '#7fb6e0'); pulse('bBag'); }
    }
  }

  // interacción (mantener)
  const tgt = findInteractable();
  if (!tgt || !P.interact || tgt.obj !== P.interact.obj) { P.interact = tgt; P.interactT = 0; }
  if (P.interact && input.use && P.healT <= 0) {
    if (P.interactT === 0) { Sfx.play('search'); if (P.interact.kind === 'car') makeNoise(P.x, P.z, 9, 'step', P.y); }
    P.interactT += dt;
    if (P.interactT >= P.interact.time) { completeInteract(P.interact); P.interact = null; P.interactT = 0; }
  } else P.interactT = 0;

  // recoger del suelo
  for (let i = WORLD.pickups.length - 1; i >= 0; i--) {
    const it = WORLD.pickups[i];
    if (d2(it.x, it.z, P.x, P.z) < 1.4 && Math.abs((it.y || 0) - P.y) < 1.3) { applyPickup(it.type); scene.remove(it.g); WORLD.pickups.splice(i, 1); }
  }
}

function animatePlayer(dt) {
  const m = P.model, t = P.phase, mv = P.moving ? 1 : 0;
  if (P.veh) {   // sentado en la moto (en el auto va adentro)
    const v = P.veh, [fx, fz] = fwd(v.yaw);
    m.root.position.set(v.x - fx * 0.15, v.y + 0.02 + Math.sin(v.pitch) * 0.1, v.z - fz * 0.15);
    m.root.rotation.set(v.pitch, v.yaw, clamp(-v.steer * Math.abs(v.speed) * 0.035, -0.45, 0.45), 'YXZ');
    m.body.position.y = 0;
    m.legs[0].rotation.x = 1.25; m.legs[1].rotation.x = 1.25; m.legs[0].rotation.z = -0.25; m.legs[1].rotation.z = 0.25;
    m.torso.rotation.x = -0.4 - Math.abs(v.speed) / v.C.max * 0.15;
    m.arms[0].rotation.set(1.25, 0, -0.35); m.arms[1].rotation.set(1.25, 0, 0.35);
    m.rifle.rotation.set(-1.2, 0, 0.25); m.rifle.position.x = 0.2;
    m.head.rotation.x = 0.35;
    return;
  }
  m.legs[0].rotation.z = 0; m.legs[1].rotation.z = 0; m.root.rotation.x = 0;
  m.root.position.set(P.x, P.y, P.z);
  m.root.rotation.y = P.yaw;
  const sw = Math.sin(t) * (P.running ? 0.75 : 0.5) * mv;
  m.legs[0].rotation.x = sw; m.legs[1].rotation.x = -sw;
  const crouch = P.crouch ? 1 : 0;
  m.body.position.y = lerp(m.body.position.y, -crouch * 0.28 + Math.abs(Math.cos(t)) * 0.04 * mv, Math.min(1, dt * 10));
  m.legs.forEach(l => { l.rotation.x += crouch * 0.5; });
  m.torso.rotation.x = lerp(m.torso.rotation.x, -(P.running ? 0.22 : 0.05) - crouch * 0.25, Math.min(1, dt * 8));
  const ready = P.aim || G.time - P.lastShot < 1.2 || input.fire;
  // rifle: en posición de tiro o en posición baja
  m.rifle.rotation.x = lerp(m.rifle.rotation.x, ready ? CAM.pitch * -0.8 : -0.75, Math.min(1, dt * 12));
  m.rifle.position.x = lerp(m.rifle.position.x, ready ? 0.1 : 0.2, Math.min(1, dt * 12));
  m.rifle.rotation.z = lerp(m.rifle.rotation.z, ready ? 0 : 0.25, Math.min(1, dt * 12));
  m.rifle.position.z = -0.28 + P.recoil * 0.08;
  m.arms[1].rotation.x = lerp(m.arms[1].rotation.x, ready ? 1.25 : 0.7, dt * 10); m.arms[1].rotation.z = 0.25;
  m.arms[0].rotation.x = lerp(m.arms[0].rotation.x, ready ? 1.45 : 0.95, dt * 10); m.arms[0].rotation.z = -0.55;
  if (P.swingT > 0) { m.arms[1].rotation.x = 1.8 - (P.swingT / 0.25) * 1.4; m.arms[1].rotation.y = -0.6; } else m.arms[1].rotation.y = 0;
  if (P.healT > 0) { m.arms[0].rotation.x = 0.9; m.arms[1].rotation.x = 0.9; }
  m.head.rotation.x = ready ? CAM.pitch * 0.5 : 0;
  if (!P.alive) { m.root.rotation.z = lerp(m.root.rotation.z, 1.45, dt * 3); m.root.position.y = P.y + 0.15; }
}

// Cámara en tercera persona sobre el hombro, con colisión contra los muros
const camPivot = new THREE.Vector3(), camWant = new THREE.Vector3(), lookDir = new THREE.Vector3(), camTarget = new THREE.Vector3();
function updateCamera(dt) {
  const aim = P.aim && P.alive, v = P.veh;
  if (v) {   // detrás del vehículo: se alinea solo si no estás mirando a otro lado
    if (G.time - (CAM.lookT || -10) > 1.1) {
      const want = v.speed < -1 ? v.yaw : v.yaw;
      CAM.yaw += angDiff(CAM.yaw, want) * Math.min(1, dt * (1.2 + Math.abs(v.speed) * 0.12));
      CAM.pitch = lerp(CAM.pitch, 0.2, Math.min(1, dt * 2));
    }
  }
  CAM.dist = lerp(CAM.dist, v ? v.C.cam + Math.abs(v.speed) * 0.05 : aim ? 1.25 : (P.alive ? 4.1 : 7), Math.min(1, dt * (v ? 3 : 8)));
  CAM.fov = lerp(CAM.fov, v ? 62 + Math.abs(v.speed) * 0.7 : aim ? 26 : 62, Math.min(1, dt * 8));
  if (Math.abs(camera.fov - CAM.fov) > 0.05) { camera.fov = CAM.fov; camera.updateProjectionMatrix(); }
  const cp = Math.cos(CAM.pitch), sp = Math.sin(CAM.pitch);
  lookDir.set(-Math.sin(CAM.yaw) * cp, -sp, -Math.cos(CAM.yaw) * cp);
  const rx = Math.cos(CAM.yaw), rz = -Math.sin(CAM.yaw), side = aim ? 0.62 : 1.0;
  // el hombro no debe meterse dentro de una pared (interiores estrechos)
  let sh = v ? 0 : side; const py = v ? v.y + v.C.camH : P.y + (P.crouch ? 1.3 : 1.75) + P.model.body.position.y * 0.5;
  if (!v) for (let q = 0.1; q <= side; q += 0.1) if (solidAt(P.x + rx * (q + 0.25), py, P.z + rz * (q + 0.25))) { sh = Math.max(0, q - 0.15); break; }
  CAM.side = lerp(CAM.side || sh, sh, Math.min(1, dt * 10)); if (sh < CAM.side) CAM.side = sh;
  camPivot.set(P.x + rx * CAM.side, py, P.z + rz * CAM.side);
  // retrocede hasta chocar con algo sólido
  let d = CAM.dist;
  for (let s = 0.3; s <= CAM.dist; s += 0.25) {
    const x = camPivot.x - lookDir.x * s, y = camPivot.y - lookDir.y * s + 0.25 * (s / CAM.dist), z = camPivot.z - lookDir.z * s;
    if (solidAt(x, y, z) || y < 0.25) { d = Math.max(0.35, s - 0.3); break; }
  }
  camWant.set(camPivot.x - lookDir.x * d, camPivot.y - lookDir.y * d + 0.25 * (d / CAM.dist), camPivot.z - lookDir.z * d);
  camera.position.copy(camWant);
  if (G.shake > 0.001) camera.position.add(new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(G.shake * 0.05));
  camTarget.copy(camera.position).addScaledVector(lookDir, 10);
  camera.lookAt(camTarget);
  sky.position.copy(camera.position);
}

// =====================================================================
// 10. COMBATE: rifle, cuchillo, señuelo, ruido
// =====================================================================
const RAY = new THREE.Raycaster();
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), muzzleW = new THREE.Vector3();
function fire() {
  if (P.veh) return;
  if (P.mag <= 0) { Sfx.play('empty'); P.fireT = 0.3; if (P.reserve > 0) startReload(); return; }
  P.mag--; P.fireT = CFG.RIFLE.delay; P.lastShot = G.time; P.recoil = 1;
  P.yaw = CAM.yaw;   // dispara hacia donde mira la cámara
  P.model.root.rotation.y = P.yaw; P.model.root.updateMatrixWorld(true);
  P.model.muzzle.getWorldPosition(muzzleW);
  // rayo desde el centro de la pantalla
  const spread = (P.aim ? 0.0015 : 0.014) * (P.moving ? 1.8 : 1);
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  dir.x += rand(-spread, spread); dir.y += rand(-spread, spread); dir.z += rand(-spread, spread); dir.normalize();
  // distancia al primer sólido
  let wallD = CFG.RIFLE.range;
  for (let s = 0.5; s < CFG.RIFLE.range; s += 0.4) { if (solidAt(camera.position.x + dir.x * s, camera.position.y + dir.y * s, camera.position.z + dir.z * s)) { wallD = s; break; } }
  // enemigos (con ayuda de apuntado en táctil)
  let hit = null, hitD = wallD, head = false;
  const perpTo = (e, h) => { tmpV.set(e.x, e.y + h, e.z).sub(camera.position); const along = tmpV.dot(dir); return [along, tmpV.addScaledVector(dir, -along).length()]; };
  for (const e of enemies) {
    if (e.dead) continue;
    const sc = e.brute ? 1.32 : 1;
    const [along, perp] = perpTo(e, 1.05 * sc); if (along < 0.5 || along > hitD) continue;
    const [, hp] = perpTo(e, 1.52 * sc);
    const assist = IS_TOUCH ? along * 0.05 : along * 0.012;
    if (hp < 0.2 * sc + along * 0.004) { hit = e; hitD = along; head = true; }          // cabeza
    else if (perp < (e.brute ? 0.6 : 0.46) + assist) { hit = e; hitD = along; head = false; }
  }
  const end = camera.position.clone().addScaledVector(dir, hitD);
  tracer(muzzleW, end);
  muzzleFlash(muzzleW);
  if (hit) { damageEnemy(hit, CFG.RIFLE.dmg * (head ? CFG.RIFLE.head : 1), Math.atan2(hit.x - P.x, hit.z - P.z)); hitMarker(head); }
  else if (hitD < CFG.RIFLE.range - 1) impact(end);
  G.shake = Math.max(G.shake, 0.6);
  CAM.pitch -= 0.012;
  makeNoise(P.x, P.z, CFG.RIFLE.noise, 'shot', P.y);
  Sfx.play('shot');
}
function startReload() {
  if (P.veh || P.reloadT > 0 || P.mag >= CFG.RIFLE.mag || P.healT > 0) return;
  if (P.reserve <= 0) { toast('Sin munición. Fabrica balas con chatarra.', '#ff8a6a'); return; }
  P.reloadT = CFG.RIFLE.reload; Sfx.play('reload'); makeNoise(P.x, P.z, 5, 'step', P.y);
}
function startHeal() {
  if (P.healT > 0) return;
  if (P.hp >= CFG.PLAYER.hp) { toast('Salud completa'); return; }
  if (P.bandages <= 0) {
    if (autoCraft(0)) toast('Fabricaste un vendaje con 3 fibra', '#9fd36a');
    else { toast('Sin vendajes. Necesitas 3 fibra: recolecta las plantas altas (mantén ✋ junto a ellas).', '#ff8a6a'); pulse('bBag'); Sfx.play('empty'); return; }
  }
  P.bandages--; P.healT = 1.6; P.reloadT = 0; toast('Vendándote…', '#9fd36a');
}
function melee() {
  if (P.veh || G.state !== 'play' || P.meleeT > 0 || P.healT > 0 || !P.alive) return;
  if (P.stamina < CFG.MELEE.cost) { toast('Demasiado cansado', '#e8b04a'); return; }
  P.meleeT = CFG.MELEE.delay; P.swingT = 0.25; P.stamina -= CFG.MELEE.cost; P.stDelay = 0.8;
  P.yaw = CAM.yaw; Sfx.play('melee');
  for (const e of enemies) {
    const d = dst(P.x, P.z, e.x, e.z); if (d > CFG.MELEE.range + e.r || Math.abs(e.y - P.y) > 1.2) continue;
    const a = Math.atan2(-(e.x - P.x), -(e.z - P.z));
    if (Math.abs(angDiff(P.yaw, a)) > 1.0 && d > 0.9) continue;
    if (e.state !== 'chase' && e.alert < 0.9) { damageEnemy(e, 999, 0, true); toast('Eliminación silenciosa', '#efe9d8'); }
    else damageEnemy(e, CFG.MELEE.dmg, 0);
    hitMarker();
  }
  makeNoise(P.x, P.z, 5, 'step', P.y);
}
const decoys = [];
let bottleGeo = null, bottleMat = null;
function throwDecoy() {
  if (P.decoys <= 0) { toast('Sin señuelos. Fabrica uno.', '#ff8a6a'); return; }
  P.decoys--;
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  let land = 16;
  for (let s = 1; s < 22; s += 0.5) if (solidAt(P.x + dir.x * s, P.y + 1.5, P.z + dir.z * s)) { land = s - 1; break; }
  const tx = P.x + dir.x * land, tz = P.z + dir.z * land;
  if (!bottleGeo) { bottleGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.25, 8); bottleMat = new THREE.MeshStandardMaterial({ color: 0x3d5a2a, roughness: 0.2, metalness: 0.1 }); }
  const m = new THREE.Mesh(bottleGeo, bottleMat); scene.add(m);
  decoys.push({ m, sx: P.x, sz: P.z, sy: P.y + 1.5, tx, tz, ty: surfaceAt(tx, tz, P.y + 0.5), t: 0, dur: 0.35 + land / 22 });
}
function updateDecoys(dt) {
  for (let i = decoys.length - 1; i >= 0; i--) {
    const d = decoys[i]; d.t += dt; const k = Math.min(1, d.t / d.dur);
    d.m.position.set(lerp(d.sx, d.tx, k), lerp(d.sy, d.ty + 0.1, k) + Math.sin(Math.PI * k) * 3, lerp(d.sz, d.tz, k)); d.m.rotation.x += dt * 14;
    if (k >= 1) {
      scene.remove(d.m); decoys.splice(i, 1);
      makeNoise(d.tx, d.tz, 30, 'decoy', d.ty); Sfx.play('glass', volAt(d.tx, d.tz) + 0.25);
      for (let j = 0; j < 14; j++) puff(d.tx, 0.1, d.tz, rand(-2, 2), rand(1, 3), rand(-2, 2), 0x8fc07a, 0.8, 0.08);
    }
  }
}
// --- GRANADAS: se mantiene el botón para ver la trayectoria y se suelta para lanzar ---
const grenades = [], blasts = [];
let gGeo = null, gMat = null, arcLine = null, arcRing = null, boomLight = null;
const ARC_N = 48;
function grenadeLaunch() {   // posición y velocidad iniciales según la cámara
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const rx = Math.cos(CAM.yaw), rz = -Math.sin(CAM.yaw);
  const p = new THREE.Vector3(P.x + rx * 0.3, P.y + 1.7, P.z + rz * 0.3);
  const v = dir.multiplyScalar(CFG.GRENADE.speed); v.y += 4.5;
  return [p, v];
}
// Integra un paso de la granada con rebotes contra el suelo, las losas y los muros
function grenadeStep(g, dt) {
  g.vy -= 18 * dt;
  let nx = g.x + g.vx * dt, ny = g.y + g.vy * dt, nz = g.z + g.vz * dt, bounced = false;
  const floor = surfaceAt(nx, nz, g.y);
  if (ny < floor + 0.06) { ny = floor + 0.06; if (g.vy < -1.5) bounced = true; g.vy = Math.abs(g.vy) < 1.5 ? 0 : -g.vy * 0.35; g.vx *= 0.62; g.vz *= 0.62; g.ground = true; }
  if (solidAt(nx, ny, g.z) && ny > floor + 0.1) { g.vx = -g.vx * 0.4; nx = g.x; bounced = true; }
  if (solidAt(g.x, ny, nz) && ny > floor + 0.1) { g.vz = -g.vz * 0.4; nz = g.z; bounced = true; }
  if (solidAt(nx, ny + 0.1, nz) && g.vy > 0) { g.vy = -g.vy * 0.3; ny = g.y; bounced = true; }
  g.x = nx; g.y = ny; g.z = nz;
  return bounced;
}
function startGrenadeAim() {
  if (P.veh || G.state !== 'play' || !P.alive || P.healT > 0) return;
  if (P.grenades <= 0) { toast('Sin granadas. Fabrica una (3 chatarra + 2 fibra).', '#ff8a6a'); return; }
  if (P.gT > 0) return;
  P.gAim = true;
}
function releaseGrenade() {
  if (!P.gAim) return;
  P.gAim = false; arcLine.visible = false; arcRing.visible = false;
  if (G.state !== 'play' || !P.alive || P.grenades <= 0) return;
  P.grenades--; P.gT = 0.7; P.swingT = 0.25; P.yaw = CAM.yaw;
  const [p, v] = grenadeLaunch();
  const m = new THREE.Mesh(gGeo, gMat); m.castShadow = true; scene.add(m);
  grenades.push({ m, x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, t: CFG.GRENADE.fuse, spin: rand(6, 12) });
  Sfx.play('melee', 0.6);
}
function buildGrenadeFx() {
  gGeo = new THREE.SphereGeometry(0.09, 10, 8);
  gMat = new THREE.MeshStandardMaterial({ color: 0x3d4a28, roughness: 0.6, metalness: 0.3 });
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_N * 3), 3));
  arcLine = new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0xffd36a, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }));
  arcLine.frustumCulled = false; arcLine.renderOrder = 11; arcLine.visible = false; scene.add(arcLine);
  const rg = new THREE.RingGeometry(CFG.GRENADE.radius * 0.92, CFG.GRENADE.radius, 40); rg.rotateX(-Math.PI / 2);
  arcRing = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xff7a3a, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16).rotateX(-Math.PI / 2), arcRing.material); arcRing.add(dot);
  arcRing.visible = false; arcRing.renderOrder = 11; scene.add(arcRing);
  boomLight = new THREE.PointLight(0xffa050, 0, 30, 1.6); scene.add(boomLight);
}
function updateGrenadeAim() {
  if (!P.gAim) return;
  const [p, v] = grenadeLaunch();
  const g = { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z }, pos = arcLine.geometry.attributes.position;
  let n = 0;
  for (let i = 0; i < ARC_N; i++) {
    pos.setXYZ(i, g.x, g.y, g.z); n = i + 1;
    let hit = false; for (let k = 0; k < 3; k++) if (grenadeStep(g, 1 / 45) || g.ground) hit = true;
    if (hit) { pos.setXYZ(Math.min(i + 1, ARC_N - 1), g.x, g.y, g.z); n = Math.min(i + 2, ARC_N); break; }
  }
  pos.needsUpdate = true; arcLine.geometry.setDrawRange(0, n); arcLine.computeLineDistances(); arcLine.visible = true;
  arcRing.position.set(g.x, surfaceAt(g.x, g.z, g.y) + 0.08, g.z); arcRing.visible = true;
}
function updateGrenades(dt) {
  P.gT -= dt;
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    for (let k = 0; k < 3; k++) if (grenadeStep(g, dt / 3) && Math.abs(g.vy) + Math.hypot(g.vx, g.vz) > 2) Sfx.play('clink', volAt(g.x, g.z));
    // si golpea a un infectado explota en el acto
    if (enemies.some(e => !e.dead && d2(e.x, e.z, g.x, g.z) < 0.8 && g.y > e.y && g.y < e.y + 2.2)) g.t = 0;
    g.t -= dt; g.m.position.set(g.x, g.y, g.z); g.m.rotation.x += dt * g.spin * Math.hypot(g.vx, g.vz) * 0.3;
    if (g.t <= 0) { scene.remove(g.m); grenades.splice(i, 1); explode(g.x, g.y, g.z); }
  }
  // efectos de las explosiones: bola de fuego, onda, humo y quemadura
  for (let i = blasts.length - 1; i >= 0; i--) {
    const b = blasts[i]; b.t += dt;
    const k = b.t / 0.45;
    if (b.fire) { b.fire.scale.setScalar(2 + k * 7); b.fire.material.opacity = Math.max(0, 1 - k); if (k >= 1) { scene.remove(b.fire); b.fire.material.dispose(); b.fire = null; } }
    if (b.wave) { b.wave.scale.setScalar(1 + b.t * 30); b.wave.material.opacity = Math.max(0, 0.6 - b.t * 2); if (b.t > 0.3) { scene.remove(b.wave); b.wave.material.dispose(); b.wave = null; } }
    for (const sm of b.smoke) { sm.s.position.y += dt * sm.vy; sm.s.position.x += dt * sm.vx; sm.s.position.z += dt * sm.vz; sm.s.scale.setScalar(sm.sc + b.t * 2.2); sm.s.material.opacity = Math.max(0, 0.55 * (1 - b.t / 4.5)); }
    if (b.scorch) b.scorch.material.opacity = 0.75 * Math.max(0, 1 - Math.max(0, b.t - 20) / 10);
    if (b.t > 30) { for (const sm of b.smoke) { scene.remove(sm.s); sm.s.material.dispose(); } if (b.scorch) { scene.remove(b.scorch); b.scorch.material.dispose(); } blasts.splice(i, 1); }
    else if (b.t > 4.6 && b.smoke.length) { for (const sm of b.smoke) { scene.remove(sm.s); sm.s.material.dispose(); } b.smoke = []; }
  }
  boomLight.intensity = Math.max(0, boomLight.intensity - dt * 900);
}
// ¿La onda llega al objetivo o la frena un muro?
function blastClear(x, y, z, tx, ty, tz) {
  const d = Math.hypot(tx - x, ty - y, tz - z), n = Math.ceil(d / 0.5);
  for (let i = 1; i < n; i++) { const t = i / n; if (solidAt(lerp(x, tx, t), lerp(y, ty, t) + 0.3, lerp(z, tz, t))) return false; }
  return true;
}
function explode(x, y, z) {
  const R = CFG.GRENADE.radius;
  let kills = 0;
  for (const e of enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - x, e.y + 1 - y, e.z - z); if (d > R) continue;
    const f = blastClear(x, y, z, e.x, e.y + 1, e.z) ? 1 : 0.3;
    const dmg = CFG.GRENADE.dmg * Math.pow(1 - d / R, 0.45) * f;
    const wasAlive = !e.dead;
    damageEnemy(e, dmg, 0, false, 2.5 * (1 - d / R));
    e.stunT = Math.max(e.stunT, 1.5 * (1 - d / R));
    if (wasAlive && e.dead) kills++;
  }
  const dp = Math.hypot(P.x - x, P.y + 1 - y, P.z - z);
  if (dp < R * 0.8 && P.alive && blastClear(x, y, z, P.x, P.y + 1, P.z)) {
    const dmg = Math.round(65 * (1 - dp / (R * 0.8)));
    if (dmg > 2) { toast(`¡Te alcanzó la explosión! -${dmg}`, '#ff8a6a'); hurtPlayer(dmg, x, z); }
  }
  if (kills >= 2) toast(`¡${kills} infectados de una vez!`, '#ffd36a');
  // efectos
  boomLight.position.set(x, y + 1, z); boomLight.intensity = 320;
  const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xffa24a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  fire.position.set(x, y + 0.8, z); scene.add(fire);
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe0b0, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }));
  wave.position.set(x, surfaceAt(x, z, y) + 0.1, z); scene.add(wave);
  const smoke = [];
  for (let i = 0; i < 9; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0x3a3632, transparent: true, depthWrite: false, opacity: 0.55 }));
    const sc = rand(1.5, 3); sp.scale.setScalar(sc); sp.position.set(x + rand(-1, 1), y + rand(0.3, 1.5), z + rand(-1, 1)); scene.add(sp);
    smoke.push({ s: sp, sc, vx: rand(-0.6, 0.6), vy: rand(0.6, 1.6), vz: rand(-0.6, 0.6) });
  }
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  scorch.position.set(x, surfaceAt(x, z, y) + 0.05, z); scene.add(scorch);
  blasts.push({ t: 0, fire, wave, smoke, scorch });
  for (let i = 0; i < 40; i++) spark(x, y + 0.3, z, rand(-9, 9), rand(2, 12), rand(-9, 9), rand(0.3, 0.8));
  for (let i = 0; i < 20; i++) puff(x, y + 0.2, z, rand(-5, 5), rand(1, 7), rand(-5, 5), 0x5a5048, 1.2, 0.12);
  const near = clamp(1 - dst(x, z, P.x, P.z) / 40, 0, 1);
  G.shake = Math.max(G.shake, 4 * near + 0.5);
  Sfx.play('boom', 0.35 + near * 0.65);
  makeNoise(x, z, CFG.GRENADE.noise, 'decoy', y);
}
// El ruido atrae a los enemigos
// =====================================================================
// 10b. VEHÍCULOS: autos y motos que se pueden manejar
// =====================================================================
const VEH = [];
const VCFG = {
  car:  { hl: 2.15, hw: 0.95, L: 2.7, max: 17, rev: 6, acc: 8.5, brake: 22, steer: 0.62, cam: 7.2, camH: 2.4, noise: 26, label: 'Manejar auto', name: 'AUTO' },
  bike: { hl: 1.0, hw: 0.4, L: 1.45, max: 20, rev: 3.5, acc: 11, brake: 24, steer: 0.55, cam: 5.4, camH: 2.0, noise: 20, label: 'Subir a la moto', name: 'MOTO' },
};
let CAR_GEO = null, headL = null;
function buildBikeModel(color) {
  const g = new THREE.Group(), S = (c, r = 0.6, m = 0.2) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const black = S(0x151515, 0.8, 0), metal = S(0x6a6a6a, 0.35, 0.8), paint = S(color, 0.45, 0.3);
  const wheelG = new THREE.TorusGeometry(0.31, 0.09, 8, 18); wheelG.rotateY(Math.PI / 2);
  const wf = new THREE.Mesh(wheelG, black), wb = new THREE.Mesh(wheelG, black);
  wf.position.set(0, 0.4, -0.72); wb.position.set(0, 0.4, 0.68); g.add(wf, wb);
  const hub = new THREE.CylinderGeometry(0.1, 0.1, 0.12, 8); hub.rotateZ(Math.PI / 2);
  for (const hz of [-0.72, 0.68]) { const h = new THREE.Mesh(hub, metal); h.position.set(0, 0.4, hz); g.add(h); }
  g.add(boxM(0.22, 0.26, 0.5, metal, 0, 0.55, 0.02));                // motor
  g.add(boxM(0.3, 0.2, 0.5, paint, 0, 0.88, -0.2));                  // tanque
  g.add(boxM(0.28, 0.1, 0.6, black, 0, 0.86, 0.32));                 // asiento
  g.add(boxM(0.2, 0.08, 0.5, paint, 0, 0.78, 0.62));                 // guardabarros trasero
  const fork = boxM(0.06, 0.62, 0.06, metal, 0, 0.7, -0.62); fork.rotation.x = -0.35; g.add(fork);
  g.add(boxM(0.7, 0.04, 0.04, metal, 0, 1.03, -0.52));               // manubrio
  g.add(boxM(0.2, 0.16, 0.12, paint, 0, 0.94, -0.66));               // faro
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), new THREE.MeshBasicMaterial({ color: 0xfff1c8 })); lamp.position.set(0, 0.94, -0.725); lamp.rotation.y = Math.PI; g.add(lamp);
  const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.7, 8), metal); ex.rotation.x = Math.PI / 2; ex.position.set(0.17, 0.42, 0.35); g.add(ex);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { g, wheels: [wf, wb] };
}
function buildCarModel(color) {
  const g = new THREE.Group(), mat = MAT.car.clone(); mat.color = new THREE.Color(color);
  const geo = CAR_GEO.clone(); geo.rotateY(Math.PI / 2);          // frente hacia -z
  const body = new THREE.Mesh(geo, mat); body.castShadow = true; body.receiveShadow = true; g.add(body);
  const lampM = new THREE.MeshBasicMaterial({ color: 0xfff1c8 }), tailM = new THREE.MeshBasicMaterial({ color: 0xa01a10 });
  for (const s of [-0.62, 0.62]) { g.add(boxM(0.32, 0.14, 0.05, lampM, s, 0.78, -2.16)); g.add(boxM(0.3, 0.12, 0.05, tailM, s, 0.8, 2.16)); }
  g.traverse(o => { if (o.isMesh && o !== body) o.castShadow = false; });
  return { g, wheels: [] };
}
function addVehicle(kind, x, z, yaw, color) {
  const C = VCFG[kind];
  const m = kind === 'car' ? buildCarModel(color) : buildBikeModel(color);
  const v = { kind, C, x, z, y: 0, vy: 0, yaw, speed: 0, steer: 0, hp: 100, home: { x, z, yaw }, model: m, hitT: 0, noiseT: 0, pitch: 0 };
  v.col = { k: 'o', x, z, ang: 0, hl: 0, hw: 0, y0: 0, y1: 1.5 };
  syncVehCol(v); scene.add(m.g); placeVehModel(v, 0); VEH.push(v);
  return v;
}
function syncVehCol(v) {   // la caja de colisión (eje largo = dirección de avance)
  v.col.x = v.x; v.col.z = v.z; v.col.ang = v.yaw - Math.PI / 2; v.col.hl = v.C.hl; v.col.hw = v.C.hw; v.col.y0 = v.y; v.col.y1 = v.y + 1.5;
}
function vehBlocks(x, z, r, y) {   // vehículos estacionados (para el jugador y los infectados)
  for (const v of VEH) { if (v === P.veh || Math.abs(v.y - y) > 1.2) continue; if (Math.abs(v.x - x) < 3 && Math.abs(v.z - z) < 3 && circleHits(v.col, x, z, r)) return true; }
  return false;
}
function buildVehicles() {
  const cols = [0x2f4f6f, 0x6f2a22, 0x3d5a32, 0x7a6a3a, 0x4a4a52];
  const tryPlace = (kind, x, z, yaw) => {
    for (let t = 0; t < 14; t++) {
      const zz = z + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * 3.5;
      const [fx, fz] = fwd(yaw); let ok = true;
      for (const s of [-1, 0, 1]) if (blocked(x + fx * s * VCFG[kind].hl * 0.7, zz + fz * s * VCFG[kind].hl * 0.7, VCFG[kind].hw + 0.3, 0) || rampAt(x, zz, 3)) ok = false;
      if (ok) return addVehicle(kind, x, zz, yaw, cols[VEH.length % cols.length]);
    }
    return null;
  };
  // junto al punto de inicio: un auto y una moto
  tryPlace('car', START.x - 6.6, START.z - 9, 0);
  tryPlace('bike', START.x + 1.6, START.z - 5, 0.3);
  // repartidos por las avenidas y calles
  const spots = [];
  for (const x of AVE_X) for (const z of [-70, -5, 60]) spots.push([x + (srng() < 0.5 ? -3.5 : 3.5), z + sr(-6, 6), srng() < 0.5 ? 0 : Math.PI]);
  for (const z of STR_Z) for (const x of [-50, 50]) spots.push([x + sr(-8, 8), z + (srng() < 0.5 ? -3.5 : 3.5), srng() < 0.5 ? Math.PI / 2 : -Math.PI / 2]);
  spots.sort(() => srng() - 0.5);
  spots.slice(0, 12).forEach(([x, z, yaw], i) => {
    if (d2(x, z, START.x, START.z) < 400) return;
    const kind = i % 2 ? 'bike' : 'car';
    if (Math.abs(yaw) === Math.PI / 2) {   // calle este-oeste: corre a lo largo de x
      for (let t = 0; t < 10; t++) { const xx = x + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * 3.5; if (!blocked(xx, z, VCFG[kind].hl + 0.2, 0) && !rampAt(xx, z, 3)) { addVehicle(kind, xx, z, yaw, cols[VEH.length % cols.length]); return; } }
    } else tryPlace(kind, x, z, yaw);
  });
  headL = new THREE.SpotLight(0xfff0d0, 0, 60, 0.5, 0.5, 1.1); headL.castShadow = false; scene.add(headL, headL.target);
}
function resetVehicles() {
  if (P.veh) leaveVehicle(true);
  for (const v of VEH) { Object.assign(v, { x: v.home.x, z: v.home.z, yaw: v.home.yaw, y: 0, vy: 0, speed: 0, steer: 0, hp: 100, pitch: 0 }); v.y = surfaceAt(v.x, v.z, 0); syncVehCol(v); placeVehModel(v, 0); }
}
function placeVehModel(v, dt) {
  const [fx, fz] = fwd(v.yaw), h = v.C.hl * 0.8;
  const hf = surfaceAt(v.x + fx * h, v.z + fz * h, v.y + 0.5), hb = surfaceAt(v.x - fx * h, v.z - fz * h, v.y + 0.5);
  const want = Math.atan2(hf - hb, h * 2);
  v.pitch = dt ? lerp(v.pitch, want, Math.min(1, dt * 10)) : want;
  const g = v.model.g; g.position.set(v.x, v.y, v.z);
  const lean = v.kind === 'bike' ? clamp(-v.steer * Math.abs(v.speed) * 0.035, -0.45, 0.45) : 0;
  g.rotation.set(v.pitch, v.yaw, lean, 'YXZ');
  for (const w of v.model.wheels) w.rotation.x -= v.speed * dt / 0.4;
}
function nearVehicle() {
  let best = null, bd = 1e9;
  for (const v of VEH) {
    if (v.hp <= 0 || Math.abs(v.y - P.y) > 1.3) continue;
    const d = dst(v.x, v.z, P.x, P.z) - v.C.hl * 0.6;
    if (d < 1.9 && d < bd) { bd = d; best = v; }
  }
  return best;
}
function enterVehicle(v) {
  P.veh = v; P.aim = false; P.crouch = false; input.fire = false; P.reloadT = 0; P.useWas = true;
  if (P.gAim) { P.gAim = false; arcLine.visible = false; arcRing.visible = false; }
  CAM.lookT = -10; Sfx.play(v.kind === 'car' ? 'door' : 'click');
  P.model.root.visible = v.kind === 'bike';
  if (!G.flags.drive) { G.flags.drive = true; toast(IS_TOUCH ? 'Joystick arriba: acelerar · abajo: frenar/reversa · a los lados: girar. Atropéllalos.' : 'W acelerar · S frenar/reversa · A/D girar · E bajar. Atropéllalos.', '#e8b04a'); }
  makeNoise(v.x, v.z, 12, 'step', v.y);
}
function leaveVehicle(force) {
  const v = P.veh; if (!v) return;
  const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw), [fx, fz] = fwd(v.yaw), o = v.C.hw + 0.75;
  const spots = [[-rx * o, -rz * o], [rx * o, rz * o], [-fx * (v.C.hl + 0.8), -fz * (v.C.hl + 0.8)], [fx * (v.C.hl + 0.8), fz * (v.C.hl + 0.8)]];
  let s = spots.find(([dx, dz]) => !blocked(v.x + dx, v.z + dz, P.r, v.y));
  if (!s) { if (!force) { toast('No hay espacio para bajar', '#ff8a6a'); return; } s = spots[0]; }
  v.speed = 0; v.steer = 0; syncVehCol(v);
  P.veh = null; P.x = v.x + s[0]; P.z = v.z + s[1]; P.y = v.y; P.vy = 0; P.yaw = v.yaw;
  P.model.root.visible = true; P.model.root.rotation.z = 0;
  if (!force) Sfx.play(v.kind === 'car' ? 'door' : 'click');
  Sfx.engine(0, false);
}
function updateDriving(dt) {
  const v = P.veh, C = v.C;
  const thr = -input.mz, st = -input.mx;
  // acelerador, freno y reversa
  if (thr > 0.15) v.speed += (v.speed < -0.2 ? C.brake : C.acc * (1 - Math.max(0, v.speed) / C.max * 0.6)) * thr * dt;
  else if (thr < -0.15) v.speed -= (v.speed > 0.2 ? C.brake : C.acc * 0.7) * -thr * dt;
  else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (2.5 + Math.abs(v.speed) * 0.25) * dt);
  v.speed = clamp(v.speed, -C.rev, C.max);
  v.steer = lerp(v.steer, Math.abs(st) > 0.12 ? st : 0, Math.min(1, dt * 7));
  const yawRate = v.steer * C.steer * v.speed / C.L / (1 + Math.abs(v.speed) * 0.045) * 2.2;
  v.yaw += yawRate * dt;
  // movimiento con choque (muestras en el frente y la cola)
  const [fx, fz] = fwd(v.yaw), d = v.speed * dt;
  const nx = v.x + fx * d, nz = v.z + fz * d, r = C.hw + 0.05;
  const hit = [-1, -0.33, 0.33, 1].some(s => { const px = nx + fx * s * (C.hl - r * 0.5), pz = nz + fz * s * (C.hl - r * 0.5); const sg = Math.sign(v.speed) || 1; return blocked(px, pz, r, Math.max(v.y, surfaceAt(px, pz, v.y + 1.3), surfaceAt(px + fx * r * sg, pz + fz * r * sg, v.y + 1.3)) + 0.15); });
  if (!hit) { v.x = nx; v.z = nz; }
  else {
    const imp = Math.abs(v.speed);
    if (imp > 5) { G.shake = Math.max(G.shake, imp * 0.12); Sfx.play('crash', Math.min(1, imp / 14)); makeNoise(v.x, v.z, 18, 'step', v.y); }
    if (imp > 8) { const dmg = Math.round((imp - 8) * (v.kind === 'bike' ? 5 : 3)); v.hp -= dmg; if (v.kind === 'bike' && imp > 12) { P.hp -= Math.round(imp - 10); G.hurt = 0.6; } }
    v.speed = -v.speed * 0.25;
  }
  applyGravity(v, dt);
  // atropellar infectados
  for (const e of enemies) {
    if (e.dead || Math.abs(e.y - v.y) > 1.4 || Math.abs(v.speed) < 3.5 || G.time - (e.runT || -9) < 0.6) continue;
    const dx = e.x - v.x, dz = e.z - v.z, lf = dx * fx + dz * fz, ls = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
    if (Math.abs(lf) > C.hl + 0.5 || Math.abs(ls) > C.hw + 0.5) continue;
    e.runT = G.time;
    const sp = Math.abs(v.speed), dmg = sp * (v.kind === 'car' ? 10 : 7.5);
    damageEnemy(e, dmg, 0, false, 0);
    const side = ls >= 0 ? 1 : -1, px = Math.cos(v.yaw) * side, pz = -Math.sin(v.yaw) * side;
    moveBody(e, (px * 1.4 + fx * Math.sign(v.speed) * 1.2), (pz * 1.4 + fz * Math.sign(v.speed) * 1.2));
    e.stunT = Math.max(e.stunT, 1.2);
    v.speed *= e.brute ? 0.55 : 0.85; v.hp -= e.brute ? 6 : 2;
    G.shake = Math.max(G.shake, 0.8); Sfx.play('crash', 0.6);
    if (v.kind === 'bike' && e.brute && sp > 9) { P.hp -= 8; G.hurt = 0.5; }
  }
  if (P.hp <= 0) { P.hp = 0; P.alive = false; G.state = 'over'; G.overT = 0; leaveVehicle(true); return; }
  // ruido del motor (los atrae)
  v.noiseT -= dt; if (v.noiseT <= 0) { v.noiseT = 0.5; makeNoise(v.x, v.z, C.noise * (0.45 + 0.55 * Math.abs(v.speed) / C.max), 'step', v.y); }
  Sfx.engine(Math.abs(v.speed) / C.max, true, v.kind === 'bike');
  placeVehModel(v, dt); syncVehCol(v);
  // el jugador viaja sentado
  P.x = v.x; P.z = v.z; P.y = v.y; P.vy = 0; P.yaw = v.yaw; P.moving = false; P.running = false;
  if (v.hp <= 0) { v.hp = 0; toast(v.kind === 'car' ? 'El motor se rompió' : 'La moto quedó destrozada', '#ff8a6a'); for (let i = 0; i < 14; i++) puff(v.x, v.y + 1, v.z, rand(-1, 1), rand(1, 3), rand(-1, 1), 0x333333, 1.6, 0.5); leaveVehicle(true); }
}
function updateVehicles(dt) {
  for (const v of VEH) {
    if (v === P.veh) continue;
    if (v.y > 0 && v.vy !== 0) applyGravity(v, dt);
    if (v.hp < 35 && Math.random() < dt * (v.hp <= 0 ? 6 : 2)) puff(v.x, v.y + 1.2, v.z, rand(-0.3, 0.3), rand(1, 2), rand(-0.3, 0.3), 0x2e2e2e, 1.8, 0.35);
  }
  if (P.veh && P.veh.hp < 35 && Math.random() < dt * 3) puff(P.veh.x, P.veh.y + 1.2, P.veh.z, rand(-0.3, 0.3), rand(1, 2), rand(-0.3, 0.3), 0x2e2e2e, 1.6, 0.35);
  // faros por la noche
  const v = P.veh, nd = G.dark / 0.86;
  headL.intensity = v && nd > 0.15 ? lerp(0, 140, nd) * (v.kind === 'bike' ? 0.7 : 1) : 0;
  headL.visible = headL.intensity > 0;
  if (headL.visible) {
    const [fx, fz] = fwd(v.yaw);
    headL.position.set(v.x + fx * v.C.hl, v.y + 0.95, v.z + fz * v.C.hl);
    headL.target.position.set(v.x + fx * 22, v.y - 0.5, v.z + fz * 22); headL.target.updateMatrixWorld();
  }
}
function makeNoise(x, z, radius, kind, y = 0) {
  for (const e of enemies) {
    if (e.state === 'chase' || e.dead) continue;
    const d = dst(x, z, e.x, e.z) + Math.abs(y - e.y) * 0.6; if (d > radius) continue;
    if (kind === 'shot' && d < radius * 0.45) { e.state = 'chase'; e.alert = 1; e.lastX = x; e.lastZ = z; e.lastY = y; e.lostT = 0; e.showT = 1.5; }
    else { e.state = 'investigate'; const off = Math.abs(y - e.y) > 2 ? 0 : 2; e.tx = x + rand(-off, off); e.tz = z + rand(-off, off); e.ty = y; e.searchT = rand(2.5, 4.5); e.alert = Math.max(e.alert, kind === 'step' ? 0.3 : 0.5); }
  }
}
function hurtPlayer(dmg, fromX, fromZ) {
  if (!P.alive) return;
  if (P.veh && P.veh.kind === 'car') dmg *= 0.5;   // la carrocería protege
  P.hp -= dmg; P.healT = 0; G.hurt = 0.75; G.shake = Math.max(G.shake, 1.6);
  const a = Math.atan2(P.x - fromX, P.z - fromZ); if (!P.veh) moveBody(P, Math.sin(a) * 0.5, Math.cos(a) * 0.5);
  for (let i = 0; i < 8; i++) puff(P.x, 1.1, P.z, rand(-2, 2), rand(0, 2), rand(-2, 2), 0x8a1a12, 0.5, 0.06);
  Sfx.play('hurt');
  if (P.hp <= 0) { P.hp = 0; P.alive = false; G.state = 'over'; G.overT = 0; input.fire = false; P.aim = false; if (P.veh) leaveVehicle(true); }
}

// =====================================================================
// 11. ENEMIGOS: modelo e IA (dormido → patrulla → investiga → persigue)
// =====================================================================
let enemies = [];
const INF_MAT = { skin: new THREE.MeshStandardMaterial({ color: 0xbdb4a6, roughness: 0.75 }), skinB: new THREE.MeshStandardMaterial({ color: 0x8e8475, roughness: 0.8 }), rag: new THREE.MeshStandardMaterial({ color: 0x3e3a32, roughness: 1 }) };
function makeInfected(brute) {
  const skin = (brute ? INF_MAT.skinB : INF_MAT.skin).clone();
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const legs = [], arms = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(s * 0.1, 0.9, 0); body.add(p);
    const l = capsule(0.065, 0.66, skin); l.position.y = -0.42; p.add(l);
    const rag = capsule(0.08, 0.2, INF_MAT.rag); rag.position.y = -0.15; p.add(rag);
    legs.push(p);
  }
  const spine = new THREE.Group(); spine.position.y = 0.95; body.add(spine);
  const torso = capsule(0.15, 0.36, skin); torso.scale.set(1.1, 1, 0.75); torso.position.y = 0.28; spine.add(torso);
  const ragT = capsule(0.16, 0.12, INF_MAT.rag); ragT.position.y = 0.1; ragT.scale.set(1.12, 1, 0.8); spine.add(ragT);
  for (let i = 0; i < 4; i++) { const rib = boxM(0.2, 0.012, 0.02, INF_MAT.rag, 0, 0.22 + i * 0.06, -0.11); spine.add(rib); }
  for (const s of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(s * 0.21, 0.5, 0); spine.add(p);
    const a = capsule(0.05, 0.6, skin); a.position.y = -0.35; p.add(a);
    const claw = boxM(0.07, 0.12, 0.04, skin, 0, -0.72, 0); p.add(claw);
    arms.push(p);
  }
  const head = new THREE.Group(); head.position.set(0, 0.66, -0.06); spine.add(head);
  const sk = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), skin); sk.scale.set(0.9, 1.05, 1); sk.castShadow = true; head.add(sk);
  const jaw = boxM(0.11, 0.06, 0.1, skin, 0, -0.1, -0.04); head.add(jaw);
  const eyes = [];
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), MAT.eye); e.position.set(s * 0.045, 0.01, -0.105); head.add(e); eyes.push(e); }
  const glow = new THREE.Sprite(MAT.glow); glow.scale.set(0.5, 0.25, 1); glow.position.set(0, 0.01, -0.13); head.add(glow);
  spine.rotation.x = -0.35;   // encorvado hacia delante
  if (brute) g.scale.setScalar(1.32);
  scene.add(g);
  return { g, body, spine, legs, arms, head, skin, glow, jaw };
}
function makeEnemy(x, z, brute) {
  const e = { x, z, r: brute ? 0.55 : 0.38, brute, hp: brute ? 130 : 55, baseSpeed: brute ? 2.9 : rand(3.5, 4.2), stunT: 0, dmg: brute ? 24 : 11, cd: brute ? 1.3 : 0.85,
    sight: brute ? 19 : 25, fov: 2.1, state: 'wander', alert: 0, yaw: rand(6.28), tx: null, tz: null, wanderT: 0, searchT: 0, lostT: 0, lastX: x, lastZ: z,
    y: 0, vy: 0, ty: 0, attackT: 0, hitT: 0, showT: 0, growlT: rand(2, 5), stuckT: 0, detourT: 0, detourA: 0, seed: rand(100), phase: rand(10), moving: false, lunge: 0, dead: false, deadT: 0 };
  e.model = makeInfected(brute);
  e.marker = makeMarker(); e.model.g.add(e.marker.sprite);
  return e;
}
// Indicador sobre la cabeza (? sospecha, ! detectado)
function makeMarker() {
  const c = mkCanvas(64, 64), g = c.getContext('2d'), t = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, toneMapped: false }));
  sprite.scale.set(0.5, 0.5, 1); sprite.position.y = 2.25; sprite.renderOrder = 10; sprite.visible = false;
  return { c, g, t, sprite, last: '' };
}
function drawMarker(e) {
  const m = e.marker; let key = '';
  if (e.dead) key = '';
  else if (e.state === 'chase' && e.showT > 0) key = '!';
  else if (e.state !== 'chase' && e.alert > 0.06) key = 'a' + Math.round(Math.min(1, e.alert) * 12) + (e.state === 'investigate' ? '?' : '');
  m.sprite.visible = !!key;
  if (key === m.last) return; m.last = key; if (!key) return;
  const g = m.g; g.clearRect(0, 0, 64, 64);
  if (key === '!') { g.font = '900 54px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#000'; g.fillText('!', 33, 54); g.fillStyle = '#ff4a3a'; g.fillText('!', 32, 52); }
  else {
    const a = Math.min(1, e.alert);
    g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.arc(32, 32, 22, 0, 7); g.stroke();
    g.lineWidth = 6; g.strokeStyle = a > 0.6 ? '#ffb03a' : '#f0e070'; g.beginPath(); g.arc(32, 32, 22, -Math.PI / 2, -Math.PI / 2 + a * Math.PI * 2); g.stroke();
    if (key.endsWith('?')) { g.font = '900 30px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#f0e070'; g.fillText('?', 32, 43); }
  }
  m.t.needsUpdate = true;
}
function removeEnemy(e) { scene.remove(e.model.g); e.model.skin.dispose(); e.marker.t.dispose(); e.marker.sprite.material.dispose(); }

function damageEnemy(e, dmg, ang, silent, push = 0.5) {
  e.hp -= dmg; e.hitT = 0.15;
  // aturdimiento y retroceso: cada impacto los frena
  e.stunT = Math.max(e.stunT, e.brute ? 0.3 : 0.6);
  const ka = Math.atan2(e.x - P.x, e.z - P.z); moveBody(e, Math.sin(ka) * push * (e.brute ? 0.5 : 1), Math.cos(ka) * push * (e.brute ? 0.5 : 1));
  for (let i = 0; i < (silent ? 6 : 10); i++) puff(e.x, rand(0.8, 1.5), e.z, rand(-2, 2), rand(0, 2.5), rand(-2, 2), 0x4a140e, 0.5, 0.07);
  Sfx.play('hit', volAt(e.x, e.z));
  if (e.hp <= 0) { e.dead = true; e.deadT = 0; G.kills++; Sfx.play('growl', volAt(e.x, e.z) * 0.6); if (Math.random() < 0.35) spawnPickup(e.x + rand(-0.6, 0.6), e.z + rand(-0.6, 0.6), Math.random() < 0.6 ? 'ammo' : 'scrap'); return; }
  if (!silent && e.state !== 'chase') { e.state = 'chase'; e.alert = 1; e.showT = 1.5; Sfx.play('screech', volAt(e.x, e.z)); }
  e.lastX = P.x; e.lastZ = P.z; e.lastY = P.y; e.lostT = 0;
}
function pickWander(e) {
  if (e.y > 2) {   // sobre la autopista: deambula a lo largo de la losa
    const dk = WORLD.deckRects.find(d => Math.abs(d.y - e.y) < 1.5 && (d.axis === 'z' ? Math.abs(e.x - d.c) < d.half && e.z > d.a && e.z < d.b : Math.abs(e.z - d.c) < d.half && e.x > d.a && e.x < d.b));
    if (dk) {
      const al = clamp((dk.axis === 'z' ? e.z : e.x) + rand(-15, 15), Math.max(dk.a, -CFG.HALF + 4) + 2, Math.min(dk.b, CFG.HALF - 4) - 2), ac = dk.c + rand(-dk.half + 1.2, dk.half - 1.2);
      e.tx = dk.axis === 'z' ? ac : al; e.tz = dk.axis === 'z' ? al : ac; e.ty = dk.y; return;
    }
  }
  e.ty = e.y;
  for (let i = 0; i < 8; i++) { const a = rand(6.28), r = rand(5, 18), x = e.x + Math.cos(a) * r, z = e.z + Math.sin(a) * r; if (!navSolidAt(x, z) && losClear(e.x, e.z, x, z)) { e.tx = x; e.tz = z; return; } }
  e.tx = e.x; e.tz = e.z;
}
function updateEnemy(e, dt) {
  const nd = G.dark / 0.86, dayMul = lerp(0.6, 1.0, nd);
  e.attackT -= dt; e.hitT -= dt; e.showT -= dt; e.stunT -= dt; e.growlT -= dt; e.lunge = Math.max(0, e.lunge - dt * 4);
  const dP = dst(e.x, e.z, P.x, P.z);
  let sees = false;
  if (P.alive && G.state === 'play') {
    const range = e.sight * lerp(0.7, 1.3, nd) * P.vis;
    if (dP < range) {
      const toP = Math.atan2(-(P.x - e.x), -(P.z - e.z));
      const inFov = Math.abs(angDiff(e.yaw, toP)) < e.fov / 2 || dP < 3.5 || e.state === 'chase';
      if (inFov && losClear(e.x, e.z, P.x, P.z, e.y > 2 && P.y > 2) && !floorBetween(e, P)) sees = true;
    }
    if (sees) {
      const close = 1 - dP / (range + 0.01);
      e.alert = Math.min(1.2, e.alert + dt * (0.5 + close * 2.6) * (e.state === 'investigate' ? 1.6 : 1) * (e.state === 'dormant' ? 0.5 : 1));
      e.lastX = P.x; e.lastZ = P.z; e.lastY = P.y; e.lostT = 0;
      if (e.alert >= 1 && e.state !== 'chase') {
        e.state = 'chase'; e.showT = 1.6; Sfx.play('screech', volAt(e.x, e.z));
        for (const o of enemies) if (o !== e && o.state !== 'chase' && d2(o.x, o.z, e.x, e.z) < 144) { o.state = 'investigate'; o.tx = P.x; o.tz = P.z; o.ty = P.y; o.searchT = 3; o.alert = Math.max(o.alert, 0.6); }
      } else if (e.state !== 'chase' && e.state !== 'investigate' && e.alert > 0.35) { e.state = 'investigate'; e.tx = P.x; e.tz = P.z; e.ty = P.y; e.searchT = 3; }
    }
  }
  if (!sees && e.state !== 'chase') e.alert = Math.max(0, e.alert - dt * 0.22);

  let speed = e.baseSpeed * dayMul, tx = null, tz = null;
  switch (e.state) {
    case 'dormant': if (nd > 0.45 || Math.random() < dt * 0.02) e.state = 'wander'; break;
    case 'wander':
      e.wanderT -= dt;
      if (e.wanderT <= 0 || e.tx === null || dst(e.x, e.z, e.tx, e.tz) < 1) { pickWander(e); e.wanderT = rand(3, 8); if (nd < 0.2 && Math.random() < 0.35) e.state = 'dormant'; }
      tx = e.tx; tz = e.tz; speed *= 0.33; break;
    case 'investigate':
      if (dst(e.x, e.z, e.tx, e.tz) < 1.3 && Math.abs(e.y - e.ty) < 2) { e.searchT -= dt; e.yaw += dt * 2 * Math.sin(G.time * 1.6 + e.seed); if (e.searchT <= 0) { e.state = 'wander'; e.tx = null; } }
      else { [tx, tz] = navTo(e, e.tx, e.tz, e.ty, false); speed *= 0.68; }
      break;
    case 'chase':
      if (!P.alive) { e.state = 'investigate'; e.tx = P.x + rand(-2, 2); e.tz = P.z + rand(-2, 2); e.ty = P.y; e.searchT = 8; break; }
      if (!sees) { e.lostT += dt * (dP > 30 ? 2 : 1); if (e.lostT > 3.5) { e.state = 'investigate'; e.tx = e.lastX; e.tz = e.lastZ; e.ty = e.lastY || 0; e.searchT = 4; e.alert = 0.5; } }
      if ((sees || dP < 6) && Math.abs(P.y - e.y) < 2) { tx = P.x; tz = P.z; } else [tx, tz] = navTo(e, P.x, P.z, P.y, true);
      if (dP < e.r + P.r + 0.55 && Math.abs(e.y - P.y) < 1.2 && e.attackT <= 0) { hurtPlayer(e.dmg, e.x, e.z); e.attackT = e.cd; e.lunge = 1; }
      if (e.growlT <= 0) { Sfx.play('growl', volAt(e.x, e.z)); e.growlT = rand(2.5, 6); }
      break;
  }
  e.moving = false;
  if (e.stunT > 0) { tx = null; e.attackT = Math.max(e.attackT, 0.2); }
  if (tx !== null) {
    let a = Math.atan2(-(tx - e.x), -(tz - e.z));
    if (e.detourT > 0) { e.detourT -= dt; a += e.detourA; }
    e.yaw += angDiff(e.yaw, a) * Math.min(1, dt * 7);
    const d = dst(e.x, e.z, tx, tz);
    if (d > 0.2 && !(e.state === 'chase' && dP < e.r + P.r + 0.3)) {
      const step = Math.min(d, speed * dt), ox = e.x, oz = e.z;
      moveBody(e, -Math.sin(a) * step, -Math.cos(a) * step);
      const moved = dst(ox, oz, e.x, e.z); e.moving = moved > 0.002;
      if (moved < step * 0.3) { e.stuckT += dt; if (e.stuckT > 0.3) { e.detourT = rand(0.4, 0.9); e.detourA = (Math.random() < 0.5 ? 1 : -1) * rand(1.1, 1.7); e.stuckT = 0; } }
      else e.stuckT = Math.max(0, e.stuckT - dt);
      e.phase += dt * speed * 2.6;
    }
  }
  applyGravity(e, dt);
}
// ¿Hay una losa entre el infectado y el jugador? (no se ven a través de la autopista)
function floorBetween(a, b) {
  const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
  if (hi - lo < 2) return false;
  for (let k = 1; k < 7; k++) {
    const t = k / 7, x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t), yy = lerp(a.y, b.y, t) + 1.6;
    for (const s of SURF) { const h = s.heightAt(x, z); if (h !== null && h > lo + 1.5 && h < hi + 0.5 && yy < h) return true; }
  }
  return false;
}
// Navegación entre niveles: para subir o bajar de la autopista hay que pasar por una rampa
function navTo(e, x, z, y, chase) {
  const dy = y - e.y, on = rampAt(e.x, e.z, 0.6);
  if (dy > 2) {
    const r = on || RAMPS.reduce((m, r) => (!m || Math.abs(r.h - y) < Math.abs(m.h - y) - 1 || (Math.abs(r.h - y) < 1.5 && d2(e.x, e.z, r.bx, r.bz) < d2(e.x, e.z, m.bx, m.bz))) ? r : m, null);
    if (on || d2(e.x, e.z, r.bx, r.bz) < 9) return [r.tx + r.ux * 3, r.tz + r.uz * 3];   // ya en la rampa: sube
    const f = flowNext(e.x, e.z, r.flow); return f || [r.bx - r.ux * 1.5, r.bz - r.uz * 1.5];
  }
  if (dy < -2) {
    const r = on || RAMPS.filter(r => Math.abs(r.h - e.y) < 2).sort((p, q) => d2(e.x, e.z, p.tx, p.tz) - d2(e.x, e.z, q.tx, q.tz))[0];
    if (!r) return [x, z];
    if (on || d2(e.x, e.z, r.tx, r.tz) < 9) return [r.bx - r.ux * 3, r.bz - r.uz * 3];  // baja por la rampa
    return [r.tx, r.tz];
  }
  if (chase && e.y < 2) { const f = flowNext(e.x, e.z); if (f) return f; }
  return [x, z];
}
function animateEnemy(e, dt) {
  const m = e.model, nd = G.dark / 0.86;
  m.g.position.set(e.x, e.y, e.z); m.g.rotation.y = e.yaw;
  if (e.dead) {
    e.deadT += dt; m.g.rotation.x = lerp(m.g.rotation.x, -1.5, Math.min(1, dt * 6)); m.g.position.y = e.y - Math.min(0.3, e.deadT * 0.1);
    m.glow.visible = false; e.marker.sprite.visible = false; return;
  }
  const run = e.state === 'chase' ? 1 : 0, mv = e.moving ? 1 : 0, t = e.phase;
  const sw = Math.sin(t) * (run ? 0.9 : 0.45) * mv;
  m.legs[0].rotation.x = sw; m.legs[1].rotation.x = -sw;
  m.spine.rotation.x = lerp(m.spine.rotation.x, e.stunT > 0 ? 0.25 : run ? -0.6 : e.state === 'dormant' ? -0.9 : -0.35, Math.min(1, dt * 5));
  m.body.position.y = e.state === 'dormant' ? -0.35 : Math.abs(Math.cos(t)) * 0.05 * mv;
  const reach = run ? 1.35 + e.lunge * 0.5 : 0.25;
  m.arms[0].rotation.x = lerp(m.arms[0].rotation.x, reach + (run ? Math.sin(t) * 0.3 : -sw * 0.5), Math.min(1, dt * 10));
  m.arms[1].rotation.x = lerp(m.arms[1].rotation.x, reach + (run ? -Math.sin(t) * 0.3 : sw * 0.5), Math.min(1, dt * 10));
  m.head.rotation.z = Math.sin(G.time * 1.3 + e.seed) * 0.15;
  m.jaw.position.y = -0.1 - (run ? 0.03 + Math.sin(G.time * 18) * 0.015 : 0);
  m.skin.emissive.setScalar(e.hitT > 0 ? 0.8 : 0);
  // ojos que brillan de noche
  const blink = run ? 1 : (Math.sin(G.time * 1.2 + e.seed * 7) > -0.75 ? 0.75 : 0);
  m.glow.visible = nd > 0.2 && blink > 0;
  m.glow.material.opacity = nd * blink;
  drawMarker(e);
}
function updateEnemies(dt) {
  G.flowT -= dt;
  if (G.flowT <= 0) { G.flowT = 0.4; if (enemies.some(e => e.state === 'chase')) computeFlow(P.x, P.z); }
  for (const e of enemies) if (!e.dead) updateEnemy(e, dt);
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const a = enemies[i], b = enemies[j]; if (a.dead || b.dead) continue;
    const rr = a.r + b.r, dd = d2(a.x, a.z, b.x, b.z);
    if (dd < rr * rr && dd > 1e-4) { const d = Math.sqrt(dd), p = (rr - d) / 2, nx = (b.x - a.x) / d, nz = (b.z - a.z) / d; moveBody(a, -nx * p, -nz * p); moveBody(b, nx * p, nz * p); }
  }
  for (const e of enemies) animateEnemy(e, dt);
  for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].dead && enemies[i].deadT > 12) { removeEnemy(enemies[i]); enemies.splice(i, 1); }
}
const MAT_SHARED = MAT;   // (alias para claridad en el generador)
function targetEnemies() { const nd = G.dark / 0.86; return Math.min(Q.enemyCap, nd > 0.6 ? 5 + G.day : nd > 0.1 ? 5 + G.day : 4 + G.day); }
function trySpawn(far = 45) {
  const cf = new THREE.Vector3(); camera.getWorldDirection(cf);
  for (let i = 0; i < 25; i++) {
    const a = rand(6.28), r = rand(far, far + 30), x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
    if (Math.abs(x) > CFG.HALF - 6 || Math.abs(z) > CFG.HALF - 6 || navSolidAt(x, z) || blocked(x, z, 0.7)) continue;
    const vx = x - P.x, vz = z - P.z;
    if ((vx * cf.x + vz * cf.z) / r > 0.35 && losClear(P.x, P.z, x, z)) continue;   // no aparecer a la vista
    const nd = G.dark / 0.86, bruteP = G.day >= 2 ? Math.min(0.35, 0.08 + G.day * 0.05) : (nd > 0.6 ? 0.08 : 0);
    const e = makeEnemy(x, z, Math.random() < bruteP);
    if (nd < 0.2) e.state = 'dormant';
    else if (nd > 0.6 && Math.random() < 0.35 && G.state === 'play') { e.state = 'investigate'; e.tx = P.x + rand(-15, 15); e.tz = P.z + rand(-15, 15); e.searchT = 3; }
    enemies.push(e); return e;
  }
  return null;
}
function updateSpawner(dt) {
  G.spawnT -= dt; if (G.spawnT > 0) return; G.spawnT = 1.5;
  const alive = enemies.filter(e => !e.dead).length, tgt = targetEnemies();
  if (alive < tgt) trySpawn();
  else if (alive > tgt + 2) {
    const i = enemies.findIndex(e => !e.dead && e.state !== 'chase' && d2(e.x, e.z, P.x, P.z) > 3600);
    if (i >= 0) { removeEnemy(enemies[i]); enemies.splice(i, 1); }
  }
}

// =====================================================================
// 12. PARTÍCULAS, TRAZADORAS Y EFECTOS
// =====================================================================
const PUFF_N = 360;
const puffGeo = new THREE.BufferGeometry();
const puffPos = new Float32Array(PUFF_N * 3), puffCol = new Float32Array(PUFF_N * 3);
puffGeo.setAttribute('position', new THREE.BufferAttribute(puffPos, 3)); puffGeo.setAttribute('color', new THREE.BufferAttribute(puffCol, 3));
const puffs = []; let puffPts = null;
function puff(x, y, z, vx, vy, vz, col, life, size) {
  if (puffs.length >= PUFF_N) puffs.shift();
  const c = new THREE.Color(col);
  puffs.push({ x, y, z, vx, vy, vz, c, life, max: life, size });
}
const SPARK_N = 160, sparkGeo = new THREE.BufferGeometry(), sparkPos = new Float32Array(SPARK_N * 3);
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
const sparks = []; let sparkPts = null;
function spark(x, y, z, vx, vy, vz, life) { if (sparks.length >= SPARK_N) sparks.shift(); sparks.push({ x, y, z, vx, vy, vz, life }); }
const tracers = [];
let flashSprite = null, motes = null, fireflies = null, leafFall = null;
function buildFx() {
  puffPts = new THREE.Points(puffGeo, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, map: TEX.glow, transparent: true, depthWrite: false, alphaTest: 0.05 }));
  puffPts.frustumCulled = false; scene.add(puffPts);
  sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.07, color: 0xffd080, map: TEX.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  sparkPts.frustumCulled = false; scene.add(sparkPts);
  flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: 0xffc87a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  flashSprite.scale.set(0.9, 0.9, 1); flashSprite.visible = false; scene.add(flashSprite);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, toneMapped: false }));
    l.frustumCulled = false; scene.add(l); tracers.push({ l, t: 0 });
  }
  // polvo en suspensión (de día) y luciérnagas (de noche) alrededor de la cámara
  const mk = (n, size, color) => {
    const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = rand(-25, 25); p[i * 3 + 1] = rand(0.3, 9); p[i * 3 + 2] = rand(-25, 25); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size, color, map: TEX.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    pts.frustumCulled = false; scene.add(pts); return pts;
  };
  motes = mk(IS_TOUCH ? 220 : 400, 0.06, 0xffe9c0);
  fireflies = mk(IS_TOUCH ? 50 : 90, 0.16, 0xc8ff70);
  // hojas que caen
  const lg = new THREE.PlaneGeometry(0.12, 0.08);
  leafFall = new THREE.InstancedMesh(lg, new THREE.MeshStandardMaterial({ color: 0x8a8a3a, side: THREE.DoubleSide, roughness: 0.9 }), 60);
  leafFall.frustumCulled = false; leafFall.userData.list = [];
  for (let i = 0; i < 60; i++) { leafFall.userData.list.push({ x: 0, y: -10, z: 0, vy: 0, ph: rand(6), rx: rand(6), c: new THREE.Color().setHSL(rand(0.08, 0.25), 0.5, rand(0.25, 0.4)) }); leafFall.setColorAt(i, leafFall.userData.list[i].c); }
  scene.add(leafFall);
}
function tracer(a, b) {
  const t = tracers.find(t => t.t <= 0) || tracers[0];
  const p = t.l.geometry.attributes.position; p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true;
  t.t = 0.07; t.l.material.opacity = 0.9;
}
function muzzleFlash(p) {
  muzzleLight.position.copy(p); muzzleLight.intensity = 60; flashSprite.position.copy(p); flashSprite.visible = true; flashSprite.material.rotation = rand(6);
  G.flashT = 0.06;
  for (let i = 0; i < 5; i++) spark(p.x, p.y, p.z, rand(-3, 3), rand(-1, 3), rand(-3, 3), 0.1);
}
function impact(p) {
  for (let i = 0; i < 8; i++) spark(p.x, p.y, p.z, rand(-4, 4), rand(0, 5), rand(-4, 4), 0.2);
  for (let i = 0; i < 6; i++) puff(p.x, p.y, p.z, rand(-1, 1), rand(0, 1.5), rand(-1, 1), 0xb0a898, 0.7, 0.12);
}
function hitMarker(head) { const h = $('hitmark'); h.style.opacity = 1; h.style.color = head ? '#ff5a46' : ''; h.style.transform = head ? 'scale(1.5)' : ''; clearTimeout(hitMarker.t); hitMarker.t = setTimeout(() => { h.style.opacity = 0; }, 140); }
function updateFx(dt) {
  // humo/sangre
  let n = 0;
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i]; p.life -= dt; if (p.life <= 0) { puffs.splice(i, 1); continue; }
    p.vy -= 6 * dt; p.x += p.vx * dt; p.y = Math.max(0.03, p.y + p.vy * dt); p.z += p.vz * dt; p.vx *= 0.96; p.vz *= 0.96;
  }
  for (const p of puffs) { puffPos[n * 3] = p.x; puffPos[n * 3 + 1] = p.y; puffPos[n * 3 + 2] = p.z; const k = Math.min(1, p.life / p.max * 2); puffCol[n * 3] = p.c.r * k; puffCol[n * 3 + 1] = p.c.g * k; puffCol[n * 3 + 2] = p.c.b * k; n++; }
  puffGeo.setDrawRange(0, n); puffGeo.attributes.position.needsUpdate = true; puffGeo.attributes.color.needsUpdate = true;
  puffPts.material.size = 0.12;
  n = 0;
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.life -= dt; if (s.life <= 0) { sparks.splice(i, 1); continue; } s.vy -= 9 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; }
  for (const s of sparks) { sparkPos[n * 3] = s.x; sparkPos[n * 3 + 1] = s.y; sparkPos[n * 3 + 2] = s.z; n++; }
  sparkGeo.setDrawRange(0, n); sparkGeo.attributes.position.needsUpdate = true;
  for (const t of tracers) if (t.t > 0) { t.t -= dt; t.l.material.opacity = Math.max(0, t.t / 0.07) * 0.9; }
  if (G.flashT > 0) { G.flashT -= dt; if (G.flashT <= 0) { muzzleLight.intensity = 0; flashSprite.visible = false; } }
  // motas y luciérnagas siguen a la cámara (envolviendo)
  const nd = G.dark / 0.86;
  const wrap = (pts, speed) => {
    const p = pts.geometry.attributes.position, cx = camera.position.x, cz = camera.position.z;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i) + Math.sin(G.time * 0.3 + i) * speed * dt, y = p.getY(i) + Math.cos(G.time * 0.5 + i * 1.7) * speed * 0.4 * dt, z = p.getZ(i) + Math.cos(G.time * 0.27 + i) * speed * dt;
      if (x - cx > 25) x -= 50; if (x - cx < -25) x += 50; if (z - cz > 25) z -= 50; if (z - cz < -25) z += 50;
      p.setXYZ(i, x, y, z);
    }
    p.needsUpdate = true;
  };
  motes.material.opacity = (1 - nd) * 0.55; motes.visible = nd < 0.9; if (motes.visible) wrap(motes, 0.25);
  fireflies.material.opacity = nd * (0.6 + 0.4 * Math.sin(G.time * 3)); fireflies.visible = nd > 0.3; if (fireflies.visible) wrap(fireflies, 0.8);
  // hojas cayendo cerca del jugador
  const L = leafFall.userData.list;
  L.forEach((l, i) => {
    if (l.y < 0.02) {
      if (l.rest === undefined || (l.rest -= dt) < 0) {
        const tr = WORLD.trees[Math.floor(Math.random() * WORLD.trees.length)];
        if (tr && d2(tr.x, tr.z, P.x, P.z) < 900) { l.x = tr.x + rand(-tr.cr, tr.cr); l.z = tr.z + rand(-tr.cr, tr.cr); l.y = tr.base + tr.h; l.vy = rand(0.5, 1.1); l.rest = rand(3, 8); }
        else l.rest = 0.3;
      }
    } else { l.y -= l.vy * dt; l.x += Math.sin(G.time * 2 + l.ph) * 0.6 * dt; l.rx += dt * 3; }
    leafFall.setMatrixAt(i, mtx(l.x, Math.max(0.02, l.y), l.z, l.ph + G.time * 0.5, l.y > 0.02 ? l.rx : -Math.PI / 2, 0));
  });
  leafFall.instanceMatrix.needsUpdate = true;
  // rayos de sol: visibles de día, orientados sobre su eje hacia la cámara
  const beamA = (1 - smooth(clamp(nd * 2.5, 0, 1))) * (G.state === 'title' ? 0.9 : 1);
  MAT.beam.opacity = 0.055 * beamA;
  if (beamA > 0.01) {
    const axis = SUN_DIR.clone().normalize(), X = new THREE.Vector3(), Z = new THREE.Vector3(), M4 = new THREE.Matrix4();
    for (const b of WORLD.beams) {
      b.visible = d2(b.position.x, b.position.z, camera.position.x, camera.position.z) < 90 * 90;
      if (!b.visible) continue;
      tmpV.subVectors(camera.position, b.position);
      X.crossVectors(axis, tmpV).normalize(); Z.crossVectors(X, axis).normalize();
      M4.makeBasis(X, axis, Z); b.quaternion.setFromRotationMatrix(M4);
    }
  } else WORLD.beams.forEach(b => { b.visible = false; });
}

// =====================================================================
// 13. CICLO DÍA / NOCHE Y ATMÓSFERA
// =====================================================================
const KEYS = [   // t, cielo, horizonte, sol, intensidad, hemiCielo, hemiSuelo, hemiI, niebla, densidad, exposición
  [0.00, '#2a3456', '#c9846a', '#ffb48a', 0.9, '#8a8aa8', '#3a3428', 0.45, '#7a6a68', 0.014, 1.0],
  [0.07, '#5d84ad', '#e2c6a2', '#ffe2b8', 2.6, '#c8d0d8', '#6a6a4c', 1.5, '#c4b9a2', 0.0105, 1.1],
  [0.30, '#6a98c4', '#dcd6c4', '#fff2dc', 3.4, '#d6dde4', '#6a7a4c', 1.7, '#cbc6b4', 0.0088, 1.12],
  [0.52, '#6488b0', '#e0c8a0', '#ffd9a8', 2.9, '#d0d0d0', '#6a704a', 1.5, '#cdbc9c', 0.0095, 1.1],
  [0.60, '#4a5a80', '#f09a5c', '#ff9a58', 1.9, '#b09a98', '#4a4030', 1.0, '#b0805e', 0.012, 1.1],
  [0.66, '#1c2440', '#7a4a48', '#d06a48', 0.4, '#5a5a78', '#1e1c18', 0.3, '#3a3240', 0.016, 1.1],
  [0.73, '#050a16', '#111a2c', '#8aa4d8', 0.4, '#34425e', '#101418', 0.34, '#0b1322', 0.021, 1.2],
  [0.95, '#050a16', '#131b2e', '#8aa4d8', 0.4, '#34425e', '#101418', 0.34, '#0b1322', 0.021, 1.2],
  [1.00, '#2a3456', '#c9846a', '#ffb48a', 0.9, '#8a8aa8', '#3a3428', 0.45, '#7a6a68', 0.014, 1.0],
];
const KC = KEYS.map(k => k.map(v => typeof v === 'string' ? new THREE.Color(v) : v));
const SUN_DIR = new THREE.Vector3(0.4, 0.8, 0.3);
const cA = new THREE.Color(), cB = new THREE.Color();
function darknessAt(t) { const N = 0.86; if (t < 0.07) return N * (1 - smooth(t / 0.07)); if (t < 0.55) return 0; if (t < 0.68) return N * smooth((t - 0.55) / 0.13); return N; }
function phaseName(t) { return t < 0.07 ? 'Amanecer' : t < 0.5 ? 'Día' : t < 0.68 ? 'Atardecer' : 'Noche'; }
function applyAtmosphere() {
  const t = G.dayT;
  let i = 0; while (i < KC.length - 2 && KC[i + 1][0] <= t) i++;
  const a = KC[i], b = KC[i + 1], k = smooth(clamp((t - a[0]) / (b[0] - a[0]), 0, 1));
  const col = (j, out) => out.copy(a[j]).lerp(b[j], k);
  col(1, sky.material.uniforms.top.value); col(2, sky.material.uniforms.horizon.value);
  col(3, sun.color); sun.intensity = lerp(a[4], b[4], k);
  col(5, hemi.color); col(6, hemi.groundColor); hemi.intensity = lerp(a[7], b[7], k) * (1 - 0.45 * G.indoor);
  col(8, scene.fog.color); scene.fog.density = lerp(a[9], b[9], k);
  renderer.toneMappingExposure = lerp(a[10], b[10], k);
  // sol (de día) o luna (de noche)
  const isDay = t < 0.67;
  if (isDay) { const u = t / 0.67, el = Math.max(0.06, Math.sin(u * Math.PI) * 0.95), az = lerp(-0.25, Math.PI + 0.25, u); SUN_DIR.set(Math.cos(az) * Math.cos(el), Math.sin(el), -0.55 * Math.cos(el) + 0.2).normalize(); }
  else SUN_DIR.set(-0.35, 0.85, -0.4).normalize();
  sky.material.uniforms.sunDir.value.copy(SUN_DIR);
  sky.material.uniforms.sunCol.value.copy(sun.color);
  sky.material.uniforms.sunVis.value = isDay ? clamp(sun.intensity / 2, 0.15, 1) : 0.25;
  // la luz direccional y su sombra siguen al jugador
  const fx = G.state === 'title' ? camera.position.x : P.x, fz = G.state === 'title' ? camera.position.z : P.z;
  sun.position.set(fx + SUN_DIR.x * 120, SUN_DIR.y * 120, fz + SUN_DIR.z * 120);
  sun.target.position.set(fx, 0, fz); sun.target.updateMatrixWorld();
  // ojos rojos más intensos de noche
  MAT.eye.color.setRGB(lerp(0.35, 2.2, G.dark / 0.86), lerp(0.05, 0.25, G.dark / 0.86), 0.05);
}
function updateFlashlight() {
  const on = P.light && P.battery > 0 && P.alive && !P.veh && G.state !== 'title';
  const flicker = P.battery < 12 && Math.random() < 0.12;
  const nd = G.dark / 0.86;
  flash.intensity = on && !flicker ? lerp(6, 90, nd) : 0;
  flash.visible = flash.intensity > 0;
  if (!flash.visible) return;
  P.model.rifle.updateMatrixWorld(true);
  P.model.muzzle.getWorldPosition(muzzleW);
  flash.position.copy(muzzleW);
  flash.target.position.copy(camTarget); flash.target.updateMatrixWorld();
}

// =====================================================================
// 3b. AUDIO PROCEDURAL
// =====================================================================
const Sfx = {
  ac: null, master: null, muted: false, noise: null, wind: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    try { this.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const ac = this.ac; this.master = ac.createGain(); this.master.gain.value = 0.55; this.master.connect(ac.destination);
    const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    const g = ac.createGain(); g.gain.value = 0.04; src.connect(f).connect(g).connect(this.master); src.start();
    this.wind = { g, f };
  },
  burst(dur, freq, type, vol, q = 1) { const ac = this.ac, s = ac.createBufferSource(); s.buffer = this.noise; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ac.createGain(), t = ac.currentTime; g.gain.setValueAtTime(Math.max(0.0002, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05); },
  tone(f0, f1, dur, type, vol) { const ac = this.ac, o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); g.gain.setValueAtTime(Math.max(0.0002, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05); },
  engine(v, on, bike) {
    if (!this.ac) return;
    if (!this.eng) {
      const ac = this.ac, o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 400; g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g).connect(this.master); o.start(); o2.start(); this.eng = { o, o2, f, g };
    }
    const t = this.ac.currentTime, e = this.eng, base = bike ? 55 : 34, fr = base + v * (bike ? 150 : 95);
    e.g.gain.setTargetAtTime(on && !this.muted ? 0.05 + 0.06 * v : 0, t, 0.08);
    e.o.frequency.setTargetAtTime(fr, t, 0.08); e.o2.frequency.setTargetAtTime(fr * 0.5, t, 0.08); e.f.frequency.setTargetAtTime(280 + v * 1100, t, 0.08);
  },
  play(n, v = 1) {
    if (!this.ac || this.muted || v <= 0.01) return;
    switch (n) {
      case 'shot': this.burst(0.45, 1700, 'lowpass', 0.95 * v); this.tone(150, 38, 0.3, 'sine', 0.75 * v); this.burst(0.9, 500, 'lowpass', 0.15 * v); break;
      case 'empty': this.tone(900, 700, 0.05, 'square', 0.08); break;
      case 'reload': this.burst(0.06, 3000, 'bandpass', 0.3, 4); setTimeout(() => this.burst(0.08, 2200, 'bandpass', 0.35, 4), 420); setTimeout(() => this.burst(0.05, 3400, 'bandpass', 0.3, 4), 900); break;
      case 'melee': this.burst(0.18, 1200, 'highpass', 0.25 * v); break;
      case 'hit': this.burst(0.12, 500, 'lowpass', 0.5 * v); this.tone(120, 60, 0.1, 'triangle', 0.3 * v); break;
      case 'growl': this.tone(rand(85, 125), rand(38, 55), 0.7, 'sawtooth', 0.09 * v); this.burst(0.5, 300, 'bandpass', 0.08 * v, 2); break;
      case 'screech': this.tone(rand(700, 900), rand(260, 380), 0.5, 'sawtooth', 0.1 * v); this.burst(0.35, 2500, 'bandpass', 0.15 * v, 3); break;
      case 'pickup': this.tone(660, 880, 0.08, 'sine', 0.15); setTimeout(() => this.tone(990, 1200, 0.08, 'sine', 0.12), 70); break;
      case 'hurt': this.tone(200, 90, 0.25, 'square', 0.13); this.burst(0.15, 800, 'lowpass', 0.3); break;
      case 'glass': this.burst(0.4, 5000, 'highpass', 0.4 * v); this.tone(2400, 1800, 0.2, 'triangle', 0.08 * v); break;
      case 'craft': this.burst(0.1, 1500, 'bandpass', 0.3, 2); setTimeout(() => this.tone(500, 700, 0.1, 'sine', 0.1), 120); break;
      case 'search': this.burst(0.15, 900, 'bandpass', 0.15, 2); break;
      case 'heal': this.tone(400, 600, 0.3, 'sine', 0.1); break;
      case 'click': this.tone(1400, 1200, 0.03, 'square', 0.05); break;
      case 'clink': this.tone(rand(1800, 2400), 1500, 0.06, 'triangle', 0.08 * v); break;
      case 'crash': this.burst(0.35, 900, 'lowpass', 0.7 * v); this.tone(110, 45, 0.25, 'square', 0.25 * v); this.burst(0.25, 3500, 'highpass', 0.15 * v); break;
      case 'door': this.burst(0.12, 700, 'lowpass', 0.45); this.tone(160, 90, 0.08, 'triangle', 0.2); break;
      case 'boom': this.burst(1.6, 420, 'lowpass', 1.1 * v); this.tone(90, 28, 0.9, 'sine', 0.9 * v); this.burst(0.5, 2500, 'highpass', 0.25 * v); setTimeout(() => this.burst(1.2, 200, 'lowpass', 0.35 * v), 120); break;
    }
  },
  ambience(nd) { if (this.wind) { this.wind.g.gain.value = this.muted ? 0 : 0.03 + nd * 0.05; this.wind.f.frequency.value = 420 - nd * 220; } },
};
const volAt = (x, z) => clamp(1 - dst(x, z, P.x, P.z) / 70, 0, 1);

// =====================================================================
// 7b. RECURSOS, FABRICACIÓN E INTERACCIÓN
// =====================================================================
const RECIPES = [
  { name: 'Vendaje', cost: { fiber: 3 }, desc: '+1 vendaje', icon: 'bandage', give: () => P.bandages++ },
  { name: 'Munición', cost: { scrap: 4 }, desc: '+5 balas', icon: 'ammo', give: () => { P.reserve += 5; } },
  { name: 'Batería', cost: { scrap: 3, fiber: 1 }, desc: '+45 % linterna', icon: 'battery', give: () => { P.battery = Math.min(100, P.battery + 45); } },
  { name: 'Señuelo', cost: { scrap: 2, fiber: 1 }, desc: '+1 botella', icon: 'decoy', give: () => P.decoys++ },
  { name: 'Granada', cost: { scrap: 3, fiber: 2 }, desc: '+1 granada', icon: 'grenade', give: () => P.grenades++ },
];
const RES = { scrap: 'chatarra', fiber: 'fibra' };
const canCraft = r => Object.entries(r.cost).every(([k, v]) => P[k] >= v);
function craft(i) {
  const r = RECIPES[i]; if (!r) return;
  if (!canCraft(r)) { toast(`Faltan materiales para ${r.name}`, '#ff8a6a'); Sfx.play('empty'); return; }
  for (const [k, v] of Object.entries(r.cost)) P[k] -= v;
  r.give(); Sfx.play('craft'); toast(`Fabricado: ${r.name} (${r.desc})`, '#bfe08a'); renderCraft();
}
function applyPickup(type) {
  let msg = '';
  switch (type) {
    case 'ammo': { const n = randi(4, 8); P.reserve += n; msg = `+${n} balas`; break; }
    case 'scrap': { const n = randi(2, 4); P.scrap += n; msg = `+${n} chatarra`; break; }
    case 'fiber': { const n = randi(2, 3); P.fiber += n; msg = `+${n} fibra`; break; }
    case 'bandage': P.bandages++; msg = '+1 vendaje'; break;
    case 'grenade': P.grenades++; msg = '+1 granada'; break;
    case 'battery': P.battery = Math.min(100, P.battery + 35); msg = '+35 % batería'; break;
  }
  toast(msg, '#f0e2a0'); Sfx.play('pickup');
}
function findInteractable() {
  let best = null, bd = 1e9;
  const nv = nearVehicle();
  if (nv) { best = { kind: 'veh', obj: nv, time: 0.35, label: nv.C.label }; bd = 0.6; }
  for (const c of WORLD.cars) {
    if (c.looted || Math.abs(c.x - P.x) > 5 || Math.abs(c.z - P.z) > 5 || Math.abs(c.y - P.y) > 1.2) continue;
    const dx = P.x - c.x, dz = P.z - c.z, co = Math.cos(c.ang), si = Math.sin(c.ang);
    const lx = dx * co - dz * si, lz = dx * si + dz * co, qx = clamp(lx, -2.15, 2.15), qz = clamp(lz, -0.95, 0.95);
    const d = Math.hypot(lx - qx, lz - qz);
    if (d < 1.3 && d < bd) { bd = d; best = { kind: 'car', obj: c, time: 1.5, label: 'Registrar auto' }; }
  }
  for (const p of WORLD.plants) {
    if (p.harvested || P.y > 1) continue; const d = dst(p.x, p.z, P.x, P.z);
    if (d < 1.8 && d < bd) { bd = d; best = { kind: 'plant', obj: p, time: 0.8, label: 'Recolectar fibra' }; }
  }
  return best;
}
function completeInteract(it) {
  if (it.kind === 'veh') { enterVehicle(it.obj); return; }
  if (it.kind === 'car') {
    it.obj.looted = true; G.cars++;
    carMesh.setColorAt(it.obj.i, it.obj.color.clone().multiplyScalar(0.45)); carMesh.instanceColor.needsUpdate = true;
    const got = [], s = randi(2, 4); P.scrap += s; got.push(`+${s} chatarra`);
    if (Math.random() < 0.55) { const a = randi(3, 7); P.reserve += a; got.push(`+${a} balas`); }
    if (Math.random() < 0.22) { P.bandages++; got.push('+1 vendaje'); }
    if (Math.random() < 0.2) { P.battery = Math.min(100, P.battery + 30); got.push('+30 % batería'); }
    if (Math.random() < 0.15) { P.decoys++; got.push('+1 botella'); }
    if (Math.random() < 0.2) { P.grenades++; got.push('+1 granada'); }
    toast('Auto: ' + got.join(', '), '#f0e2a0'); Sfx.play('pickup');
  } else {
    it.obj.harvested = true; const n = randi(2, 3); P.fiber += n;
    harvestMesh.setMatrixAt(it.obj.i, mtx(0, -50, 0)); harvestMesh.instanceMatrix.needsUpdate = true;
    toast(`+${n} fibra`, '#bfe08a'); Sfx.play('pickup');
  }
}

// =====================================================================
// 14. ENTRADA: táctil, teclado y ratón
// =====================================================================
const input = { mx: 0, mz: 0, run: false, joyRun: false, fire: false, use: false };
const keys = {};
const SENS = IS_TOUCH ? 0.0055 : 0.0024;
function look(dx, dy) {
  if (Math.abs(dx) + Math.abs(dy) > 0.5) CAM.lookT = G.time;
  const k = SENS * (P.aim ? 0.36 : 1);
  CAM.yaw -= dx * k; CAM.pitch = clamp(CAM.pitch + dy * k, -0.75, 0.95);
}
const ICONS = {
  fire: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>',
  aim: '<svg viewBox="0 0 24 24"><rect x="3" y="9" width="14" height="6" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M17 12h5M6 9V6h5v3" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
  reload: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
  melee: '<svg viewBox="0 0 24 24"><path d="M4 20l5-5M8 14l9-11 3 1-1 3-11 9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  crouch: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2.5" fill="currentColor"/><path d="M12 8v6l-4 3v4M12 14l4 2v5M8 11h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  use: '<svg viewBox="0 0 24 24"><path d="M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V3.5a1.5 1.5 0 0 1 3 0V11M14 11V5a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7S5 17 4.5 14l-1-3a1.5 1.5 0 0 1 2.8-1L8 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  grenade: '<svg viewBox="0 0 24 24"><ellipse cx="11" cy="14.5" rx="6.5" ry="7" fill="none" stroke="#9fd36a" stroke-width="2"/><path d="M8 11.5h6M7.5 15h7M8 18.5h6" stroke="#9fd36a" stroke-width="1.3"/><path d="M9 7.5V5h4v2.5M13 5.5l5-2 1 2.5-5 1.5" fill="none" stroke="#9fd36a" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  heal: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 9v7M8.5 12.5h7" stroke="#ff6a5a" stroke-width="2.4"/></svg>',
  decoy: '<svg viewBox="0 0 24 24"><path d="M10 2h4v4l2 3v12a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  light: '<svg viewBox="0 0 24 24"><path d="M3 9h9l6-4v14l-6-4H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M20 9l2-1M20 15l2 1M20 12h3" stroke="currentColor" stroke-width="1.6"/></svg>',
  exit: '<svg viewBox="0 0 24 24"><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  car: '<svg viewBox="0 0 24 24"><path d="M4 15l1.5-5h13L20 15M3 15h18v3H3zM7 10l1.5-3h7L17 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="7" cy="18.5" r="1.6" fill="currentColor"/><circle cx="17" cy="18.5" r="1.6" fill="currentColor"/></svg>',
  bag: '<svg viewBox="0 0 24 24"><path d="M6 8h12l1 13H5zM9 8V6a3 3 0 0 1 6 0v2M8 13h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  scrap: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="none" stroke="#b8b8b0" stroke-width="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2 2M16.4 16.4l2 2M5.6 18.4l2-2M16.4 7.6l2-2" stroke="#b8b8b0" stroke-width="2.4"/></svg>',
  fiber: '<svg viewBox="0 0 24 24"><path d="M8 21C8 13 6 8 4 4M12 21c0-8 0-12 1-17M16 21c0-7 2-11 5-15" fill="none" stroke="#9fd36a" stroke-width="2.2" stroke-linecap="round"/><path d="M6 15h12" stroke="#c9a35a" stroke-width="3"/></svg>',
  bandage: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="11" rx="2" fill="#e8e4d8"/><path d="M12 9.5v6M9 12.5h6" stroke="#c0392b" stroke-width="2.4"/></svg>',
  ammo: '<svg viewBox="0 0 24 24"><path d="M6 21V9l2-5 2 5v12zM14 21V9l2-5 2 5v12z" fill="#c9a24a"/></svg>',
  battery: '<svg viewBox="0 0 24 24"><rect x="7" y="4" width="10" height="17" rx="2" fill="none" stroke="#7fb6e0" stroke-width="2"/><path d="M10 2h4M13 8l-3 5h4l-3 5" stroke="#7fb6e0" stroke-width="2" fill="none"/></svg>',
};
function setupInput() {
  document.body.classList.toggle('touch', IS_TOUCH);
  const ic = { bFire: 'fire', bAim: 'aim', bReload: 'reload', bMelee: 'melee', bCrouch: 'crouch', bUse: 'use', bGrenade: 'grenade', bHeal: 'heal', bDecoy: 'decoy', bLight: 'light', bBag: 'bag' };
  for (const [id, k] of Object.entries(ic)) $(id).innerHTML = ICONS[k];
  $('bGrenade').insertAdjacentHTML('beforeend', '<b class="cnt" id="gCnt"></b>');
  for (const [id, t] of [['bHeal', 'Curar'], ['bDecoy', 'Señuelo'], ['bLight', 'Linterna'], ['bBag', 'Fabricar']]) $(id).insertAdjacentHTML('beforeend', `<span class="lb">${t}</span>`);
  $('bHeal').insertAdjacentHTML('beforeend', '<b class="cnt" id="hCnt"></b>');
  $('bLight').insertAdjacentHTML('beforeend', '<b class="cnt" id="lCnt"></b>');
  $('ctrlHelp').textContent = IS_TOUCH
    ? 'Joystick izquierdo para moverte (empújalo al borde para correr) · arrastra a la derecha para mirar · mantén el botón rojo para disparar.'
    : 'WASD mover · Ratón mirar · Clic disparar · Clic derecho apuntar · Shift correr · C agacharse · E usar / manejar · R recargar · F cuchillo · Q curar · G señuelo · T granada (mantén y suelta) · L linterna · Tab fabricar';

  // --- Teclado ---
  addEventListener('keydown', e => {
    if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    const first = !keys[e.code]; keys[e.code] = true;
    if (!first) return;
    if (G.state === 'title' && (e.code === 'Enter' || e.code === 'Space')) { startGame(); return; }
    if (G.state === 'over' && (e.code === 'Enter' || e.code === 'KeyR') && G.overT > 1.2) { startGame(); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); return; }
    if (G.state !== 'play') return;
    switch (e.code) {
      case 'KeyT': startGrenadeAim(); break;
      case 'KeyR': startReload(); break; case 'KeyQ': startHeal(); break; case 'KeyG': throwDecoy(); break;
      case 'KeyF': melee(); break; case 'KeyC': P.crouch = !P.crouch; break; case 'KeyL': toggleLight(); break;
      case 'Tab': toggleCraft(); break; case 'KeyM': Sfx.muted = !Sfx.muted; if (Sfx.master) Sfx.master.gain.value = Sfx.muted ? 0 : 0.55; toast(Sfx.muted ? 'Sonido desactivado' : 'Sonido activado'); break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': craft(+e.code.slice(5) - 1); break;
    }
  });
  addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyT') releaseGrenade(); });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; input.fire = false; input.use = false; if (P.gAim) { P.gAim = false; arcLine.visible = false; arcRing.visible = false; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'play') togglePause(); });

  // --- Ratón (PC): bloqueo del puntero si el navegador lo permite ---
  canvas.addEventListener('mousedown', e => {
    if (IS_TOUCH || G.state !== 'play') return;
    if (document.pointerLockElement !== canvas) { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* sin bloqueo: se mira moviendo el ratón */ } }
    if (e.button === 0) input.fire = true;
    if (e.button === 2) P.aim = true;
  });
  addEventListener('mouseup', e => { if (e.button === 0) input.fire = false; if (e.button === 2) P.aim = false; });
  addEventListener('mousemove', e => { if (!IS_TOUCH && G.state === 'play') look(clamp(e.movementX || 0, -120, 120), clamp(e.movementY || 0, -120, 120)); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('contextmenu', e => e.preventDefault());

  // --- Táctil: joystick dinámico a la izquierda, mirar a la derecha ---
  const zone = $('lookZone'), joy = $('joy'), knob = $('knob');
  const ptrs = new Map();
  const restJoy = () => { const r = innerHeight; joy.style.left = (100 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sal')) || 0)) + 'px'; joy.style.top = (r - 92) + 'px'; };
  restJoy(); addEventListener('resize', restJoy);
  zone.addEventListener('pointerdown', e => {
    e.preventDefault(); zone.setPointerCapture(e.pointerId);
    const left = e.clientX < innerWidth * 0.42;
    if (left && ![...ptrs.values()].some(p => p.kind === 'move')) {
      ptrs.set(e.pointerId, { kind: 'move', sx: e.clientX, sy: e.clientY });
      joy.style.left = e.clientX + 'px'; joy.style.top = e.clientY + 'px'; joy.classList.add('on');
    } else ptrs.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
  });
  zone.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    if (p.kind === 'move') {
      let dx = e.clientX - p.sx, dy = e.clientY - p.sy; const l = Math.hypot(dx, dy), R = 60;
      if (l > R) { dx = dx / l * R; dy = dy / l * R; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      input.mx = dx / R; input.mz = dy / R;
      input.joyRun = l > R * 1.25; joy.classList.toggle('run', input.joyRun);
    } else { look((e.clientX - p.x) * 1, (e.clientY - p.y) * 1); p.x = e.clientX; p.y = e.clientY; }
  });
  const end = e => {
    const p = ptrs.get(e.pointerId); if (!p) return; ptrs.delete(e.pointerId);
    if (p.kind === 'move') { input.mx = 0; input.mz = 0; input.joyRun = false; knob.style.transform = ''; joy.classList.remove('on', 'run'); restJoy(); }
  };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);

  // Botones: el de disparo también permite girar la cámara arrastrando
  const hold = (id, down, up, dragLook) => {
    const el = $(id); let last = null;
    el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); el.classList.add('press'); last = [e.clientX, e.clientY]; Sfx.init(); down && down(); });
    el.addEventListener('pointermove', e => { if (dragLook && last) { look(e.clientX - last[0], e.clientY - last[1]); last = [e.clientX, e.clientY]; } });
    const u = e => { el.classList.remove('press'); last = null; up && up(); };
    el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u);
  };
  hold('bFire', () => { input.fire = true; }, () => { input.fire = false; }, true);
  hold('bAim', () => { P.aim = !P.aim; $('bAim').classList.toggle('on', P.aim); });
  hold('bReload', startReload);
  hold('bGrenade', startGrenadeAim, releaseGrenade, true);
  hold('bMelee', melee);
  hold('bCrouch', () => { P.crouch = !P.crouch; });
  hold('bUse', () => { input.use = true; }, () => { input.use = false; });
  const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); Sfx.init(); fn(); });
  tap('bHeal', startHeal); tap('bDecoy', throwDecoy); tap('bLight', toggleLight); tap('bBag', toggleCraft);
  tap('bPause', togglePause); tap('bCraftX', toggleCraft);
  $('bStart').addEventListener('click', startGame);
  $('bResume').addEventListener('click', togglePause);
  $('bRetry').addEventListener('click', startGame);
}
function toggleLight() {
  if (P.battery <= 0) {
    if (autoCraft(2)) { P.light = true; toast('Pusiste una batería nueva (3 chatarra + 1 fibra)', '#7fb6e0'); return; }
    toast('Sin batería. Necesitas 3 chatarra + 1 fibra (botón Fabricar) o recoger una batería azul.', '#7fb6e0'); pulse('bBag'); Sfx.play('empty'); return;
  }
  P.light = !P.light; Sfx.play('click');
}
// fabrica una receta sin abrir el menú (si alcanzan los materiales)
function autoCraft(i) {
  const r = RECIPES[i]; if (!canCraft(r)) return false;
  for (const [k, v] of Object.entries(r.cost)) P[k] -= v;
  r.give(); Sfx.play('craft'); if (!$('craft').classList.contains('hidden')) renderCraft();
  return true;
}
function pulse(id) { const el = $(id); el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
function toggleCraft() { const el = $('craft'); el.classList.toggle('hidden'); if (!el.classList.contains('hidden')) renderCraft(); }
function togglePause() {
  if (G.state === 'play') { G.state = 'pause'; $('sPause').classList.remove('hidden'); input.fire = false; if (document.pointerLockElement) document.exitPointerLock(); }
  else if (G.state === 'pause') { G.state = 'play'; $('sPause').classList.add('hidden'); }
}
function renderCraft() {
  $('recipes').innerHTML = RECIPES.map((r, i) => `<button class="rc ${canCraft(r) ? '' : 'no'}" data-i="${i}">${ICONS[r.icon]}<span><b>${r.name}</b><small>${Object.entries(r.cost).map(([k, v]) => `${v} ${RES[k]}`).join(' + ')}</small></span><em>${r.desc}${IS_TOUCH ? '' : `<br><small>[${i + 1}]</small>`}</em></button>`).join('');
  $('recipes').querySelectorAll('.rc').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); craft(+b.dataset.i); }));
}

// =====================================================================
// 15. HUD
// =====================================================================
function toast(text, color = '#efe9d8') {
  const box = $('toasts'), el = document.createElement('div');
  el.className = 'toast panel'; el.textContent = text; el.style.color = color; box.appendChild(el);
  while (box.children.length > 4) box.removeChild(box.firstChild);
  setTimeout(() => { el.style.opacity = 0; setTimeout(() => el.remove(), 450); }, 3200);
}
const HUDC = {};
function setText(id, v) { if (HUDC[id] !== v) { HUDC[id] = v; $(id).textContent = v; } }
function setStyle(id, prop, v) { const k = id + prop; if (HUDC[k] !== v) { HUDC[k] = v; $(id).style[prop] = v; } }
let miniBase = null;
function buildMinimap() {
  const S = 260, c = mkCanvas(S, S), g = c.getContext('2d');
  g.fillStyle = '#2e3a22'; g.fillRect(0, 0, S, S);
  const X = x => x + CFG.HALF;
  g.fillStyle = '#4a4c4e';
  for (const x of AVE_X) g.fillRect(X(x - CORR), 0, CORR * 2, S);
  for (const z of STR_Z) g.fillRect(0, X(z - CORR), S, CORR * 2);
  for (const l of WORLD.lots) if (l.type === 'park') { g.fillStyle = '#28461c'; g.fillRect(X(l.x0), X(l.z0), l.x1 - l.x0, l.z1 - l.z0); } else if (l.type === 'ruin') { g.fillStyle = '#5a564c'; g.fillRect(X(l.x0), X(l.z0), l.x1 - l.x0, l.z1 - l.z0); }
  g.fillStyle = '#a89a80';
  for (const b of WORLD.buildings) if (!b.far && b.base === 0) g.fillRect(X(b.x0), X(b.z0), b.x1 - b.x0, b.z1 - b.z0);
  g.fillStyle = 'rgba(210,200,170,0.55)';
  for (const d of WORLD.deckRects) { const a = Math.max(d.a, -CFG.HALF), b = Math.min(d.b, CFG.HALF); if (d.axis === 'z') g.fillRect(X(d.c - d.half), X(a), d.half * 2, b - a); else g.fillRect(X(a), X(d.c - d.half), b - a, d.half * 2); }
  // edificios con interior: planta más oscura y puerta en ámbar
  for (const it of WORLD.interiors) {
    g.fillStyle = '#6d6252'; g.fillRect(X(it.ix0), X(it.iz0), it.ix1 - it.ix0, it.iz1 - it.iz0);
    g.fillStyle = '#ffc04a';
    if (it.side % 2 === 0) g.fillRect(X(it.dlo), X(it.side === 0 ? it.iz1 : it.iz0 - WALL_T) - 0.5, it.dhi - it.dlo, WALL_T + 1);
    else g.fillRect(X(it.side === 1 ? it.ix1 : it.ix0 - WALL_T) - 0.5, X(it.dlo), WALL_T + 1, it.dhi - it.dlo);
  }
  // rampas de subida a la autopista
  for (const r of RAMPS) {
    g.fillStyle = 'rgba(255,215,120,0.85)';
    const x0 = Math.min(r.bx, r.tx), z0 = Math.min(r.bz, r.tz), lx = Math.abs(r.tx - r.bx), lz = Math.abs(r.tz - r.bz);
    if (r.uz) g.fillRect(X(r.bx - r.w), X(z0), r.w * 2, lz); else g.fillRect(X(x0), X(r.bz - r.w), lx, r.w * 2);
    g.fillStyle = '#2a2a24'; g.beginPath();
    const cx = X((r.bx + r.tx) / 2), cz = X((r.bz + r.tz) / 2);
    g.moveTo(cx + r.ux * 5, cz + r.uz * 5); g.lineTo(cx - r.ux * 3 + r.uz * 3, cz - r.uz * 3 + r.ux * 3); g.lineTo(cx - r.ux * 3 - r.uz * 3, cz - r.uz * 3 - r.ux * 3); g.fill();
  }
  miniBase = c;
}
function drawMinimap() {
  const c = $('mini'), g = c.getContext('2d'), S = c.width, R = 60, sc = S / (R * 2);
  g.save(); g.clearRect(0, 0, S, S);
  g.translate(S / 2, S / 2); g.rotate(CAM.yaw); g.scale(sc, sc);
  g.drawImage(miniBase, -(P.x + CFG.HALF), -(P.z + CFG.HALF));
  for (const it of WORLD.pickups) if (d2(it.x, it.z, P.x, P.z) < 45 * 45) { g.fillStyle = '#ffd36a'; g.fillRect(it.x - P.x - 1, it.z - P.z - 1, 2, 2); }
  for (const v of VEH) { if (v === P.veh || d2(v.x, v.z, P.x, P.z) > 70 * 70) continue; g.save(); g.translate(v.x - P.x, v.z - P.z); g.rotate(-v.yaw); g.fillStyle = v.hp <= 0 ? '#555' : v.kind === 'car' ? '#6ab8ff' : '#7fe0c0'; g.fillRect(-v.C.hw - 0.4, -v.C.hl, (v.C.hw + 0.4) * 2, v.C.hl * 2); g.restore(); }
  for (const e of enemies) { if (e.dead) continue; const close = d2(e.x, e.z, P.x, P.z) < 30 * 30; if (e.state !== 'chase' && !close) continue; g.fillStyle = e.state === 'chase' ? '#ff4a3a' : 'rgba(255,180,80,.85)'; g.beginPath(); g.arc(e.x - P.x, e.z - P.z, 1.8, 0, 7); g.fill(); }
  g.restore();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(S / 2, S / 2 - 9); g.lineTo(S / 2 - 6, S / 2 + 7); g.lineTo(S / 2, S / 2 + 3); g.lineTo(S / 2 + 6, S / 2 + 7); g.closePath(); g.fill();
}
function updateHUD() {
  const hour = (G.dayT * 24 + 6) % 24, hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  setText('dayN', `DÍA ${G.day}`);
  setText('timeS', `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${G.phase}`);
  setStyle('timeS', 'color', G.dark > 0.4 ? '#8fb4e8' : '#e8b04a');
  setStyle('cycleMark', 'left', (G.dayT * 100).toFixed(1) + '%');
  const chasing = enemies.filter(e => !e.dead && e.state === 'chase').length;
  const sus = enemies.some(e => !e.dead && e.state !== 'chase' && e.alert > 0.3);
  let st, sc;
  if (chasing) { st = `DETECTADO (${chasing})`; sc = '#ff5a46'; } else if (sus) { st = 'SOSPECHAN'; sc = '#ffc04a'; } else if (P.vis < 0.5) { st = 'OCULTO'; sc = '#9fd36a'; } else { st = 'VISIBLE'; sc = '#efe9d8'; }
  setText('stTxt', st); setStyle('stealth', 'color', sc);
  setText('stSub', P.veh ? (P.veh.kind === 'car' ? 'Manejando' : 'En moto') : (P.crouch ? 'Agachado' : P.running ? 'Corriendo' : 'De pie') + (P.inGrass ? ' · hierba' : P.indoor ? ' · interior' : P.onDeck ? ' · autopista' : ''));
  setText('hpN', String(Math.ceil(P.hp)));
  setStyle('hpBar', 'width', P.hp + '%'); setStyle('stBar', 'width', P.stamina + '%'); setStyle('btBar', 'width', P.battery + '%');
  setStyle('stBar', 'background', P.exhausted ? '#7a6a3a' : '#d8b54a');
  setText('btL', P.light ? 'LINTERNA · ON' : 'LINTERNA · OFF'); setText('btN', Math.ceil(P.battery) + '%');
  const V = P.veh;
  if (HUDC.drv !== !!V) { HUDC.drv = !!V; document.body.classList.toggle('driving', !!V); $('bUse').innerHTML = ICONS[V ? 'exit' : 'use']; }
  if (V) {
    setText('ammoL', V.C.name); setText('mag', String(Math.round(Math.abs(V.speed) * 3.6))); setText('res', 'km/h');
    setStyle('mag', 'color', '#efe9d8'); setText('ammoState', `MOTOR ${Math.ceil(V.hp)}%`);
  } else {
    setText('ammoL', 'RIFLE'); setText('mag', String(P.mag)); setText('res', '/ ' + P.reserve);
    setStyle('mag', 'color', P.mag === 0 ? '#ff5a46' : '#efe9d8');
    setText('ammoState', P.reloadT > 0 ? 'RECARGANDO…' : P.healT > 0 ? 'VENDÁNDOTE…' : P.mag === 0 ? (P.reserve > 0 ? 'RECARGA' : 'SIN BALAS') : '');
  }
  const inv = `${chip('scrap', P.scrap)}${chip('fiber', P.fiber)}${chip('bandage', P.bandages)}${chip('decoy', P.decoys)}${chip('grenade', P.grenades)}`;
  if (HUDC.inv !== inv) { HUDC.inv = inv; $('inv').innerHTML = inv; }
  setText('gCnt', String(P.grenades)); setText('hCnt', String(P.bandages)); setText('lCnt', Math.ceil(P.battery) + '%');
  $('lCnt').classList.toggle('low', P.battery < 15); $('hCnt').classList.toggle('low', P.bandages === 0);
  setText('kills', `${G.kills} bajas`);
  const near = enemies.filter(e => !e.dead && d2(e.x, e.z, P.x, P.z) < 40 * 40).length;
  setText('threat', `${near} cerca`); setStyle('threat', 'color', near ? '#ff8a6a' : 'rgba(239,233,216,.62)');
  // interacción
  if (V && P.alive) {
    $('prompt').classList.remove('hidden'); setText('promptT', IS_TOUCH ? 'Toca ⇥ para bajar' : '[E] Bajar'); setStyle('promptP', 'width', '0%');
    $('bUse').classList.remove('hidden');
  } else if (P.interact && P.alive) {
    $('prompt').classList.remove('hidden');
    setText('promptT', IS_TOUCH ? `Mantén ✋ · ${P.interact.label}` : `[E] ${P.interact.label}`);
    setStyle('promptP', 'width', (P.interactT / P.interact.time * 100).toFixed(0) + '%');
    $('bUse').classList.remove('hidden');
  } else { $('prompt').classList.add('hidden'); $('bUse').classList.add('hidden'); }
  $('bLight').classList.toggle('on', P.light); $('bCrouch').classList.toggle('on', P.crouch); $('bAim').classList.toggle('on', P.aim);
  // mira
  const spread = (P.aim ? 3 : 7) + (P.moving ? 5 : 0) + (P.fireT > 0 ? 6 : 0);
  setStyle('chL', 'transform', `translateX(${-spread - 9}px)`); setStyle('chR', 'transform', `translateX(${spread}px)`);
  setStyle('chT', 'transform', `translateY(${-spread - 9}px)`); setStyle('chB', 'transform', `translateY(${spread}px)`);
  $('hurt').style.opacity = Math.max(G.hurt, P.hp < 30 ? (0.25 + 0.15 * Math.sin(G.time * 5)) * (1 - P.hp / 30) : 0);
  drawMinimap();
}
const chip = (k, n) => `<span class="chip ${n ? '' : 'zero'}">${ICONS[k === 'decoy' ? 'decoy' : k]}${n}</span>`;

// =====================================================================
// 16. ESTADOS Y BUCLE PRINCIPAL
// =====================================================================
const G = { state: 'loading', time: 0, dayT: CFG.START_TIME, day: 1, dark: 0, phase: 'Día', kills: 0, cars: 0, shake: 0, hurt: 0, spawnT: 0, flowT: 0, overT: 0, flashT: 0, titleT: 0, lastPhase: null, flags: {}, indoor: 0 };
P.model = null;

function startGame() {
  Sfx.init();
  if (IS_TOUCH) {
    try { const r = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } catch (e) { /* no permitido */ }
    try { const r = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (r && r.catch) r.catch(() => {}); } catch (e) { /* no permitido */ }
  }
  for (const e of enemies) removeEnemy(e); enemies = [];
  for (const d of decoys) scene.remove(d.m); decoys.length = 0;
  for (const g of grenades) scene.remove(g.m); grenades.length = 0; arcLine.visible = false; arcRing.visible = false;
  puffs.length = 0; sparks.length = 0;
  resetVehicles(); resetPlayer();
  for (const c of WORLD.cars) { c.looted = false; carMesh.setColorAt(c.i, c.color); }
  carMesh.instanceColor.needsUpdate = true;
  WORLD.plants.forEach(p => { p.harvested = false; harvestMesh.setMatrixAt(p.i, mtx(p.x, 0, p.z, p.i, 0, 0, 1.8, 1.5, 1.8)); });
  harvestMesh.instanceMatrix.needsUpdate = true;
  seedLoot();
  Object.assign(G, { state: 'play', time: 0, day: 1, kills: 0, cars: 0, shake: 0, hurt: 0, spawnT: 3, flowT: 0, overT: 0, lastPhase: null, flags: {} });
  G.dayT = CFG.START_TIME;
  ['sTitle', 'sOver', 'sPause', 'craft'].forEach(id => $(id).classList.add('hidden'));
  $('hud').classList.remove('hidden');
  P.model.root.visible = true;
  for (let i = 0; i < 4; i++) trySpawn(40);
  // nidos: algunos infectados duermen dentro de los edificios
  const nests = WORLD.interiors.filter(it => dst((it.ix0 + it.ix1) / 2, (it.iz0 + it.iz1) / 2, P.x, P.z) > 30).sort(() => Math.random() - 0.5).slice(0, 5);
  for (const it of nests) {
    for (let t = 0; t < 12; t++) { const x = rand(it.ix0 + 1, it.ix1 - 1), z = rand(it.iz0 + 1, it.iz1 - 1); if (!blocked(x, z, 0.5)) { const e = makeEnemy(x, z, Math.random() < 0.2); e.state = 'dormant'; enemies.push(e); break; } }
  }
  toast('Día 1 — Explora y reúne recursos antes de que caiga la noche.', '#e8b04a');
  setTimeout(() => { if (G.state === 'play') toast('Sube a la autopista por el tramo derrumbado. Las puertas de los edificios están en el mapa.', '#efe9d8'); }, 4200);
  if (IS_TOUCH) setTimeout(() => toast('Joystick: moverte · Arrastra a la derecha: mirar', '#efe9d8'), 1500);
}
function updateTime(dt) {
  G.time += dt;
  const total = CFG.START_TIME + G.time / CFG.DAY_LENGTH;
  G.dayT = total % 1;
  const day = Math.floor(total - 0.06) + 1;
  if (day > G.day) { G.day = day; toast(`Amanece. Sobreviviste la noche — DÍA ${day}`, '#e8b04a'); Sfx.play('heal'); }
  G.dark = darknessAt(G.dayT);
  const ph = phaseName(G.dayT);
  if (ph !== G.lastPhase) {
    if (G.lastPhase !== null) {
      if (ph === 'Atardecer') toast('El sol se pone. Prepárate: munición, vendajes, batería.', '#ffb070');
      if (ph === 'Noche') { toast('Cae la noche. Ellos despiertan…', '#ff7a6a'); Sfx.play('screech', 0.5); }
    }
    G.phase = ph; G.lastPhase = ph;
  }
}
function updateTitle(dt) {
  G.titleT += dt;
  G.dayT = 0.47; G.dark = 0;
  const t = G.titleT * 0.04;
  CAM.yaw = Math.sin(t) * 0.35; CAM.pitch = -0.04 + Math.sin(t * 1.7) * 0.03;
  const z = START.z + 6 - ((G.titleT * 1.2) % 60);
  camera.position.set(3 + Math.sin(t * 2) * 1.5, 2.2, z);
  const cp = Math.cos(CAM.pitch);
  camTarget.set(camera.position.x - Math.sin(CAM.yaw) * cp * 10, camera.position.y - Math.sin(CAM.pitch) * 10, camera.position.z - Math.cos(CAM.yaw) * cp * 10);
  camera.lookAt(camTarget); sky.position.copy(camera.position);
  P.x = camera.position.x; P.z = camera.position.z;
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  U.time.value += dt;
  if (G.state === 'loading') return;
  if (G.state === 'title') { updateTitle(dt); applyAtmosphere(); updateFx(dt); renderer.render(scene, camera); return; }
  if (G.state === 'pause') { Sfx.engine(0, false); renderer.render(scene, camera); return; }
  if (G.state === 'over') { G.overT += dt; if (G.overT > 1.2 && $('sOver').classList.contains('hidden')) showOver(); }
  updateTime(dt);
  if (G.state === 'play') {
    input.mx = IS_TOUCH ? input.mx : (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    input.mz = IS_TOUCH ? input.mz : (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
    input.run = !!(keys.ShiftLeft || keys.ShiftRight);
    if (!IS_TOUCH) input.use = !!keys.KeyE;
    updatePlayer(dt); updateSpawner(dt);
  }
  updateVehicles(dt);
  updateDecoys(dt);
  updateGrenades(dt);
  updateEnemies(dt);
  animatePlayer(dt);
  updateCamera(dt);
  updateGrenadeAim();
  G.indoor = lerp(G.indoor, interiorAt(camera.position.x, camera.position.z, camera.position.y - 1.6) ? 1 : 0, Math.min(1, dt * 3));
  applyAtmosphere();
  updateFlashlight();
  updateFx(dt);
  for (const it of WORLD.pickups) { it.body.position.y = 0.3 + Math.sin(G.time * 3 + it.ph) * 0.06; it.body.rotation.y += dt; it.ring.material.opacity = 0.35 + 0.3 * Math.sin(G.time * 4 + it.ph); }
  G.shake *= Math.exp(-dt * 9); G.hurt = Math.max(0, G.hurt - dt * 1.4);
  Sfx.ambience(G.dark / 0.86);
  updateHUD();
  adaptResolution(dt);   // antes de dibujar: así el cambio de tamaño nunca muestra un cuadro vacío
  renderer.render(scene, camera);
}
// Resolución adaptativa: si el celular no llega a ~35 fps, baja la resolución interna
const AR = { acc: 0, n: 0, dpr: Math.min(window.devicePixelRatio || 1, Q.dpr) };
function adaptResolution(dt) {
  AR.acc += dt; AR.n++;
  if (AR.acc < 2) return;
  const avg = AR.acc / AR.n; AR.acc = 0; AR.n = 0;
  let next = AR.dpr;
  if (avg > 1 / 33 && AR.dpr > 0.75) next = Math.max(0.75, AR.dpr - 0.15);
  else if (avg < 1 / 55 && AR.dpr < Math.min(window.devicePixelRatio || 1, Q.dpr)) next = Math.min(Q.dpr, AR.dpr + 0.1);
  if (next !== AR.dpr) { AR.dpr = next; renderer.setPixelRatio(next); resize(); }
}
function showOver() {
  const m = Math.floor(G.time / 60), s = Math.floor(G.time % 60);
  $('overStats').innerHTML = `Llegaste al día ${G.day} · ${m} min ${String(s).padStart(2, '0')} s<br>Infectados eliminados: ${G.kills} · Autos registrados: ${G.cars}`;
  $('sOver').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// Arranque: generación en diferido para que se vea "Generando la ciudad…"
function boot() {
  resize();
  setupInput();
  requestAnimationFrame(() => setTimeout(() => {
    buildTextures(); buildMaterials(); buildLootAssets();
    generateCity(20260614);
    buildVehicles();
    for (const r of RAMPS) { r.flow = new Int16Array(NAV.n * NAV.n); computeFlow(r.bx - r.ux * 1.5, r.bz - r.uz * 1.5, r.flow, 400); }
    buildFx(); buildGrenadeFx(); buildMinimap();
    P.model = makeSurvivor(); P.model.root.visible = false;
    camera.position.set(START.x, 2, START.z + 4);
    G.state = 'title';
    $('loading').classList.add('hidden'); $('bStart').classList.remove('hidden');
    // pre-compila sombreadores para evitar tirones al empezar
    renderer.compile(scene, camera);
  }, 30));
  requestAnimationFrame(frame);
}
// Gancho de pruebas: window.__game.setTime(0.8) → noche
window.__game = { blocked, colEach, VEH, enterVehicle, leaveVehicle, updateVehicles, camera, WORLD, RAMPS, input, surfaceAt, startGrenadeAim, releaseGrenade, grenades,
  // avanza la simulación sin dibujar (pruebas automáticas)
  sim(sec, dt = 1 / 30) { for (let t = 0; t < sec; t += dt) { G.time += dt; if (G.state === 'play') updatePlayer(dt); updateVehicles(dt); updateGrenades(dt); updateEnemies(dt); animatePlayer(dt); updateCamera(dt); } },
  spawnAt: (x, z, brute) => { const e = makeEnemy(x, z, brute); enemies.push(e); return e; }, G, P, get enemies() { return enemies; }, start: () => startGame(), setTime(t) { G.time += (((t - G.dayT) % 1 + 1) % 1) * CFG.DAY_LENGTH; }, CAM, renderer };
boot();
})();
