// SysAid (tickets del Call Center de Grupo Restalia): quejas e incidencias de clientes asignadas a Alberto.
// La app solo LEE sus tickets abiertos (sin descripciones) y abre cada uno en SysAid para responder allí.
// Rutas del portal clásico comprobadas el 1-dic-2026 con la sesión de Alberto:
//   /servicePortal (inicio, «Enviar un incidente/solicitud»), /servicePortal/scoreboard («My Activities»),
//   /servicePortal/SRview/<id> (un ticket, con «Agregar nota»).
// El título de cada ticket es el nombre del local tal como figura en iFlares: «TGB CC PLANETOCIO (COLLADO VILLALBA)».
import { norm, esc } from './utils.js';
import { icon, openSheet } from './ui.js';
import { request } from '../adapters/backend.js';
import { iflaresNombre } from './iflares.js';

export const SA_WEB = 'https://gruporestalia.sysaidit.com';
export const saPortalUrl = () => `${SA_WEB}/servicePortal`;
export const saMisTicketsUrl = () => `${SA_WEB}/servicePortal/scoreboard`;
export const saTicketUrl = (id) => `${SA_WEB}/servicePortal/SRview/${encodeURIComponent(id)}`;

const clave = (t) => norm(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();

// Marca al principio del título. El Call Center a veces pone otra marca del mismo local
// («TCO CC VALLSUR (VALLADOLID)» es el 100M CC Vallsur, 1-dic-2026), así que se compara también sin ella.
const MARCA = /^(100m blue|100 montaditos|100m|mls|cls|tgb|tco|blue)\s+/;
const sinMarca = (t) => clave(t).replace(MARCA, '');
const nombresDe = (l) => [iflaresNombre(l), l?.nombre].filter(Boolean).map(clave);

/** ¿Este ticket es exactamente de este local? Por el nombre de iFlares (el mismo que usa el Call Center) o el de la app. */
export function esDelLocal(t, l) {
  const tit = clave(t?.titulo);
  if (!tit || !l) return false;
  return nombresDe(l).some((n) => n === tit || (n.length > 12 && (tit.startsWith(n) || n.startsWith(tit))));
}

/** Local de un ticket: por nombre exacto y, si no, sin la marca cuando solo un local de la cartera encaja. */
export function localDeTicket(t, locs = []) {
  const exacto = locs.find((l) => esDelLocal(t, l));
  if (exacto) return exacto;
  const resto = sinMarca(t?.titulo);
  if (resto.length < 8) return null;
  const cands = locs.filter((l) => nombresDe(l).some((n) => sinMarca(n) === resto));
  return cands.length === 1 ? cands[0] : null;
}
export const ticketsDe = (l, items = [], locs = [l]) => items.filter((t) => localDeTicket(t, locs)?.id === l.id);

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

/** Fila de un ticket: al tocarla se abre su ficha (qué ha pasado y notas) dentro de la app. */
export function ticketRow(t, { showTitle = true } = {}) {
  const color = /alta|urgente|cr[ií]tica/i.test(t.prioridad) ? 'red' : /media/i.test(t.prioridad) ? 'amber' : 'blue';
  const dias = t.creado ? Math.max(0, Math.round((Date.now() - new Date(t.creado)) / 864e5)) : null;
  const sub = [showTitle && `#${t.id}`, showTitle && t.tipo, t.estado, t.prioridad && `Prioridad ${t.prioridad.toLowerCase()}`, dias != null && (dias === 0 ? 'abierto hoy' : `hace ${dias} ${dias === 1 ? 'día' : 'días'}`)].filter(Boolean).map(esc).join(' · ');
  return `<button type="button" class="li" data-sa-ticket="${esc(t.id)}" style="width:100%;text-align:left;color:inherit">
    <span class="li-icon ${color}">${icon('alert', 'sm')}</span><div class="li-main"><div class="li-title">${showTitle ? esc(t.titulo) : `${esc(t.tipo || 'Ticket')} #${esc(t.id)}`}</div><div class="li-sub">${sub}</div></div>${icon('right', 'sm')}</button>`;
}

/** Ficha de un ticket: la descripción y las notas se piden a SysAid al abrirla y no se guardan en ningún sitio. */
export function openTicket(id) {
  openSheet({
    title: `Ticket #${id}`,
    body: '<div data-sa-body><p class="small subtle">Cargando de SysAid…</p></div>',
    footer: `<a class="btn primary" href="${saTicketUrl(id)}" target="_blank" rel="noopener">${icon('external', 'sm')}Responder en SysAid</a>`,
    async onMount(el) {
      const box = el.querySelector('[data-sa-body]');
      try {
        const t = await request(`/sysaid/ticket?id=${encodeURIComponent(id)}`, { system: 'SysAid', timeout: 30000 });
        const fecha = t.creado ? new Date(t.creado).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        const prop = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '');
        box.innerHTML = `<div class="stack">
          <div><b>${esc(t.titulo || '')}</b><div class="xs subtle">${esc([t.tipo, t.estado, t.prioridad && `prioridad ${t.prioridad.toLowerCase()}`].filter(Boolean).join(' · '))}</div></div>
          <dl class="props">${prop('Categoría', t.categoria)}${prop('Abierto', fecha)}${prop('Asignado a', t.asignado)}</dl>
          <div><div class="xs subtle" style="margin-bottom:4px">Qué ha pasado</div><p style="white-space:pre-wrap;margin:0">${esc(t.descripcion || 'Sin descripción.')}</p></div>
          ${t.solucion ? `<div><div class="xs subtle" style="margin-bottom:4px">Solución</div><p style="white-space:pre-wrap;margin:0">${esc(t.solucion)}</p></div>` : ''}
          <div><div class="xs subtle" style="margin-bottom:4px">Notas · ${t.notas?.length || 0}</div>${(t.notas || []).map((n) => `<p class="small" style="white-space:pre-wrap;margin:0 0 8px">${esc(n.replace(/\r?\n\t?/g, '\n'))}</p>`).join('') || '<p class="small subtle" style="margin:0">Todavía sin notas.</p>'}</div>
        </div>`;
      } catch (e) { box.innerHTML = `<p class="small">${esc(e.message)}</p><p class="small subtle">Puedes abrirlo directamente en SysAid con el botón de abajo.</p>`; }
    },
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-sa-ticket]');
    if (b) { e.preventDefault(); openTicket(b.dataset.saTicket); }
  });
}

/** Botón «SysAid» para la ficha de un local: abre «Mis tickets». */
export const sysaidButton = (cls = 'btn sm') => `<a class="${cls}" href="${saMisTicketsUrl()}" target="_blank" rel="noopener" title="Tus tickets en SysAid">${icon('external', 'sm')}SysAid</a>`;
