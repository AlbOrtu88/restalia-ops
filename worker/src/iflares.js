// iFlares (app.iflares.com): planes de acción (PAC) y última auditoría de los locales de Alberto. SOLO LECTURA.
// · La web de iFlares (SPA React) habla con una API Symfony en des-api.iflares.com/web/app.php (se usa en producción
//   pese al «des-»). Comprobado el 1-dic-2026 con la sesión de Alberto:
//     - Login: PUT /usuario/<login>/validate { password } → { result: 'success', data: { token } }.
//     - Lecturas: GET con «Authorization: Bearer <token>» → { result: 'success'|'error', data, messages }.
//     - Informe de PAC: GET /report/pacs?codigoProceso=<uuid,uuid>&idLocal=<id>&desde=AAAA-MM-DD&hasta=AAAA-MM-DD
//       → { columnas: [{ etiqueta }], filas: [[{ valor }]] }. Una fila por auditoría, con su PAC si lo tiene.
//     - Ficha de un PAC: GET /pac/<id> → puntos de la auditoría (pestaña > sección > punto) con sus tareas y comentarios,
//       nota de la auditoría (puntuacionInstancia, 0-1) e historial. OJO: la web usa otros métodos sobre /pac/<id>
//       (cerrar, enviar, devolver, borrar…). Aquí solo GET.
// · Alberto conecta desde la app con su usuario de iFlares (decidido el 1-dic-2026): el backend entra y guarda el token
//   cifrado en D1 (vault «iflares»). Solo si marca «reconectar sola», guarda también la contraseña cifrada para volver
//   a entrar cuando iFlares caduque la sesión (la web la da por caducada a los 30 minutos).
// · Solo se lee el informe de PAC con parámetros fijos. Nunca se lanzan, abren ni cambian chequeos, visitas ni PAC.
import { json, HttpError, now, vaultGet, vaultSet, vaultDel, audit, fetchRetry, Budget } from './util.js';

const API_DEFAULT = 'https://des-api.iflares.com/web/app.php';
const base = (env) => (env.IFLARES_API || API_DEFAULT).replace(/\/+$/, '');
const HDR = { 'User-Agent': 'restalia-ops-worker', Accept: 'application/json', 'Accept-Language': 'es', 'Content-Type': 'application/json', Origin: 'https://app.iflares.com', Referer: 'https://app.iflares.com/' };

/** «RESTALIA» en el árbol de locales de iFlares: con él, el informe trae todos los locales que Alberto puede ver. */
const RAIZ = '2147';
/** Auditorías de 2026 (procesos del informe de PAC). Si iFlares cambia de proceso, se puede sobrescribir con IFLARES_PROCESOS. */
const PROCESOS_2026 = [
  '4a9cdd86-bb51-4c23-9f44-4e076bd4988b', // AUDITORÍA COMPLETA 2026 (NUEVA)
  '7c609f49-4189-4316-87a6-3fab45d751ae', // AUDITORIA COMPLETA 2026 100M, MLS Y CLS
  'af4b9aa3-9653-4411-be28-e85b7c7e0e82', // AUDITORÍA 100M 2026
];
/** Cartera de Alberto (25 locales, códigos Restalia). La misma lista que js/core/iflares.js. */
/** Ids de esos 25 locales en iFlares (mismo orden). Solo se leen PAC de estos locales. */
export const CARTERA_IDS = [2411, 2425, 2366, 2365, 2419, 2413, 2360, 2393, 2367, 2407, 2451, 2418, 4592, 5410, 5962, 6235, 2764, 4149, 2672, 3155, 2792, 2799, 2896, 2902, 2890];
export const CARTERA = ['0032', '0039', '0052', '0105', '0116', '0240', '0322', '0330', '0347', '0417', '0441', '0544', '0581', '0587', '0614', '0623', '3049', '3089', 'BL0037', 'BL0082', 'CLS2105', 'CLS2146', 'TGB0001', 'TGB0033', 'TGB0208'];

const procesos = (env) => (env.IFLARES_PROCESOS ? String(env.IFLARES_PROCESOS).split(',').map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s)) : PROCESOS_2026);

