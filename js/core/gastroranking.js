// Gastroranking (reseñas y reputación online). La app solo LEE y nunca responde reseñas ni cambia nada allí.
// · Enlaces directos al panel web (restalia-new.gastroranking.pro) con la sesión que Alberto tenga iniciada.
// · Con «Conectar», el backend guarda un token de solo lectura y la app pide datos a /api/gastroranking/get.
// Rutas del panel comprobadas el 30-nov-2026 en su código público: /global/global-resume/<código>/tree/<árbol>,
// donde <código> es «<id>-N» para una zona del árbol y «<id>-C» para un local.
import { norm, esc } from './utils.js';
import { icon } from './ui.js';
import { request } from '../adapters/backend.js';
import { iflaresNombre } from './iflares.js';

export const GR_WEB = 'https://restalia-new.gastroranking.pro';
/** Árbol y zona del enlace de Alberto (30-nov-2026): su cartera dentro del árbol 2. */
export const GR_TREE = 2;
export const GR_NODE = 13539;
const MAP_KEY = 'restalia.gastroranking.map.v1';

export const grNodeUrl = (node = GR_NODE, tree = GR_TREE) => `${GR_WEB}/global/global-resume/${encodeURIComponent(node)}-N/tree/${encodeURIComponent(tree)}`;
export const grCenterUrl = (center, tree = GR_TREE) => `${GR_WEB}/global/global-resume/${encodeURIComponent(center)}-C/tree/${encodeURIComponent(tree)}`;

// ---------- Emparejar locales de la app con locales de Gastroranking ----------
export const loadMap = () => { try { return JSON.parse(localStorage.getItem(MAP_KEY)) || {}; } catch { return {}; } };
export const saveMap = (m) => { try { localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch { /* sin espacio */ } };

const clave = (t) => norm(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();
/** Locales (no zonas) de un árbol de Gastroranking: [{ id, name }]. Un local no trae «level»; una zona sí. */
export function flattenTree(tree) {
  const out = [];
  const walk = (arr) => (Array.isArray(arr) ? arr : []).forEach((n) => {
    if (!n || typeof n !== 'object') return;
    if (n.level === undefined || n.level === null) { const id = n.center_id ?? n.id; if (id != null) out.push({ id: String(id), name: String(n.name || n.center_name || id) }); }
    walk(n.children);
  });
  walk(Array.isArray(tree) ? tree : tree?.results || tree?.children || [tree]);
  return out.filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i);
}

/** Busca el local de Gastroranking de un local de la app: emparejado a mano, o por código/nombre (también el de iFlares). */
export function matchCenter(l, centers, map = loadMap()) {
  if (!l) return null;
  if (map[l.id]) return centers.find((c) => c.id === String(map[l.id])) || { id: String(map[l.id]), name: l.nombre };
  const names = [l.nombre, iflaresNombre(l)].filter(Boolean).map(clave);
  const cod = l.codigo ? clave(String(l.codigo)) : '';
  return centers.find((c) => names.includes(clave(c.name)))
    || (cod && cod.length >= 4 ? centers.find((c) => clave(c.name).split(' ').includes(cod)) : null)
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
export async function grCenters(fresh = false) {
  return flattenTree(await grGet('tree', { tree: GR_TREE }, { fresh }));
}

/** Botón «Gastroranking» para la ficha de un local: abre su resumen si está emparejado; si no, la zona de Alberto. */
export function gastrorankingButton(l, cls = 'btn sm') {
  const id = loadMap()[l?.id];
  return `<a class="${cls}" href="${id ? grCenterUrl(id) : grNodeUrl()}" target="_blank" rel="noopener" data-gr-link="${esc(l?.id || '')}" title="Reseñas y reputación en Gastroranking">${icon('external', 'sm')}Gastroranking</a>`;
}

// ---------- Lectura tolerante de los campos (la API no está documentada) ----------
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
export const pick = (o, keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k]; return null; };
export const rating = (o) => num(pick(o, ['review_rating_global', 'rating', 'average_rating', 'avg_rating', 'score', 'stars']));
export const reviewCount = (o) => num(pick(o, ['review_count', 'reviews', 'count', 'total_reviews']));
export const gps = (o) => num(pick(o, ['gps', 'gps_score']));
export const centerIdOf = (o) => { const v = pick(o, ['center_id', 'center', 'id']); return v == null ? null : String(typeof v === 'object' ? v.id : v); };
export const centerNameOf = (o) => { const v = pick(o, ['center_name', 'name', 'center']); return v == null ? '' : String(typeof v === 'object' ? v.name : v); };
export const rows = (d) => (Array.isArray(d) ? d : Array.isArray(d?.results) ? d.results : Array.isArray(d?.data) ? d.data : []);
export const fmtNum = (n, dec = 1) => (n == null ? '—' : n.toLocaleString('es-ES', { maximumFractionDigits: dec, minimumFractionDigits: dec && n % 1 ? 1 : 0 }));
export const stars = (n) => (n == null ? '' : '★'.repeat(Math.round(n)) + '☆'.repeat(Math.max(0, 5 - Math.round(n))));
