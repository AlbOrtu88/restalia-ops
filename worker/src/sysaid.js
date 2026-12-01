// SysAid (tickets del Call Center de Grupo Restalia: quejas e incidencias de locales). SOLO LECTURA.
// · Restalia usa el portal clásico de autoservicio (gruporestalia.sysaidit.com/servicePortal). Ese portal pide los
//   tickets a la API REST clásica de SysAid (/api/v1/...) con la sesión del propio usuario, sin permisos de admin.
//   Comprobado el 1-dic-2026 con la sesión de Alberto: GET /api/v1/sr?view=Service Catalog Active Requests&fields=…
// · Alberto conecta desde la app con su usuario de SysAid: el backend hace POST /api/v1/login y guarda cifrada en D1
//   la cookie de sesión (vault «sysaid»). Solo si él marca «reconectar sola», guarda también la contraseña cifrada
//   para volver a entrar cuando SysAid caduque la sesión. Nada de eso llega al navegador.
// · Solo se leen la lista, los contadores y la ficha de SUS tickets abiertos, con parámetros fijos. Nunca se escribe en
//   SysAid: responder («Agregar nota») se hace allí. La copia en Notion está en sysaid-notion.js.
import { json, HttpError, now, vaultGet, vaultSet, vaultDel, audit, fetchRetry, Budget } from './util.js';

const WEB_DEFAULT = 'https://gruporestalia.sysaidit.com';
const base = (env) => (env.SYSAID_BASE || WEB_DEFAULT).replace(/\/+$/, '');
const UA = { 'User-Agent': 'restalia-ops-worker', Accept: 'application/json' };
/** Cabeceras que manda el propio portal (mismo origen); algunas instalaciones de SysAid las exigen en la API. */
const PORTAL = (env) => ({ Origin: base(env), Referer: `${base(env)}/servicePortal/`, 'X-Requested-With': 'XMLHttpRequest' });
/** Resumen de una respuesta de error para el registro de auditoría (estado, tipo y comienzo del texto, sin datos enviados). */
async function resumen(r) {
  const t = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
  return `http ${r.status} ${r.headers.get('content-type') || ''} ${t}`.trim();
}

/** Vista y campos que usa «My Activities» del portal (fijos: la app no puede pedir otra cosa). */
const ACTIVE = {
  view: 'Service Catalog Active Requests', limit: '100', status: '${list.active},0', sort: 'update_time', dir: 'desc',
  staticFilterId: 'null', fields: 'id,sr_type,title,status,urgency,priority,insert_time,update_time',
};
const COUNTS = {
  closed: ['sr/count', { view: 'Service Catalog Closed Requests', status: '${list.close}', sort: 'update_time', dir: 'desc', staticFilterId: 'null' }],
  supervised: ['sr/count', { view: 'Service Catalog Supervised Requests', sort: 'update_time', dir: 'desc', supervisedRequests: 'Y', staticFilterId: 'null' }],
  actions: ['action_item/count', { view: 'Service Catalog Pending Actions', sort: 'update_time', dir: 'desc', staticFilterId: 'null' }],
};

/** Cookies «nombre=valor» de las cabeceras Set-Cookie de una respuesta. */
function cookiesFrom(r) {
  const list = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie')].filter(Boolean);
  return list.map((c) => String(c).split(';')[0].trim()).filter((c) => /^[^=\s]+=/.test(c));
}

// SysAid pasa usuario y contraseña por URLDecoder antes de comprobarlos: un «%» o un «+» en la contraseña rompe el login
// (500 «URLDecoder: Illegal hex characters», visto el 1-dic-2026). Por eso se envían codificados como en una URL.
async function login(env, username, password) {
  const r = await fetchRetry(`${base(env)}/api/v1/login`, {
    method: 'POST', redirect: 'manual', headers: { ...UA, ...PORTAL(env), 'Content-Type': 'application/json' }, body: JSON.stringify({ user_name: encodeURIComponent(username), password: encodeURIComponent(password) }),
  }, new Budget(3), { tries: 2 });
  const cookies = cookiesFrom(r);
  if (r.status === 401 || r.status === 403 || (r.status >= 400 && r.status < 500)) return { error: 'login', detail: await resumen(r) };
  if (!r.ok || !cookies.length) return { error: 'http', detail: `${await resumen(r)}${r.ok ? ' (sin cookie de sesión)' : ''}` };
  return { cookies };
}

export async function status(env) {
  const v = await vaultGet(env, 'sysaid');
  return json({ connected: !!v?.cookies?.length, since: v?.at || null, user: v?.user || null, reconnect: !!v?.pass, web: base(env) });
}

/** POST /api/sysaid/connect { username, password, remember } → entra en SysAid y guarda la sesión cifrada. */
export async function connect(env, body, session) {
  const username = String(body?.username || '').trim(), password = String(body?.password || '');
  if (!username || !password || username.length > 150 || password.length > 200) throw new HttpError(400, 'Escribe tu usuario y contraseña de SysAid');
  const res = await login(env, username, password);
  if (res.error) {
    await audit(env, 'sysaid.connect', { actor: session.user, result: 'error', detail: res.detail || res.error });
    if (res.error === 'login') throw new HttpError(401, 'SysAid no acepta ese usuario o contraseña', 'sysaid-login');
    throw new HttpError(502, 'SysAid no responde ahora mismo. Prueba en unos minutos.', 'sysaid');
  }
  const remember = body?.remember === true;
  await vaultSet(env, 'sysaid', { cookies: res.cookies, user: username, at: now(), ...(remember ? { pass: password } : {}) });
  await audit(env, 'sysaid.connect', { actor: session.user, detail: remember ? 'sesión y contraseña cifradas (reconexión automática)' : 'sesión cifrada (sin contraseña)' });
  return json({ ok: true });
}

