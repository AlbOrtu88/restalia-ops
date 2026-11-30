// Gastroranking (reputación online: reseñas, nota y ranking de locales). SOLO LECTURA.
// · Gastroranking no publica API oficial. Su panel (restalia-new.gastroranking.pro) usa por dentro una API REST
//   (Django) en https://restalia.gastroranking.pro/backend/api/v1/ con «token» fijo por usuario.
// · Alberto conecta una vez desde la app con su usuario y contraseña: el backend los usa solo para pedir el token
//   (POST /api-token-auth/) y NO los guarda. El token se guarda cifrado en D1 (vault «gastroranking») y nunca
//   llega al navegador.
// · Solo se reenvían GET a una lista cerrada de rutas de lectura. Responder reseñas u otras escrituras no existen aquí.
import { json, HttpError, now, vaultGet, vaultSet, vaultDel, audit, fetchRetry, Budget } from './util.js';

const API_DEFAULT = 'https://restalia.gastroranking.pro/backend/api/v1/';
const apiBase = (env) => (env.GASTRORANKING_API || API_DEFAULT).replace(/\/*$/, '/');

/** Rutas de lectura permitidas (las mismas que usa el panel web para consultar). */
export const READ_PATHS = new Set([
  'user_info', 'tree', 'regions', 'sites',
  'reviews', 'reviews_center_ranking', 'reviews_center_ranking_last_weeks', 'reviews_center_ranking_last_year', 'reviews_node_ranking',
  'delivery_reviews', 'delivery_reviews_center_ranking', 'delivery_reviews_center_ranking_last_weeks', 'delivery_reviews_center_ranking_last_year',
  'global_gps', 'global_gps_last_n_days', 'internet_gps', 'global_self_comparison', 'global_competence',
  'summary_complaint', 'summary_delivery', 'errors_data', 'cancelled_data',
  'categories', 'categories_ranking', 'categories_ranking_last_year',
]);
/** Parámetros de consulta permitidos (filtros del panel). Nada de «format» (exportaciones) ni parámetros libres. */
const PARAMS = new Set(['tree', 'node', 'center', 'after', 'before', 'review_type', 'site', 'region', 'center_type', 'center_model',
  'stars', 'categories', 'ordering', 'page', 'page_size', 'search', 'with_children_data', 'positive', 'negative', 'neutral']);

const UA = { 'User-Agent': 'restalia-ops-worker', Accept: 'application/json' };

export async function status(env) {
  const t = await vaultGet(env, 'gastroranking');
  return json({ connected: !!t?.token, since: t?.at || null, user: t?.user || null, web: env.GASTRORANKING_WEB || 'https://restalia-new.gastroranking.pro' });
}

/** POST /api/gastroranking/connect { username, password } → pide el token y guarda solo el token. */
export async function connect(env, body, session) {
  const username = String(body?.username || '').trim(), password = String(body?.password || '');
  if (!username || !password || username.length > 150 || password.length > 200) throw new HttpError(400, 'Escribe tu usuario y contraseña de Gastroranking');
  const r = await fetchRetry(apiBase(env) + 'api-token-auth/', {
    method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  }, new Budget(3), { tries: 2 });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.token) {
    await audit(env, 'gastroranking.connect', { actor: session.user, result: 'error', detail: `${r.status}` });
    if (r.status === 400 || r.status === 401) throw new HttpError(401, 'Gastroranking no acepta ese usuario o contraseña', 'gastroranking-login');
    throw new HttpError(502, 'Gastroranking no responde ahora mismo. Prueba en unos minutos.', 'gastroranking');
  }
  await vaultSet(env, 'gastroranking', { token: String(d.token), user: username, at: now() });
  await audit(env, 'gastroranking.connect', { actor: session.user, detail: 'token guardado (sin contraseña)' });
  return json({ ok: true });
}

/** GET /api/gastroranking/get?path=reviews&center=123&… → reenvía un GET de solo lectura. */
export async function get(env, url) {
  const q = url.searchParams;
  const path = String(q.get('path') || '').replace(/^\/+|\/+$/g, '');
  if (!READ_PATHS.has(path)) throw new HttpError(400, 'Consulta no permitida', 'gastroranking-path');
  const t = await vaultGet(env, 'gastroranking');
  if (!t?.token) throw new HttpError(409, 'Gastroranking no está conectado', 'gastroranking-auth');
  const out = new URLSearchParams();
  for (const [k, v] of q) {
    if (k === 'path') continue;
    if (!PARAMS.has(k)) throw new HttpError(400, `Filtro no permitido: ${k}`, 'gastroranking-param');
    if (String(v).length > 80) throw new HttpError(400, 'Filtro demasiado largo');
    out.append(k, v);
  }
  const target = `${apiBase(env)}${path}/${out.toString() ? '?' + out : ''}`;
  const r = await fetchRetry(target, { method: 'GET', headers: { ...UA, Authorization: `Token ${t.token}` } }, new Budget(3), { tries: 2 });
  if (r.status === 401 || r.status === 403) {
    await vaultDel(env, 'gastroranking');
    await audit(env, 'gastroranking.expired', { result: 'error', detail: `${r.status} en ${path}` });
    throw new HttpError(409, 'Gastroranking ha cerrado la conexión. Vuelve a conectar.', 'gastroranking-auth');
  }
  if (!r.ok) throw new HttpError(502, `Gastroranking: error ${r.status} al leer ${path}`, 'gastroranking');
  const data = await r.json().catch(() => null);
  if (data == null) throw new HttpError(502, 'Gastroranking ha devuelto una respuesta no válida', 'gastroranking');
  return json(data, 200, { 'Cache-Control': 'private, max-age=120' });
}

export async function disconnect(env, session) {
  await vaultDel(env, 'gastroranking');
  await audit(env, 'gastroranking.disconnect', { actor: session.user });
  return json({ ok: true });
}
