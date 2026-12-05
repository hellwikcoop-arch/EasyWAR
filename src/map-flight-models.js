// Процедурні 3D-моделі цілей шару МУЛЯЖ-ПЛАНШЕТ для 3D-карти: Шахед, реактивний Шахед, крилата й балістична ракети,
// КАБ, літак, розвідувальний БпЛА, FPV. Розміри в метрах, близькі до справжніх; ніс дивиться вздовж +Z, верх — +Y.
// Моделі умовні: силует і пропорції типу, без дрібних деталей. Карта масштабує їх, щоб їх було видно здалеку.
import {
  AdditiveBlending, Box3, BoxGeometry, CircleGeometry, ConeGeometry, DoubleSide, ExtrudeGeometry,
  Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, Shape, SphereGeometry, Vector2, Vector3,
} from 'three';

const mats = new Map();
function mat(color, extra = {}){
  const key = color + JSON.stringify(extra);
  if (!mats.has(key)) mats.set(key, new MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25, ...extra }));
  return mats.get(key);
}
const glow = (color, opacity) => new MeshBasicMaterial({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });

/** Тіло обертання вздовж Z: profile — пари [z, радіус] від хвоста до носа. */
function body(profile, m, seg = 20){
  const pts = profile.map(([z, r]) => new Vector2(Math.max(r, 0.0001), z));
  const g = new LatheGeometry(pts, seg);
  g.rotateX(Math.PI / 2);   // вісь Y лате → Z, ніс у +Z
  return new Mesh(g, m);
}
/** Пласка деталь у площині XZ (крило, стабілізатор): outline — точки [x, z], товщина t. */
function plate(outline, t, m, y = 0){
  const s = new Shape(outline.map(([x, z]) => new Vector2(x, z)));
  const g = new ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
  g.rotateX(Math.PI / 2); g.translate(0, y + t / 2, 0);
  return new Mesh(g, m);
}
/** Вертикальна деталь у площині YZ (кіль, вінглет): outline — точки [z, y], зсув x. */
function fin(outline, t, m, x = 0){
  const s = new Shape(outline.map(([z, y]) => new Vector2(z, y)));
  const g = new ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); g.translate(x + t / 2, 0, 0);
  return new Mesh(g, m);
}
const mirror = pts => pts.map(([x, z]) => [-x, z]).reverse();
/** Гвинт: дві лопаті й напівпрозорий диск, що крутиться (видно «розмиття» обертання). */
function propeller(z, r, color){
  const g = new Group(); g.position.z = z;
  const blade = new BoxGeometry(r * 2, r * 0.16, 0.02);
  g.add(new Mesh(blade, mat(color)));
  const disc = new Mesh(new CircleGeometry(r, 24), new MeshBasicMaterial({ color: '#c8ccd2', transparent: true, opacity: 0.18, depthWrite: false, side: DoubleSide }));
  g.add(disc);
  return g;
}
/** Факел двигуна: конус із адитивним світінням за соплом (-Z). */
function flame(z, r, len, color = '#ffb347'){
  const g = new Group();
  const outer = new Mesh(new ConeGeometry(r, len, 14, 1, true), glow(color, 0.55)); outer.rotation.x = -Math.PI / 2; outer.position.z = z - len / 2;
  const inner = new Mesh(new ConeGeometry(r * 0.5, len * 0.6, 12, 1, true), glow('#fff6d8', 0.85)); inner.rotation.x = -Math.PI / 2; inner.position.z = z - len * 0.3;
  const core = new Mesh(new SphereGeometry(r * 0.9, 12, 8), glow(color, 0.5)); core.position.z = z;
  g.add(outer, inner, core);
  return g;
}

