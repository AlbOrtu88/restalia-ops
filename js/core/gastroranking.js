// Gastroranking (reseñas y reputación online). La app solo LEE y nunca responde reseñas ni cambia nada allí.
// · Enlaces directos al panel web clásico (restalia.gastroranking.pro) con la sesión que Alberto tenga iniciada.
//   El panel nuevo (restalia-new) no funcionaba bien para Alberto (30-nov-2026).
// · Con «Conectar», el backend guarda un token de solo lectura y la app pide datos a /api/gastroranking/get.
// Rutas del panel clásico comprobadas el 30-nov-2026 en su código público: /global/home/<código>,
// donde <código> es «<id>-N» para una zona del árbol y «<id>-C» para un local.
import { norm, esc } from './utils.js';
import { icon } from './ui.js';
import { request } from '../adapters/backend.js';
import { iflaresNombre, iflaresIdFor, IFLARES_LOCALES } from './iflares.js';

export const GR_WEB = 'https://restalia.gastroranking.pro';
/** Árbol y zona del enlace de Alberto (30-nov-2026): su cartera dentro del árbol 2. */
export const GR_TREE = 2;
export const GR_NODE = 13539;
const MAP_KEY = 'restalia.gastroranking.map.v1';

export const grNodeUrl = (node = GR_NODE) => `${GR_WEB}/global/home/${encodeURIComponent(node)}-N`;
export const grCenterUrl = (center) => `${GR_WEB}/global/home/${encodeURIComponent(center)}-C`;

