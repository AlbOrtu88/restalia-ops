// Enlaces directos a iFlares (app.iflares.com), donde Restalia registra visitas, APPCC y auditorías.
// iFlares no tiene API pública. La app nunca escribe en iFlares: los botones abren la pantalla adecuada en la web, y
// las auditorías y PAC se leen a través del backend con el usuario de Alberto (worker/src/iflares.js, desde el 1-dic-2026).
// Rutas comprobadas el 27-nov-2026 con la sesión de Alberto: «Chequeos» = /processes y cada local = /processes/<id>.
// Si iFlares cambia las rutas o los locales asignados, basta tocar este archivo.
import { norm, esc } from './utils.js';
import { toast, icon, openSheet } from './ui.js';
import { request } from '../adapters/backend.js';

export const IFLARES_BASE = 'https://app.iflares.com';

const SECCIONES = {
  inicio: '/',
  chequeos: '/processes',
  reportes: '/reports/',
  pacs: '/reports/pacs',
  avisos: '/alerts/',
};

/**
 * Cartera de Alberto (25 locales) con su id en iFlares: [código Restalia, nombre en iFlares, id en iFlares].
 * Nombres cruzados el 27-nov-2026 con la lista completa de locales de iFlares (24 iguales; San Miguel del Camino
 * figura en iFlares como «(FUENCARRAL)»). Si cambia la cartera, se actualiza aquí.
 */
export const IFLARES_LOCALES = [
  ['0032', '100M CC EQUINOCCIO PARK (MAJADAHONDA)', 2411],
  ['0039', '100M CC PLAZA NORTE 2 (SAN SEBASTIAN DE LOS REYES - MADRID)', 2425],
  ['0052', '100M CC VIALIA (SALAMANCA)', 2366],
  ['0105', '100M CC VALLSUR (VALLADOLID)', 2365],
  ['0116', '100M CC LOS VALLES (COLLADO VILLALBA - MADRID)', 2419],
  ['0240', '100M CC GRAN PLAZA 2 (MAJADAHONDA)', 2413],
  ['0322', '100M CALLE ESTRADA 1 (AVILA)', 2360],
  ['0330', '100M CALLE DE FERNANDO EL CATOLICO 84 (MADRID)', 2393],
  ['0347', '100M PLAZA DEL VAL 6 (VALLADOLID)', 2367],
  ['0417', '100M CALLE PRINCIPE CARLOS 40 (SANCHINARRO)', 2407],
  ['0441', '100M VIA DE LAS DOS CASTILLAS 15 (POZUELO DE ALARCON)', 2451],
  ['0544', '100M CC LA VAGUADA (MADRID)', 2418],
  ['0581', '100M C/ FRANCOS RODRIGUEZ 69 (MADRID)', 4592],
  ['0587', '100M C/ GRAN VIA 5 (MAJADAHONDA - MADRID)', 5410],
  ['0614', '100M CALLE DE SAN MIGUEL DEL CAMINO 16 (FUENCARRAL - LAS TABLAS)', 5962],
  ['0623', '100M PLAZA ESPAÑA (LAS ROZAS)', 6235],
  ['3049', 'MLS CC CIUDAD TRES CANTOS (MADRID)', 2764],
  ['3089', 'MLS CC MONTECARMELO (MADRID)', 4149],
  ['BL0037', '100M BLUE CC EL VENTANAL DE LA SIERRA (COLMENAR VIEJO - MADRID)', 2672],
  ['BL0082', '100M BLUE CC PLANETOCIO (COLLADO VILLALBA - MADRID)', 3155],
  ['CLS2105', 'CLS CALLE CONCEPCION 1 (VALLADOLID)', 2792],
  ['CLS2146', 'CLS CC LA VAGUADA (MADRID)', 2799],
  ['TGB0001', 'TGB CC LA VAGUADA (MADRID)', 2896],
  ['TGB0033', 'TGB CC PLANETOCIO (COLLADO VILLALBA)', 2902],
  ['TGB0208', 'TGB CC CIUDAD TRES CANTOS (TRES CANTOS - MADRID)', 2890],
];

const clave = (t) => norm(t).replace(/[^a-z0-9n]+/g, ' ').trim();
const POR_CODIGO = new Map(IFLARES_LOCALES.map(([c, , id]) => [clave(c), id]));
const POR_NOMBRE = new Map(IFLARES_LOCALES.map(([, n, id]) => [clave(n), id]));

