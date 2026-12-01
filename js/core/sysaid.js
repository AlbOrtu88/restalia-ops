// SysAid (tickets del Call Center de Grupo Restalia): quejas e incidencias de clientes asignadas a Alberto.
// La app solo LEE sus tickets abiertos (sin descripciones) y abre cada uno en SysAid para responder allí.
// Rutas del portal clásico comprobadas el 1-dic-2026 con la sesión de Alberto:
//   /servicePortal (inicio, «Enviar un incidente/solicitud»), /servicePortal/scoreboard («My Activities»),
//   /servicePortal/SRview/<id> (un ticket, con «Agregar nota»).
// El título de cada ticket es el nombre del local tal como figura en iFlares: «TGB CC PLANETOCIO (COLLADO VILLALBA)».
import { norm, esc } from './utils.js';
import { icon } from './ui.js';
import { request } from '../adapters/backend.js';
import { iflaresNombre } from './iflares.js';

export const SA_WEB = 'https://gruporestalia.sysaidit.com';
export const saPortalUrl = () => `${SA_WEB}/servicePortal`;
export const saMisTicketsUrl = () => `${SA_WEB}/servicePortal/scoreboard`;
export const saTicketUrl = (id) => `${SA_WEB}/servicePortal/SRview/${encodeURIComponent(id)}`;

const clave = (t) => norm(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();

/** ¿Este ticket es de este local? Por el nombre de iFlares (el mismo que usa el Call Center) o el de la app. */
export function esDelLocal(t, l) {
  const tit = clave(t?.titulo);
  if (!tit || !l) return false;
  const nombres = [iflaresNombre(l), l.nombre].filter(Boolean).map(clave);
  return nombres.some((n) => n === tit || (n.length > 12 && (tit.startsWith(n) || n.startsWith(tit))));
}
export const ticketsDe = (l, items = []) => items.filter((t) => esDelLocal(t, l));

// ---------- Lectura (caché en memoria 2 minutos) ----------
let cache = null;
export async function saTickets({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < 2 * 6e4) return cache.p;
  const p = request('/sysaid/tickets', { system: 'SysAid', timeout: 30000 });
  cache = { at: Date.now(), p };
  p.catch(() => { cache = null; });
  return p;
}
export const clearCache = () => { cache = null; };

let statusP = null;
export function saStatus(fresh = false) {
  if (fresh || !statusP) statusP = request('/sysaid/status', { system: 'SysAid' }).catch(() => ({ connected: false }));
  return statusP;
}

/** Fila de un ticket: abre su página en SysAid (allí se responde con «Agregar nota»). */
export function ticketRow(t, { showTitle = true } = {}) {
  const color = /alta|urgente|cr[ií]tica/i.test(t.prioridad) ? 'red' : /media/i.test(t.prioridad) ? 'amber' : 'blue';
  const dias = t.creado ? Math.max(0, Math.round((Date.now() - new Date(t.creado)) / 864e5)) : null;
  const sub = [showTitle && `#${t.id}`, showTitle && t.tipo, t.estado, t.prioridad && `Prioridad ${t.prioridad.toLowerCase()}`, dias != null && (dias === 0 ? 'abierto hoy' : `hace ${dias} ${dias === 1 ? 'día' : 'días'}`)].filter(Boolean).map(esc).join(' · ');
  return `<a class="li" href="${saTicketUrl(t.id)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">
    <span class="li-icon ${color}">${icon('alert', 'sm')}</span><div class="li-main"><div class="li-title">${showTitle ? esc(t.titulo) : `${esc(t.tipo || 'Ticket')} #${esc(t.id)}`}</div><div class="li-sub">${sub}</div></div>${icon('external', 'sm')}</a>`;
}

/** Botón «SysAid» para la ficha de un local: abre «Mis tickets». */
export const sysaidButton = (cls = 'btn sm') => `<a class="${cls}" href="${saMisTicketsUrl()}" target="_blank" rel="noopener" title="Tus tickets en SysAid">${icon('external', 'sm')}SysAid</a>`;