async function resumen(r) {
  const t = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
  return `http ${r.status} ${t}`.trim();
}

async function login(env, username, password) {
  const r = await fetchRetry(`${base(env)}/usuario/${encodeURIComponent(username)}/validate`, {
    method: 'PUT', redirect: 'manual', headers: HDR, body: JSON.stringify({ password }),
  }, new Budget(3), { tries: 2 });
  const j = await r.clone().json().catch(() => null);
  const token = j?.data?.token || j?.token;
  if (r.ok && j?.result === 'success' && token) return { token: String(token) };
  if ((r.status >= 400 && r.status < 500) || j?.result === 'error') return { error: 'login', detail: await resumen(r) };
  return { error: 'http', detail: await resumen(r) };
}

export async function status(env) {
  const v = await vaultGet(env, 'iflares');
  return json({ connected: !!v?.token, since: v?.at || null, user: v?.user || null, reconnect: !!v?.pass });
}

/** POST /api/iflares/connect { username, password, remember } → entra en iFlares y guarda el token cifrado. */
export async function connect(env, body, session) {
  const username = String(body?.username || '').trim(), password = String(body?.password || '');
  if (!username || !password || username.length > 150 || password.length > 200) throw new HttpError(400, 'Escribe tu usuario y contraseña de iFlares');
  const res = await login(env, username, password);
  if (res.error) {
    await audit(env, 'iflares.connect', { actor: session.user, result: 'error', detail: res.detail || res.error });
    if (res.error === 'login') throw new HttpError(401, 'iFlares no acepta ese usuario o contraseña', 'iflares-login');
    throw new HttpError(502, 'iFlares no responde ahora mismo. Prueba en unos minutos.', 'iflares');
  }
  const remember = body?.remember === true;
  await vaultSet(env, 'iflares', { token: res.token, user: username, at: now(), ...(remember ? { pass: password } : {}) });
  await audit(env, 'iflares.connect', { actor: session.user, detail: remember ? 'sesión y contraseña cifradas (reconexión automática)' : 'sesión cifrada (sin contraseña)' });
  return json({ ok: true });
}

/** GET a la API de iFlares con el token guardado; si caducó y hay contraseña guardada, vuelve a entrar una vez. */
async function iget(env, path, params, budget) {
  let v = await vaultGet(env, 'iflares');
  if (!v?.token) throw new HttpError(409, 'iFlares no está conectado', 'iflares-auth');
  // Comas sin codificar, como las manda la web (codigoProceso=uuid,uuid).
  const qs = Object.entries(params).map(([k, x]) => `${k}=${encodeURIComponent(x).replace(/%2C/g, ',')}`).join('&');
  const url = `${base(env)}/${path}${qs ? `?${qs}` : ''}`;
  for (let intento = 0; intento < 2; intento++) {
    const r = await fetchRetry(url, { method: 'GET', redirect: 'manual', headers: { ...HDR, Authorization: `Bearer ${v.token}` } }, budget, { tries: 2 });
    const j = await r.clone().json().catch(() => null);
    const caducada = r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400);
    if (!caducada) {
      if (!r.ok || !j) { await audit(env, 'iflares.read', { result: 'error', detail: `${path}: ${await resumen(r)}` }); throw new HttpError(502, `iFlares: error ${r.status} al leer el informe`, 'iflares'); }
      if (j.result !== 'success') {
        await audit(env, 'iflares.read', { result: 'error', detail: `${path}: ${(j.messages || [j.message]).join(' ').slice(0, 120)}` });
        throw new HttpError(502, `iFlares: ${(Array.isArray(j.messages) ? j.messages.join('. ') : j.message) || 'no se pudo leer el informe'}`, 'iflares');
      }
      return j.data;
    }
    if (intento === 0 && v.pass) {
      const res = await login(env, v.user, v.pass);
      if (!res.error) { v = { ...v, token: res.token, at: now() }; await vaultSet(env, 'iflares', v); await audit(env, 'iflares.reconnect'); continue; }
    }
    await vaultDel(env, 'iflares');
    await audit(env, 'iflares.expired', { result: 'error', detail: `${r.status} en ${path}` });
    throw new HttpError(409, 'iFlares ha cerrado la sesión. Vuelve a conectar.', 'iflares-auth');
  }
}

