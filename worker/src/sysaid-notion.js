// SysAid → Notion «Incidencias» (decidido por Alberto el 1-dic-2026: automático, en su base Incidencias).
// Cada ticket ABIERTO de SysAid se guarda una vez como incidencia en Notion (local, queja, categoría, notas y enlace),
// para no tener que ir a SysAid a leerlo. Cuando el ticket cambia, se actualizan sus notas («Acción correctiva»);
// cuando desaparece de los abiertos de SysAid, la incidencia se marca cerrada. En SysAid no se escribe nada.
// · Solo funciona con SysAid conectado, la base Incidencias configurada y NOTION_WRITES_ENABLED="true".
// · Qué ticket va con qué página se guarda cifrado en el vault («sysaid_notion»); no hay tablas nuevas.
// · Cada ejecución tiene un presupuesto de peticiones: los tickets nuevos se van creando poco a poco (cron cada 15 min).
import { Budget, now, norm, vaultGet, vaultSet, audit, HttpError } from './util.js';
import { schema, createPage, updatePage, dataSources, notionConfigured } from './notion.js';
import { ticketsAbiertos, detalle, saTicketUrl } from './sysaid.js';

const KEY = 'sysaid_notion';
const clave = (t) => norm(t).replace(/[^a-z0-9ñ]+/g, ' ').trim();
// El Call Center a veces pone otra marca delante («TCO CC VALLSUR» es el 100M CC Vallsur).
const sinMarca = (t) => clave(t).replace(/^(100m blue|100 montaditos|100m|mls|cls|tgb|tco|blue)\s+/, '');

export const activo = (env) => env.NOTION_WRITES_ENABLED === 'true' && notionConfigured(env) && !!dataSources(env).incidencias;

/** Local de Notion (id de página) para el título de un ticket: nombre igual o, sin la marca, si solo encaja uno. */
export function localPara(titulo, locales) {
  const t = clave(titulo);
  const exacto = locales.find((l) => clave(l.nombre) === t);
  if (exacto) return exacto;
  const resto = sinMarca(titulo);
  if (resto.length < 8) return null;
  const cands = locales.filter((l) => sinMarca(l.nombre) === resto);
  return cands.length === 1 ? cands[0] : null;
}

async function misLocales(env) {
  const { results } = await env.DB.prepare("SELECT ref, data FROM records WHERE collection = 'locales' AND system = 'notion' AND deleted = 0").all();
  return results.map((r) => ({ ref: r.ref, nombre: JSON.parse(r.data).nombre || '' }));
}

/** Opción del desplegable que mejor encaja (o null si la base no tiene ninguna parecida). */
function opcion(def, patrones) {
  const ops = def?.options || [];
  for (const re of patrones) { const o = ops.find((x) => re.test(x)); if (o) return o; }
  return null;
}

const notasTexto = (t) => (t.notas || []).map((n) => n.replace(/\r?\n\t?/g, '\n').trim()).join('\n\n') || '';

/**
 * Una pasada: crea las incidencias de los tickets nuevos, actualiza las notas de los que cambiaron y cierra las de los
 * tickets que ya no están abiertos. maxNuevos limita cuántas se crean en esta ejecución.
 */
export async function sincronizar(env, { budget = new Budget(30), maxNuevos = 4, trigger = 'cron' } = {}) {
  if (!activo(env)) return { skipped: 'Notion sin escrituras o sin base Incidencias' };
  if (!(await vaultGet(env, 'sysaid'))?.cookies?.length) return { skipped: 'SysAid sin conectar' };
  const estado = (await vaultGet(env, KEY)) || { tickets: {} };
  const map = estado.tickets || {};
  const abiertos = await ticketsAbiertos(env, budget);
  const ids = new Set(abiertos.map((t) => t.id));
  const sch = await schema(env, budget, 'incidencias');
  const prop = (f) => (sch.mapping[f] ? sch.properties[sch.mapping[f].property] : null);
  const abierta = opcion(prop('estado'), [/abiert/i, /pendiente/i, /nuev/i, /curso/i, /sin empezar|not started/i]);
  const cerrada = opcion(prop('estado'), [/cerrad/i, /resuelt/i, /hech/i, /complet|done/i]);
  const locales = await misLocales(env);
  const out = { creadas: 0, actualizadas: 0, cerradas: 0, pendientes: 0, errores: 0 };
  const guardar = () => vaultSet(env, KEY, { tickets: map, at: now() });

  // 1) Cerrar las incidencias de tickets que ya no están abiertos en SysAid.
  for (const [id, m] of Object.entries(map)) {
    if (ids.has(id) || m.cerrada) continue;
    if (budget.left < 3) break;
    try {
      if (cerrada) await updatePage(env, budget, 'incidencias', m.page, { estado: cerrada });
      m.cerrada = now(); out.cerradas++;
    } catch (e) { out.errores++; console.error('sysaid→notion cerrar', id, e.message); }
  }
  // 2) Crear las nuevas y actualizar las notas de las que cambiaron (por fecha de modificación en SysAid).
  for (const t of abiertos) {
    const m = map[t.id];
    if (m && !m.cerrada && m.actualizado === t.actualizado) continue;
    if (!m && out.creadas >= maxNuevos) { out.pendientes++; continue; }
    if (budget.left < 4) { out.pendientes++; continue; }
    try {
      const d = await detalle(env, t.id, budget);
      const notas = notasTexto(d);
      if (!m || m.cerrada) {
        const local = localPara(d.titulo || t.titulo, locales);
        const fields = {
          titulo: `SysAid #${t.id} · ${d.titulo || t.titulo}`,
          descripcion: `${d.descripcion || 'Sin descripción.'}\n\nTicket en SysAid: ${saTicketUrl(env, t.id)}`,
          categoria: d.categoria || null, accion: notas || null, estado: abierta,
          prioridad: opcion(prop('prioridad'), [new RegExp(`^${(d.prioridad || t.prioridad || '-').replace(/[^\wáéíóú]/gi, '')}$`, 'i')]),
          localRel: local?.ref || null, localNombre: local ? null : (d.titulo || t.titulo), fecha: d.creado || t.creado,
        };
        const page = await createPage(env, budget, 'incidencias', fields);
        map[t.id] = { page: page.id, actualizado: t.actualizado, notas: notas.length, creada: now() };
        out.creadas++;
      } else {
        if (notas && notas.length !== m.notas) { await updatePage(env, budget, 'incidencias', m.page, { accion: notas }); out.actualizadas++; }
        m.actualizado = t.actualizado; m.notas = notas.length;
      }
    } catch (e) { out.errores++; console.error('sysaid→notion', t.id, e.message); if (e.code === 'sysaid-auth') break; }
  }
  await guardar();
  if (out.creadas || out.cerradas || out.actualizadas || out.errores) {
    await audit(env, 'sysaid.notion', { actor: trigger, result: out.errores ? 'error' : 'ok', detail: JSON.stringify(out) });
  }
  return out;
}

/** GET /api/sysaid/notion → cuántos tickets abiertos ya están en Notion (sin datos de los tickets). */
export async function resumen(env) {
  const estado = (await vaultGet(env, KEY)) || { tickets: {} };
  const t = Object.values(estado.tickets || {});
  return { activo: activo(env), enNotion: t.filter((x) => !x.cerrada).length, cerradas: t.filter((x) => x.cerrada).length, at: estado.at || null };
}

export function requireActivo(env) {
  if (!activo(env)) throw new HttpError(409, 'Las escrituras en Notion están apagadas o falta la base Incidencias', 'writes-off');
}