// ---------- Emparejar locales de la app con locales de Gastroranking ----------
export const loadMap = () => { try { return JSON.parse(localStorage.getItem(MAP_KEY)) || {}; } catch { return {}; } };
export const saveMap = (m) => { try { localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch { /* sin espacio */ } };

const clave = (t) => norm(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();
/** Locales (no zonas) de un árbol (los locales van en «centers», las zonas en «children») de Gastroranking: [{ id, name }]. Un local no trae «level»; una zona sí. */
export function flattenTree(tree, treeId = null) {
  const out = [];
  const walk = (arr) => (Array.isArray(arr) ? arr : []).forEach((n) => {
    if (!n || typeof n !== 'object') return;
    if (n.level === undefined || n.level === null) { const id = n.center_id ?? n.id; if (id != null) out.push({ id: String(id), name: String(n.name || n.center_name || id), tree: treeId }); }
    // Igual que el panel: los locales cuelgan de «centers» y las subzonas de «children».
    walk(n.centers);
    walk(n.children);
  });
  walk(Array.isArray(tree) ? tree : tree?.results || tree?.children || [tree]);
  return out.filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i);
}

/** Código Restalia de un local de la app (0032, BL0037, CLS2105…): el suyo o, si no lo tiene, el de la cartera de iFlares. */
export function codigoLocal(l) {
  const c = String(l?.codigo ?? '').trim().toUpperCase();
  if (c) return /^\d+$/.test(c) ? c.padStart(4, '0') : c;
  const id = iflaresIdFor(l);
  return IFLARES_LOCALES.find((x) => x[2] === id)?.[0] || '';
}
/** En Gastroranking cada local empieza por su código: «0441 VIA DOS CASTILLAS (POZUELO DE ALARCON)». */
export const codigoCentro = (c) => (String(c?.name || '').trim().match(/^([A-Z]{0,4}\d{3,5})\b/i)?.[1] || '').toUpperCase();

/** Busca el local de Gastroranking de un local de la app: emparejado a mano, por código Restalia o, si no, por nombre. */
export function matchCenter(l, centers, map = loadMap()) {
  if (!l) return null;
  if (map[l.id]) return centers.find((c) => c.id === String(map[l.id])) || { id: String(map[l.id]), name: l.nombre };
  const cod = codigoLocal(l);
  const porCodigo = cod && centers.find((c) => codigoCentro(c) === cod);
  if (porCodigo) return porCodigo;
  const names = [l.nombre, iflaresNombre(l)].filter(Boolean).map(clave);
  return centers.find((c) => names.includes(clave(c.name)))
    || centers.find((c) => names.some((n) => n.length > 12 && (clave(c.name).includes(n) || n.includes(clave(c.name)))))
    || null;
}

// ---------- Lectura (con caché en memoria mientras la app está abierta) ----------
const cache = new Map();
export async function grGet(path, params = {}, { fresh = false } = {}) {
  const q = new URLSearchParams({ path });
  Object.entries(params).forEach(([k, v]) => { if (v != null && v !== '') q.append(k, String(v)); });
  const key = q.toString();
  if (!fresh && cache.has(key) && Date.now() - cache.get(key).at < 5 * 6e4) return cache.get(key).data;
  const data = await request(`/gastroranking/get?${key}`, { system: 'Gastroranking', timeout: 30000 });
  cache.set(key, { at: Date.now(), data });
  return data;
}
export const clearCache = () => cache.clear();

let statusP = null;
export function grStatus(fresh = false) {
  if (fresh || !statusP) statusP = request('/gastroranking/status', { system: 'Gastroranking' }).catch(() => ({ connected: false }));
  return statusP;
}
/** Árboles que ve Alberto (cada marca puede estar en uno distinto: 100M/MLS, CLS, TGB…). */
export async function grTrees(fresh = false) {
  const info = await grGet('user_info', {}, { fresh }).catch(() => null);
  const trees = (Array.isArray(info?.trees) ? info.trees : []).map((t) => ({ id: t.id, name: t.name || String(t.id) })).filter((t) => t.id != null);
  return trees.length ? trees : [{ id: GR_TREE, name: '' }];
}
/** Locales de todos los árboles, cada uno con el árbol donde está. */
export async function grCenters(fresh = false) {
  const trees = await grTrees(fresh);
  const lists = await Promise.all(trees.map((t) => grGet('tree', { tree: t.id }, { fresh }).then((d) => flattenTree(d, t.id)).catch(() => [])));
  const out = [];
  for (const c of lists.flat()) if (!out.some((x) => x.id === c.id)) out.push(c);
  return out;
}

/** Botón «Gastroranking» para la ficha de un local: abre su resumen si está emparejado; si no, la zona de Alberto. */
export function gastrorankingButton(l, cls = 'btn sm') {
  const id = loadMap()[l?.id];
  return `<a class="${cls}" href="${id ? grCenterUrl(id) : grNodeUrl()}" target="_blank" rel="noopener" data-gr-link="${esc(l?.id || '')}" title="Reseñas y reputación en Gastroranking">${icon('external', 'sm')}Gastroranking</a>`;
}

// ---------- Lectura tolerante de los campos (la API no está documentada) ----------
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
export const pick = (o, keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k]; return null; };
// Nota sobre 5. El panel guarda las notas sobre 10 y las divide entre 2 al mostrarlas; un 0 es «sin nota», no un cero.
const RATING_KEYS = ['review_rating_global', 'rating_global', 'avg_rating_per_center', 'site_rating', 'review_site_rating', 'rating', 'average_rating', 'avg_rating', 'score', 'stars'];
export function rating(o) {
  if (!o || typeof o !== 'object') return null;
  for (const src of [o, o.current, o.data]) {
    if (!src || typeof src !== 'object') continue;
    for (const k of RATING_KEYS) {
      const n = num(src[k]);
      if (!n || n <= 0) continue;
      const sobre10 = ['review_rating_global', 'rating_global', 'avg_rating_per_center'].includes(k) || n > 5;
      return sobre10 ? n / 2 : n;
    }
  }
  return null;
}
/** Nombres de los campos de una fila (sin valores), para diagnosticar si Gastroranking cambia su formato. */
export const fieldNames = (o) => (o && typeof o === 'object' ? Object.keys(o).filter((k) => !/name|text|author|user|email|phone/i.test(k)).slice(0, 60) : []);
export const reviewCount = (o) => num(pick(o, ['review_count', 'reviews', 'count', 'total_reviews']));
export const gps = (o) => num(pick(o, ['gps', 'gps_score']));
export const centerIdOf = (o) => { const v = pick(o, ['center_id', 'center', 'id']); return v == null ? null : String(typeof v === 'object' ? v.id : v); };
export const centerNameOf = (o) => { const v = pick(o, ['center_name', 'name', 'center']); return v == null ? '' : String(typeof v === 'object' ? v.name : v); };
export const rows = (d) => (Array.isArray(d) ? d : Array.isArray(d?.results) ? d.results : Array.isArray(d?.data) ? d.data : []);
export const fmtNum = (n, dec = 1) => (n == null ? '—' : n.toLocaleString('es-ES', { maximumFractionDigits: dec, minimumFractionDigits: dec && n % 1 ? 1 : 0 }));
export const stars = (n) => (n == null ? 'sin nota' : '★'.repeat(Math.round(n)) + '☆'.repeat(Math.max(0, 5 - Math.round(n))));
