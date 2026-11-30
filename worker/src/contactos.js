// Contactos privados (franquiciados, encargados…) guardados solo en el backend (D1), nunca en el repositorio ni en GitHub Pages.
// Se guardan en `records` con system = 'backend' y collection = 'contactos', así que llegan a la app por la sincronización
// normal (/api/data) junto a los contactos de Notion. Nada de esto se escribe en Notion.
import { HttpError, now, audit, json, randomToken } from './util.js';

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Teléfono a formato +34XXXXXXXXX. Si no lleva prefijo y tiene 9 cifras se asume España. */
export function normPhone(raw) {
  const s = String(raw || '').replace(/[^\d+]/g, '');
  let d = s.replace(/^00/, '+');
  if (!d.startsWith('+')) d = d.length === 9 ? `+34${d}` : `+${d}`;
  return /^\+\d{8,15}$/.test(d) ? d : null;
}

async function localNombre(env, localId) {
  if (!localId) return null;
  const row = await env.DB.prepare("SELECT json_extract(data, '$.nombre') n FROM records WHERE collection = 'locales' AND ref = ? AND deleted = 0").bind(localId).first();
  if (!row) throw new HttpError(400, 'El local indicado no existe');
  return row.n;
}

/** Crea o actualiza un contacto. body: { id?, nombre, telefono, localId?, rol?, notas?, porConfirmar? } */
export async function save(env, body, session) {
  const nombre = clean(body?.nombre, 80);
  const telefono = normPhone(body?.telefono);
  if (!nombre) throw new HttpError(400, 'Falta el nombre');
  if (!telefono) throw new HttpError(400, 'Teléfono no válido');
  const id = /^ct-[\w-]{6,40}$/.test(body?.id || '') ? body.id : `ct-${randomToken(9)}`;
  const localId = body?.localId ? String(body.localId).slice(0, 64) : null;
  const t = now();
  const prev = await env.DB.prepare("SELECT data FROM records WHERE system = 'backend' AND ref = ?").bind(id).first();
  const data = {
    id, nombre, telefono, localId, localNombre: await localNombre(env, localId),
    rol: clean(body?.rol, 40) || 'Franquiciado', notas: clean(body?.notas, 500) || null,
    porConfirmar: !!body?.porConfirmar, pista: clean(body?.pista, 120) || null,
    origen: 'Privado (backend)', creado: prev ? JSON.parse(prev.data).creado || t : t,
  };
  await env.DB.prepare(`INSERT INTO records (system, ref, collection, data, updated_at, synced_at, deleted) VALUES ('backend', ?, 'contactos', ?, ?, ?, 0)
    ON CONFLICT(system, ref) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, synced_at = excluded.synced_at, deleted = 0`)
    .bind(id, JSON.stringify(data), t, t).run();
  // En el registro de auditoría no se guarda el teléfono.
  await audit(env, prev ? 'contacto.update' : 'contacto.create', { actor: session.user, target: id, result: 'ok', detail: nombre });
  return json({ ok: true, item: data });
}

export async function remove(env, id, session) {
  const r = await env.DB.prepare("UPDATE records SET deleted = 1, data = '{}', synced_at = ? WHERE system = 'backend' AND collection = 'contactos' AND ref = ?").bind(now(), id).run();
  if (!r.meta?.changes) throw new HttpError(404, 'Contacto no encontrado');
  await audit(env, 'contacto.delete', { actor: session.user, target: id, result: 'ok' });
  return json({ ok: true });
}