/** Columnas del informe (por su etiqueta, no por posición) → campos de la app. */
const CAMPOS = {
  ID: 'id', Creado: 'fecha', Codigo: 'codigo', Restaurante: 'restaurante', Proceso: 'proceso', 'ID PAC': 'pacId', 'Estado PAC': 'estado',
  'PAC creado': 'pacCreado', 'PAC lanzado': 'pacLanzado', 'PAC limite': 'pacLimite', 'PAC vencido': 'pacVencido', 'Aprobado': 'aprobado', 'Cerrado': 'cerrado',
  'Tareas posibles': 'tareas', 'Tareas completadas': 'completadas', 'Tareas vencidas': 'vencidas', 'Puntuacion PAC': 'puntuacion',
};
const clave = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const POR_ETIQUETA = Object.fromEntries(Object.entries(CAMPOS).map(([k, v]) => [clave(k), v]));
const fecha = (s) => (typeof s === 'string' && /^\d{4}-\d\d-\d\d/.test(s) ? s.replace(' ', 'T').slice(0, 19) : null);

/** Informe de PAC → una fila plana por auditoría de la cartera, la más reciente primero. */
export function filasPac(data, cartera = CARTERA) {
  const cols = (Array.isArray(data?.columnas) ? data.columnas : []).map((c) => POR_ETIQUETA[clave(c?.etiqueta)] || null);
  const mios = new Set(cartera);
  const out = [];
  for (const fila of Array.isArray(data?.filas) ? data.filas : []) {
    const o = {};
    cols.forEach((k, i) => { if (k) o[k] = fila?.[i]?.valor ?? null; });
    if (!mios.has(String(o.codigo || ''))) continue;
    for (const k of ['fecha', 'pacCreado', 'pacLanzado', 'pacLimite', 'aprobado', 'cerrado']) o[k] = fecha(o[k]);
    for (const k of ['tareas', 'completadas', 'vencidas', 'puntuacion']) o[k] = o[k] == null || o[k] === '' || !Number.isFinite(Number(o[k])) ? null : Number(o[k]);
    o.vencido = !!Number(o.pacVencido); delete o.pacVencido;
    o.id = o.id != null ? String(o.id) : null; o.pacId = o.pacId != null ? String(o.pacId) : null;
    o.codigo = String(o.codigo); o.estado = String(o.estado || 'Sin PAC');
    out.push(o);
  }
  return out.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
}

/** GET /api/iflares/pacs → { items: [...], year, at } (auditorías del año y su PAC, solo de la cartera de Alberto). */
export async function pacs(env, url) {
  const y = Number(url?.searchParams?.get('year')) || new Date().getUTCFullYear();
  if (y < 2026 || y > 2100) throw new HttpError(400, 'Año no válido');
  const data = await iget(env, 'report/pacs', { codigoProceso: procesos(env).join(','), idLocal: RAIZ, desde: `${y}-01-01`, hasta: `${y}-12-31` }, new Budget(6));
  return json({ items: filasPac(data), year: y, at: now() }, 200, { 'Cache-Control': 'private, max-age=600' });
}

const txt = (x) => String(x ?? '').trim();
/** Comentarios de una tarea: la API los da como texto u objetos con el texto en distintos campos. */
const comentarios = (xs) => (Array.isArray(xs) ? xs : []).map((c) => (typeof c === 'string' ? { texto: c } : { texto: txt(c?.texto ?? c?.comentario ?? c?.mensaje ?? c?.descripcion), por: txt(c?.nombreUsuario ?? c?.nombreCreadoPor ?? c?.usuario) || null, fecha: fecha(c?.fecha ?? c?.creado) })).filter((c) => c.texto);