/** GET a SysAid con la sesión guardada; si caducó y hay contraseña guardada, vuelve a entrar una vez. */
async function sget(env, path, params, budget) {
  let v = await vaultGet(env, 'sysaid');
  if (!v?.cookies?.length) throw new HttpError(409, 'SysAid no está conectado', 'sysaid-auth');
  const url = `${base(env)}/api/v1/${path}?${new URLSearchParams(params)}`;
  for (let intento = 0; intento < 2; intento++) {
    const r = await fetchRetry(url, { method: 'GET', redirect: 'manual', headers: { ...UA, ...PORTAL(env), Cookie: v.cookies.join('; ') } }, budget, { tries: 2 });
    const caducada = r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400);
    if (!caducada) {
      if (!r.ok) { await audit(env, 'sysaid.read', { result: 'error', detail: `${path}: ${await resumen(r)}` }); throw new HttpError(502, `SysAid: error ${r.status} al leer los tickets`, 'sysaid'); }
      const data = await r.json().catch(() => null);
      if (data == null) throw new HttpError(502, 'SysAid ha devuelto una respuesta no válida', 'sysaid');
      return data;
    }
    if (intento === 0 && v.pass) {
      const res = await login(env, v.user, v.pass);
      if (!res.error) { v = { ...v, cookies: res.cookies, at: now() }; await vaultSet(env, 'sysaid', v); await audit(env, 'sysaid.reconnect'); continue; }
    }
    await vaultDel(env, 'sysaid');
    await audit(env, 'sysaid.expired', { result: 'error', detail: `${r.status} en ${path}` });
    throw new HttpError(409, 'SysAid ha cerrado la sesión. Vuelve a conectar.', 'sysaid-auth');
  }
}

/** Un ticket de la lista del portal → campos planos (sin descripción ni notas). */
export function plano(sr) {
  const info = Object.fromEntries((Array.isArray(sr?.info) ? sr.info : []).map((f) => [f.key, f]));
  const cap = (k) => (info[k]?.valueCaption ?? '') || (info[k]?.value != null && typeof info[k].value !== 'object' ? String(info[k].value) : '');
  const time = (k) => (Number.isFinite(Number(info[k]?.value)) && info[k]?.value ? new Date(Number(info[k].value)).toISOString() : null);
  return {
    id: String(sr?.id ?? ''), titulo: cap('title'), tipo: cap('sr_type'), estado: cap('status'),
    prioridad: cap('priority'), urgencia: cap('urgency'), creado: time('insert_time'), actualizado: time('update_time'),
  };
}

/** Tickets abiertos de Alberto en campos planos (lo usan la app y la copia en Notion). */
export async function ticketsAbiertos(env, budget = new Budget(6)) {
  const list = await sget(env, 'sr', ACTIVE, budget);
  return (Array.isArray(list) ? list : Array.isArray(list?.data) ? list.data : []).map(plano).filter((t) => t.id);
}

/** GET /api/sysaid/tickets → { items: [...], counts: { closed, supervised, actions } } (tickets abiertos de Alberto). */
export async function tickets(env) {
  const budget = new Budget(12);
  const items = await ticketsAbiertos(env, budget);
  const counts = {};
  await Promise.all(Object.entries(COUNTS).map(async ([k, [path, params]]) => {
    try { const d = await sget(env, path, params, budget); const n = Number(typeof d === 'object' && d ? d.count ?? d.total : d); counts[k] = Number.isFinite(n) ? n : null; }
    catch (e) { if (e.code === 'sysaid-auth') throw e; counts[k] = null; }
  }));
  return json({ items, counts, at: now() }, 200, { 'Cache-Control': 'private, max-age=120' });
}

/** Campos de la ficha de un ticket (los mismos que muestra el portal). */
const DETALLE = 'id,sr_type,title,description,status,priority,urgency,problem_type,problem_sub_type,third_level_category,responsibility,notes,solution,insert_time,update_time';
export const saTicketUrl = (env, id) => `${base(env)}/servicePortal/SRview/${encodeURIComponent(id)}`;

/** Descripción, categoría y notas de UN ticket. */
export async function detalle(env, id, budget = new Budget(4)) {
  if (!/^\d{1,10}$/.test(String(id))) throw new HttpError(400, 'Número de ticket no válido');
  const d = await sget(env, `sr/${id}`, { originalNotesOrder: 'true', convertActivitiesToText: '1', fields: DETALLE }, budget);
  const info = Object.fromEntries((Array.isArray(d?.info) ? d.info : []).map((f) => [f.key, f]));
  const cap = (k) => String(info[k]?.valueCaption ?? (typeof info[k]?.value === 'string' ? info[k].value : '') ?? '').trim();
  const notas = (Array.isArray(info.notes?.value) ? info.notes.value : []).map((n) => String(typeof n === 'string' ? n : n?.text ?? '').trim()).filter(Boolean);
  const categoria = [cap('problem_type'), cap('problem_sub_type'), cap('third_level_category')].filter(Boolean).join(' > ');
  return { ...plano(d), id: String(d?.id ?? id), descripcion: cap('description'), categoria, asignado: cap('responsibility'), solucion: cap('solution'), notas };
}

/** GET /api/sysaid/ticket?id=119766 → ficha de un ticket, en vivo y sin caché. */
export async function ticket(env, url) {
  return json(await detalle(env, String(url.searchParams.get('id') || '')), 200, { 'Cache-Control': 'no-store' });
}

export async function disconnect(env, session) {
  await vaultDel(env, 'sysaid');
  await audit(env, 'sysaid.disconnect', { actor: session.user });
  return json({ ok: true });
}