function shahed(jet){
  const g = new Group(), dark = mat(jet ? '#3b3f45' : '#2a2c30'), edge = mat('#45484e');
  const L = jet ? 3.6 : 3.5, half = L / 2;
  g.add(body([[-half, 0.12], [-half + 0.3, 0.2], [half - 0.9, 0.21], [half - 0.35, 0.17], [half, 0.02]], dark));
  const span = jet ? 1.1 : 1.25;
  const wing = [[0.18, half - 1.1], [span, -half + 0.3], [span, -half + 0.05], [0.18, -half + 0.35]];
  g.add(plate([...wing, ...mirror(wing)], 0.05, dark));
  for (const sx of [-1, 1]) g.add(fin([[-half + 0.05, -0.18], [-half + 0.55, -0.18], [-half + 0.3, 0.38], [-half + 0.05, 0.38]], 0.03, edge, sx * span));
  const out = { group: g, span: span * 2, length: L, trail: null, spin: null, flame: null };
  if (jet){
    const pod = body([[-half - 0.05, 0.13], [-half + 0.1, 0.15], [-half + 1.2, 0.15], [-half + 1.45, 0.06]], mat('#55595f'));
    pod.position.y = 0.3; g.add(pod);
    const f = flame(-half - 0.05, 0.12, 1.2); f.position.y = 0.3; g.add(f); out.flame = f;
    out.trail = { color: [0.82, 0.84, 0.88], alpha: 0.35, life: 4, width: 0.35, y: 0.3 };
  } else {
    const p = propeller(-half - 0.06, 0.38, '#1b1c1f'); g.add(p); out.spin = p;
  }
  return out;
}
function cruise(){
  const g = new Group(), m = mat('#8b9096'), d = mat('#5c6167');
  g.add(body([[-3.7, 0.22], [-3.4, 0.36], [2.6, 0.37], [3.4, 0.26], [3.75, 0.02]], m));
  const w = [[0.3, 0.6], [1.6, 0.3], [1.6, -0.1], [0.3, -0.15]];
  g.add(plate([...w, ...mirror(w)], 0.05, m, -0.05));
  for (const a of [0, 1, 2]){ const t = fin([[-3.65, 0], [-3.0, 0], [-3.45, 0.62], [-3.7, 0.62]], 0.04, d); t.rotation.z = a * (2 * Math.PI / 3); g.add(t); }
  const eng = body([[-3.75, 0.14], [-3.5, 0.17], [-2.4, 0.17], [-2.2, 0.06]], d); eng.position.y = -0.42; g.add(eng);
  const f = flame(-3.75, 0.1, 0.8, '#ffc870'); f.position.y = -0.42; g.add(f);
  return { group: g, span: 3.2, length: 7.5, trail: { color: [0.86, 0.88, 0.92], alpha: 0.22, life: 3, width: 0.3, y: -0.42 }, spin: null, flame: f };
}
function ballistic(){
  const g = new Group(), m = mat('#7c8471'), l = mat('#c9cbc4');
  g.add(body([[-3.65, 0.42], [-3.4, 0.46], [1.6, 0.46], [2.8, 0.36], [3.4, 0.18], [3.65, 0.02]], m));
  const nose = body([[1.6, 0.461], [2.8, 0.361], [3.4, 0.181], [3.66, 0.02]], l); g.add(nose);
  for (let a = 0; a < 4; a++){ const t = fin([[-3.6, 0.4], [-2.6, 0.4], [-3.2, 1.05], [-3.65, 1.05]], 0.05, m); t.rotation.z = Math.PI / 4 + a * Math.PI / 2; g.add(t); }
  const f = flame(-3.65, 0.42, 3, '#ffd27a'); g.add(f);
  return { group: g, span: 2.1, length: 7.3, trail: { color: [0.95, 0.95, 0.95], alpha: 0.55, life: 7, width: 1.1, y: 0 }, spin: null, flame: f };
}
function kab(){
  const g = new Group(), m = mat('#4f5b3c'), d = mat('#3a3f36');
  g.add(body([[-1.25, 0.12], [-0.8, 0.2], [0.6, 0.21], [1.1, 0.12], [1.25, 0.02]], m));
  const w = [[0, 0.25], [1.25, 0.05], [1.25, -0.08], [0, 0.05]];
  g.add(plate([...w, ...mirror(w)], 0.03, d, 0.26));
  for (let a = 0; a < 4; a++){ const t = fin([[-1.25, 0.1], [-0.85, 0.1], [-1.05, 0.42], [-1.25, 0.42]], 0.03, d); t.rotation.z = Math.PI / 4 + a * Math.PI / 2; g.add(t); }
  return { group: g, span: 2.5, length: 2.5, trail: null, spin: null, flame: null };
}
function plane(){
  const g = new Group(), m = mat('#7f8b93'), d = mat('#58636b');
  g.add(body([[-11, 0.6], [-9, 1.0], [4, 1.05], [8, 0.75], [11.5, 0.05]], m));
  const w = [[1.0, 2.5], [7.3, -3.2], [7.3, -4.3], [1.0, -4.0]];
  g.add(plate([...w, ...mirror(w)], 0.18, m));
  const h = [[0.6, -7.6], [3.4, -10.2], [3.4, -11], [0.6, -10.8]];
  g.add(plate([...h, ...mirror(h)], 0.12, d));
  for (const sx of [-1.3, 1.3]) g.add(fin([[-10.8, 0.6], [-7.6, 0.6], [-9.6, 4.2], [-11, 4.2]], 0.12, d, sx));
  const flames = new Group();
  for (const sx of [-0.7, 0.7]){ const f = flame(-11, 0.45, 2.6, '#ff9f45'); f.position.x = sx; flames.add(f); }
  g.add(flames);
  return { group: g, span: 14.7, length: 22.5, trail: { color: [0.95, 0.96, 0.98], alpha: 0.4, life: 6, width: 1.6, y: 0 }, spin: null, flame: flames };
}
function uav(){
  const g = new Group(), m = mat('#9aa08f'), d = mat('#6d7264');
  g.add(body([[-0.9, 0.04], [-0.6, 0.1], [0.6, 0.11], [0.9, 0.05]], m));
  g.add(plate([[1.55, 0.25], [1.55, 0.05], [-1.55, 0.05], [-1.55, 0.25]], 0.03, m, 0.08));
  g.add(fin([[-0.9, 0], [-0.65, 0], [-0.8, 0.3], [-0.95, 0.3]], 0.02, d));
  const p = propeller(0.93, 0.2, '#222'); g.add(p);
  return { group: g, span: 3.1, length: 1.8, trail: null, spin: p, flame: null };
}
function fpv(){
  const g = new Group(), m = mat('#2d3034');
  g.add(new Mesh(new BoxGeometry(0.06, 0.04, 0.12), m));
  const props = new Group();
  for (const [x, z] of [[0.11, 0.11], [-0.11, 0.11], [0.11, -0.11], [-0.11, -0.11]]){
    const arm = new Mesh(new BoxGeometry(0.16, 0.012, 0.016), m); arm.position.set(x / 2, 0, z / 2); arm.rotation.y = Math.atan2(z, x); g.add(arm);
    const disc = new Mesh(new CircleGeometry(0.065, 16), new MeshBasicMaterial({ color: '#cfd3d8', transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(x, 0.02, z); props.add(disc);
  }
  g.add(props);
  return { group: g, span: 0.32, length: 0.3, trail: null, spin: null, flame: null };
}

const BUILD = { shahed: () => shahed(false), jetshahed: () => shahed(true), cruise, ballistic, kab, plane, uav, fpv };
/** Типи моделей, які вміє будувати карта. */
export const FLIGHT_MODELS = Object.keys(BUILD);

// Справжні моделі з ангара easyWIKI (CC BY 4.0, автори — src/models/CREDITS.md і підпис карти): поки файл вантажиться
// або якщо його не прочитано, летить процедурна модель; після завантаження її корпус ховається, а факел, слід і диск гвинта
// лишаються. yaw повертає ніс файлу в +Z, flameY — висота сопла справжньої моделі.
export const FLIGHT_GLB = {
  shahed: { file: 'geran-2.glb', yaw: Math.PI },
  jetshahed: { file: 'geran-3.glb', yaw: Math.PI, flameY: 0 },
  uav: { file: 'orlan-10.glb', yaw: 0 },
};
let glbBase = './map-assets/flight/';
const glbTemplates = new Map();   // kind → Promise<Object3D|null>
const glbReady = new Map();       // kind → Object3D (коли завантажено)
const glbWaiting = new Map();     // kind → Set<out>, що чекають на файл
/** Каталог файлів моделей (тести й інші сторінки). */
export function setFlightModelBase(base){ glbBase = base; }

/** Ставить копію справжньої моделі в out.group замість процедурного корпусу; true, якщо поставила. */
export function attachFlightGlb(out, kind, src){
  const cfg = FLIGHT_GLB[kind];
  if (!cfg || !src || out.glb) return false;
  for (const o of out.group.children){
    if (o === out.flame) continue;
    if (o === out.spin){ if (o.children[0]) o.children[0].visible = false; continue; }   // лопать ховаємо, «розмиття» диска лишаємо
    o.visible = false;
  }
  const m = src.clone(true);
  m.traverse(o => { if (o.isMesh) o.userData.shared = true; });   // геометрію й матеріали ділять усі копії: карта їх не звільняє
  m.rotation.y = cfg.yaw;
  m.updateMatrixWorld(true);
  const box = new Box3().setFromObject(m), size = box.getSize(new Vector3()), c = box.getCenter(new Vector3());
  const k = out.length / Math.max(size.z, 1e-6);
  m.scale.setScalar(k);
  m.position.set(-c.x * k, -c.y * k, -c.z * k);
  out.group.add(m); out.glb = m;
  if (cfg.flameY !== undefined){
    if (out.flame) out.flame.position.y = cfg.flameY;
    if (out.trail) out.trail = { ...out.trail, y: cfg.flameY };
  }
  return true;
}

function loadGlb(kind){
  if (glbTemplates.has(kind)) return glbTemplates.get(kind);
  const cfg = FLIGHT_GLB[kind];
  const p = Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ]).then(([{ GLTFLoader }, { MeshoptDecoder }]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(glbBase + cfg.file))
    .then(g => g.scene, () => null)
    .then(scene => {
      if (scene) glbReady.set(kind, scene);
      const wait = glbWaiting.get(kind); glbWaiting.delete(kind);
      if (scene && wait) for (const out of wait) if (out.group.parent) attachFlightGlb(out, kind, scene);
      return scene;
    });
  glbTemplates.set(kind, p);
  return p;
}

/** Нова модель: { group, span — розмах у метрах, length — довжина, trail — параметри сліду або null, spin — гвинт, flame — факел }.
 *  Для Шахеда, реактивного Шахеда й БпЛА процедурну модель згодом заступає справжня (options.glb === false — лише процедурна). */
export function buildFlightModel(kind, options = {}){
  const key = BUILD[kind] ? kind : 'uav';
  const out = BUILD[key]();
  if (options.glb !== false && FLIGHT_GLB[key]){
    const ready = glbReady.get(key);
    if (ready) attachFlightGlb(out, key, ready);
    else {
      if (!glbWaiting.has(key)) glbWaiting.set(key, new Set());
      glbWaiting.get(key).add(out);
      loadGlb(key);
    }
  }
  return out;
}