/** Ficha de un PAC de iFlares → puntos agrupados por pestaña y sección, con tareas y comentarios. Sin fotos. */
export function planoPac(d) {
  const secciones = [];
  (function walk(nodos, ruta) {
    for (const n of Array.isArray(nodos) ? nodos : []) {
      if (Array.isArray(n?.hijos)) { walk(n.hijos, [...ruta, txt(n.nombreCampo ?? n.nombre ?? n.etiqueta)]); continue; }
      if (!n?.nombreCampo) continue;
      const nombre = ruta.filter(Boolean).join(' · ') || 'General';
      let s = secciones.find((x) => x.nombre === nombre);
      if (!s) secciones.push((s = { nombre, puntos: [] }));
      s.puntos.push({
        punto: txt(n.nombreCampo),
        resultado: (Array.isArray(n.valorTexto) ? n.valorTexto : [n.valorTexto]).map(txt).filter(Boolean).join(', '),
        accion: txt(n.accion) || null,
        limite: fecha(n.limite),
        observaciones: (Array.isArray(n.adjuntosInstancia) ? n.adjuntosInstancia : []).map((a) => txt(a?.comentario)).filter(Boolean),
        fotos: (Array.isArray(n.adjuntosInstancia) ? n.adjuntosInstancia.length : 0) + (Array.isArray(n.adjuntos) ? n.adjuntos.length : 0),
        tareas: (Array.isArray(n.tareas) ? n.tareas : []).map((t) => ({
          nombre: txt(t?.nombre), hecha: t?.valor != null && t?.valor !== '', valor: t?.valor ?? null, justificacion: txt(t?.justificacion) || null,
          descripcion: txt(t?.descripcion) || null, por: txt(t?.nombreRellenadaPor) || null, fecha: fecha(t?.rellenada), limite: fecha(t?.limite), comentarios: comentarios(t?.comentarios),
        })),
      });
    }
  })(d?.campos, []);
  const num = (x) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  const estado = d?.cerrado ? 'Cerrado' : d?.aprobado ? 'Aprobado' : d?.aprobacionSolicitada ? 'Aprobación solicitada' : d?.lanzado ? 'Lanzado' : 'Creado';
  return {
    id: String(d?.id ?? ''), proceso: txt(d?.nombreProceso), local: txt(d?.nombreLocal), idLocal: num(d?.idLocal), estado,
    auditoria: { id: d?.idInstancia != null ? String(d.idInstancia) : null, nota: num(d?.puntuacionInstancia), auditor: txt(d?.nombreAuditadoPor) || null },
    creado: fecha(d?.creado), creadoPor: txt(d?.nombreCreadoPor) || null, lanzado: fecha(d?.lanzado), limite: fecha(d?.limite), vencido: !!d?.vencido,
    cerrado: fecha(d?.cerrado), cerradoPor: txt(d?.nombreCerradoPor) || null, aprobado: fecha(d?.aprobado),
    tareas: num(d?.tareasPosibles), completadas: num(d?.tareasCompletadas), vencidas: num(d?.tareasVencidas), puntuacion: num(d?.puntuacion),
    historial: (Array.isArray(d?.historial) ? d.historial : []).map((h) => ({ tipo: txt(h?.tipo), por: txt(h?.nombreUsuario) || null, fecha: fecha(h?.fecha) })),
    secciones,
  };
}

/** GET /api/iflares/pac?id=14290 → ficha de UN PAC de la cartera, en vivo (caché privada 5 minutos). */
export async function pac(env, url) {
  const id = String(url.searchParams.get('id') || '');
  if (!/^\d{1,9}$/.test(id)) throw new HttpError(400, 'PAC no válido');
  const d = await iget(env, `pac/${id}`, {}, new Budget(4));
  const out = planoPac(d);
  if (!CARTERA_IDS.includes(out.idLocal)) throw new HttpError(404, 'Ese PAC no es de un local de tu cartera');
  return json(out, 200, { 'Cache-Control': 'private, max-age=300' });
}

export async function disconnect(env, session) {
  await vaultDel(env, 'iflares');
  await audit(env, 'iflares.disconnect', { actor: session.user });
  return json({ ok: true });
}
