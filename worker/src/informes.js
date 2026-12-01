// Informes de visita (pie «UDO / INFORME DE VISITAS») de cada local: fortalezas, mejoras, acciones, conclusión y seguimiento.
// Son datos internos de Alberto: se guardan solo en D1 (`records`, system = 'backend', collection = 'informesVisita'),
// nunca en el repositorio (público) ni en Notion. Llegan a la app por la sincronización normal (/api/data).
// La fecha del informe más reciente es la «Última visita» del local en la app.
import { HttpError, now, audit, json } from './util.js';

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const lista = (a, maxItems = 25, max = 400) => (Array.isArray(a) ? a : []).map((x) => clean(x, max)).filter(Boolean).slice(0, maxItems);
const ESTADOS = ['Corregido', 'Pendiente'];

/** Id estable por local y fecha: volver a pegar el mismo informe lo actualiza en vez de duplicarlo. */
export const informeId = (localId, fecha) => `iv-${String(localId).replace(/[^\w]/g, '').slice(-12)}-${fecha.replace(/-/g, '')}`;

/** Crea o actualiza un informe. body: { localId, fecha (aaaa-mm-dd), titulo?, destacado?, fortalezas[], mejoras[], acciones[], conclusion, seguimiento[{texto, estado}], fotos? } */
export async function save(env, body, session) {
  const localId = clean(body?.localId, 64);
  const fecha = clean(body?.fecha, 10);
  if (!localId) throw new HttpError(400, 'Falta el local');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) throw new HttpError(400, 'Fecha de visita no válida');
  const loc = await env.DB.prepare("SELECT json_extract(data, '$.nombre') n FROM records WHERE collection = 'locales' AND ref = ? AND deleted = 0").bind(localId).first();
  if (!loc) throw new HttpError(400, 'El local indicado no existe');
  const seguimiento = (Array.isArray(body?.seguimiento) ? body.seguimiento : []).slice(0, 25)
    .map((s) => ({ texto: clean(s?.texto, 400), estado: ESTADOS.includes(s?.estado) ? s.estado : null })).filter((s) => s.texto);
  const data = {
    localId, localNombre: loc.n, fecha, titulo: clean(body?.titulo, 120) || loc.n, destacado: !!body?.destacado,
    fortalezas: lista(body?.fortalezas), mejoras: lista(body?.mejoras), acciones: lista(body?.acciones),
    conclusion: clean(body?.conclusion, 1500), seguimiento, fotos: Math.max(0, Math.min(50, parseInt(body?.fotos, 10) || 0)),
    origen: 'Informe de visitas (UDO)',
  };
  if (!data.fortalezas.length && !data.mejoras.length && !data.acciones.length && !data.conclusion) throw new HttpError(400, 'El informe está vacío');
  const id = informeId(localId, fecha);
  const t = now();
  const prev = await env.DB.prepare("SELECT data FROM records WHERE system = 'backend' AND ref = ? AND deleted = 0").bind(id).first();
  const item = { id, ...data, creado: prev ? JSON.parse(prev.data).creado || t : t, actualizado: t };
  await env.DB.prepare(`INSERT INTO records (system, ref, collection, data, updated_at, synced_at, deleted) VALUES ('backend', ?, 'informesVisita', ?, ?, ?, 0)
    ON CONFLICT(system, ref) DO UPDATE SET collection = excluded.collection, data = excluded.data, updated_at = excluded.updated_at, synced_at = excluded.synced_at, deleted = 0`)
    .bind(id, JSON.stringify(item), t, t).run();
  await audit(env, prev ? 'informe.update' : 'informe.create', { actor: session.user, target: id, result: 'ok', detail: `${loc.n} · ${fecha}` });
  return json({ ok: true, item, actualizado: !!prev });
}

export async function remove(env, id, session) {
  const r = await env.DB.prepare("UPDATE records SET deleted = 1, data = '{}', synced_at = ? WHERE system = 'backend' AND collection = 'informesVisita' AND ref = ?").bind(now(), id).run();
  if (!r.meta?.changes) throw new HttpError(404, 'Informe no encontrado');
  await audit(env, 'informe.delete', { actor: session.user, target: id, result: 'ok' });
  return json({ ok: true });
}