/** Id en iFlares de un local de la app: por su código Restalia y, si no, por su nombre exacto. Si no es de la cartera, null. */
export function iflaresIdFor(l) {
  if (!l) return null;
  if (l.iflaresId) return l.iflaresId;
  const cod = l.codigo != null ? clave(String(l.codigo)) : '';
  if (cod) {
    if (POR_CODIGO.has(cod)) return POR_CODIGO.get(cod);
    // Códigos numéricos que Notion pueda guardar sin ceros a la izquierda (32 → 0032).
    if (/^\d+$/.test(cod) && POR_CODIGO.has(cod.padStart(4, '0'))) return POR_CODIGO.get(cod.padStart(4, '0'));
  }
  return POR_NOMBRE.get(clave(l.nombre || '')) ?? null;
}

/** Enlace a una sección general de iFlares. */
export const iflaresUrl = (seccion = 'inicio') => IFLARES_BASE + (SECCIONES[seccion] || '/');

/** Enlace a los chequeos (PAC, auditorías, APPCC) de un local; si no se reconoce el local, la lista de chequeos. */
export function iflaresLocalUrl(l) {
  const id = iflaresIdFor(l);
  return id ? `${IFLARES_BASE}/processes/${encodeURIComponent(id)}` : iflaresUrl('chequeos');
}

/** Nombre del local tal como aparece en iFlares (para buscarlo en «Lanzamiento manual»). */
export function iflaresNombre(l) {
  const id = iflaresIdFor(l);
  return IFLARES_LOCALES.find((x) => x[2] === id)?.[1] || null;
}

/** Tipos de visita que Alberto crea como asesor (familia «VISITAS OPS» del lanzamiento manual de iFlares). */
export const IFLARES_VISITAS = { operativa: 'VISITA OPS', formativa: 'VISITA FORMATIVA' };
/** Tipo de visita de iFlares según el motivo de una visita de la app (formación → formativa; el resto, operativa). */
export const tipoVisita = (motivo) => (/forma/i.test(motivo || '') ? 'formativa' : 'operativa');

/**
 * Botón para registrar una visita en iFlares. iFlares no deja abrir el «Lanzamiento manual» ya relleno, así que
 * abre los chequeos del local y copia su nombre de iFlares; allí: + verde → Manual → familia VISITAS OPS →
 * proceso VISITA OPS o VISITA FORMATIVA → pegar el local.
 */
export function iflaresButton(l, tipo = 'operativa', label = null, cls = 'btn sm') {
  const nombre = iflaresNombre(l);
  const proceso = IFLARES_VISITAS[tipo] || IFLARES_VISITAS.operativa;
  const texto = label || (tipo === 'formativa' ? 'Visita formativa en iFlares' : 'Visita operativa en iFlares');
  return `<a class="${cls}" href="${iflaresLocalUrl(l)}" target="_blank" rel="noopener" data-iflares-nombre="${esc(nombre || '')}" data-iflares-proceso="${esc(proceso)}" title="Abre iFlares. Luego: + verde → Manual → ${esc(proceso)} → elige el local">${icon('external', 'sm')}${esc(texto)}</a>`;
}

// Al pulsar el botón: copia el nombre del local y recuerda los pasos. El enlace se abre igualmente.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-iflares-nombre]');
    if (!a) return;
    const { iflaresNombre: nombre, iflaresProceso: proceso } = a.dataset;
    const pasos = `En iFlares: + verde → Manual → ${proceso}`;
    if (!nombre) { toast(`${pasos} → elige el local`); return; }
    try { navigator.clipboard?.writeText(nombre).catch(() => {}); } catch { /* sin portapapeles */ }
    toast(`Local copiado. ${pasos} → pega «${nombre}» en Local`);
  });
}

// ---------- PAC y auditorías (lectura a través del backend, con el usuario de iFlares de Alberto) ----------
// El backend lee el informe de PAC de iFlares (auditorías del año y su plan de acción) y devuelve solo la cartera.

/** Código Restalia de un local de la app tal como figura en iFlares (o null si no es de la cartera). */
export function iflaresCodigo(l) {
  const id = iflaresIdFor(l);
  return IFLARES_LOCALES.find((x) => x[2] === id)?.[0] || null;
}

let pacsCache = null;
export function ifPacs({ fresh = false } = {}) {
  if (!fresh && pacsCache && Date.now() - pacsCache.at < 5 * 6e4) return pacsCache.p;
  const p = request('/iflares/pacs', { system: 'iFlares', timeout: 30000 });
  pacsCache = { at: Date.now(), p };
  p.catch(() => { pacsCache = null; });
  return p;
}
export const clearPacs = () => { pacsCache = null; };

let ifStatusP = null;
export function ifStatus(fresh = false) {
  if (fresh || !ifStatusP) ifStatusP = request('/iflares/status', { system: 'iFlares' }).catch(() => ({ connected: false }));
  return ifStatusP;
}

/** Auditorías (con su PAC) de un local, la más reciente primero. */
export function pacsDe(l, items = []) {
  const c = iflaresCodigo(l);
  return c ? items.filter((x) => x.codigo === c) : [];
}

/** ¿El PAC sigue abierto? («Lanzado» o pendiente de aprobación; no «Cerrado» ni «Sin PAC»). */
export const pacAbierto = (x) => !!x?.pacId && !/cerrado|sin pac/i.test(x.estado || '');

const fechaCorta = (s) => (s ? new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '');

/** Auditorías ya pintadas, por id, para abrir su ficha al tocarlas. */
const vistas = new Map();

/** Fila de una auditoría y su PAC. Al tocarla abre su ficha dentro de la app (también si el PAC está cerrado). */
export function pacRow(x, { titulo = null } = {}) {
  const abierto = pacAbierto(x);
  const color = abierto ? (x.vencido ? 'red' : 'amber') : x.pacId ? 'green' : 'blue';
  const tareas = x.tareas != null ? `${x.completadas ?? 0}/${x.tareas} tareas` : '';
  // Lo urgente primero (estado, tareas y plazo): en el iPhone la línea se corta por el final.
  const sub = [
    `PAC ${String(x.estado || 'Sin PAC').toLowerCase()}`,
    tareas,
    abierto && x.pacLimite && (x.vencido ? `venció el ${fechaCorta(x.pacLimite)}` : `vence el ${fechaCorta(x.pacLimite)}`),
    `auditoría del ${fechaCorta(x.fecha)}`,
  ].filter(Boolean).map(esc).join(' · ');
  const key = String(x.id || x.pacId || `${x.codigo}-${x.fecha}`);
  vistas.set(key, { ...x, titulo: titulo || x.restaurante || null });
  return `<button type="button" class="li" data-if-pac="${esc(key)}" style="width:100%;text-align:left;color:inherit">
    <span class="li-icon ${color}">${icon('audit', 'sm')}</span><div class="li-main"><div class="li-title">${esc(titulo || x.proceso || 'Auditoría')}</div><div class="li-sub">${sub}</div></div>${icon('right', 'sm')}</button>`;
}

const fechaLarga = (s) => (s ? new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** Ficha de una auditoría y su PAC con los datos del informe de iFlares (abierto o cerrado). */
export function openPac(key) {
  const x = vistas.get(String(key));
  if (!x) return;
  const abierto = pacAbierto(x);
  const id = IFLARES_LOCALES.find((r) => r[0] === x.codigo)?.[2];
  // Un PAC abierto se ve en los chequeos del local; uno cerrado ya no sale ahí, solo en Reportes → PACs.
  const href = abierto && id ? `${IFLARES_BASE}/processes/${id}` : iflaresUrl('pacs');
  const prop = (k, v) => (v || v === 0 ? `<dt>${k}</dt><dd>${esc(String(v))}</dd>` : '');
  const pct = x.puntuacion != null ? `${Math.round(x.puntuacion * 100)} %` : '';
  const tareas = x.tareas != null ? `${x.completadas ?? 0} de ${x.tareas}${x.vencidas ? ` · ${x.vencidas} vencidas` : ''}` : '';
  openSheet({
    title: x.proceso || 'Auditoría',
    body: `<div class="stack">
      <div><b>${esc(x.titulo || x.restaurante || x.codigo || '')}</b><div class="xs subtle">${esc([`Código ${x.codigo}`, x.id && `auditoría ${x.id}`].filter(Boolean).join(' · '))}</div></div>
      <dl class="props">${prop('Auditoría', fechaLarga(x.fecha))}${prop('Estado del PAC', x.estado || 'Sin PAC')}${prop('Tareas completadas', tareas)}${prop('Puntuación del PAC', pct)}
        ${prop('PAC lanzado', fechaLarga(x.pacLanzado))}${prop('Fecha límite', fechaLarga(x.pacLimite) + (abierto && x.vencido ? ' (vencido)' : ''))}${prop('Aprobado', fechaLarga(x.aprobado))}${prop('Cerrado', fechaLarga(x.cerrado))}</dl>
      ${abierto ? '' : '<p class="xs subtle" style="margin:0">En iFlares, los PAC cerrados están en Reportes → PACs: filtra por este local para ver el detalle.</p>'}
    </div>`,
    footer: `<a class="btn primary" href="${href}" target="_blank" rel="noopener">${icon('external', 'sm')}${abierto ? 'Abrir en iFlares' : 'Ver en Reportes → PACs'}</a>`,
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-if-pac]');
    if (b) { e.preventDefault(); openPac(b.dataset.ifPac); }
  });
}
