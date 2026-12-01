// Informes de visita (pie «UDO / INFORME DE VISITAS») en la app: tarjeta en la ficha del local, informe completo y alta pegando el texto.
// Los informes son privados: viven en el backend (D1) y llegan por la sincronización. Ver worker/src/informes.js.
import * as store from './store.js';
import { icon, badge, openSheet, toast, on, confirmSheet } from './ui.js';
import { esc, fmtDateFull } from './utils.js';
import { request, backendConfigured } from '../adapters/backend.js';
import { pull } from './sync.js';
import { parseInforme } from './informe-parser.js';

const dia = (f) => `${f}T12:00:00`;
/** «hoy», «ayer», «hace 13 días»… a partir de aaaa-mm-dd. */
const hace = (f) => { const d = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(dia(f)).getTime()) / 864e5); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
const pendientes = (x) => (x.seguimiento || []).filter((s) => s.estado === 'Pendiente');
const estadoBadge = (e) => (e === 'Corregido' ? badge('Corregido', 'green') : e === 'Pendiente' ? badge('Pendiente', 'red') : '');
const bullets = (arr, cls = '') => (arr?.length ? `<ul class="iv-list ${cls}">${arr.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="small subtle">—</p>');
const seguimientoHtml = (x) => (x.seguimiento?.length
  ? `<ul class="iv-list">${x.seguimiento.map((s) => `<li>${esc(s.texto)} ${estadoBadge(s.estado)}</li>`).join('')}</ul>`
  : '<p class="small subtle">Sin información de correcciones registrada.</p>');

/** Resumen de una línea para listas: «5 acciones · 1 pendiente». */
export function resumenCorto(x) {
  const p = pendientes(x).length, c = (x.seguimiento || []).filter((s) => s.estado === 'Corregido').length;
  return [`${x.acciones?.length || 0} acciones`, `${x.mejoras?.length || 0} mejoras`, c ? `${c} corregido${c > 1 ? 's' : ''}` : '', p ? `${p} pendiente${p > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
}
export const informeBadge = (x) => (pendientes(x).length ? badge(`${pendientes(x).length} pendiente${pendientes(x).length > 1 ? 's' : ''}`, 'red') : (x.seguimiento || []).length ? badge('Con seguimiento', 'green') : badge('Sin seguimiento', 'off'));

/** Fila de lista (ficha del local y lista de Visitas). Abre el informe completo. */
export function informeRow(x, { showLocal = false } = {}) {
  return `<div class="li" data-informe="${esc(x.id)}" role="button" tabindex="0"><span class="li-icon blue">${icon('doc', 'sm')}</span><div class="li-main"><div class="li-title">${showLocal ? esc(store.localName(x.localId)) : 'Informe de visita'}${x.destacado ? ' ★' : ''}</div><div class="li-sub">${fmtDateFull(dia(x.fecha))} · ${esc(resumenCorto(x))}</div></div>${informeBadge(x)}</div>`;
}

/** Tarjeta para la ficha del local: el informe más reciente con lo importante a la vista. */
export function informeCard(localId) {
  const list = store.informesDe(localId);
  const x = list[0];
  const head = `<div class="card-h"><h3>Informes de visita</h3><button class="btn sm" data-informe-add>${icon('plus', 'sm')}Añadir</button></div>`;
  if (!x) return `<div class="card">${head}<p class="small subtle" style="padding:0 16px 14px">Sin informes para este local. Pulsa «Añadir» y pega el texto del informe.</p></div>`;
  return `<div class="card">${head}<div class="card-b stack">
    <div class="row between wrap"><div><b>${fmtDateFull(dia(x.fecha))}</b> <span class="subtle small">· ${hace(x.fecha)}</span></div>${informeBadge(x)}</div>
    ${x.conclusion ? `<p class="small" style="margin:0">${esc(x.conclusion)}</p>` : ''}
    <div><h4 class="subtle" style="margin:4px 0">Acciones prioritarias</h4>${bullets(x.acciones)}</div>
    <div><h4 class="subtle" style="margin:4px 0">Correcciones / seguimiento</h4>${seguimientoHtml(x)}</div>
    <div class="btn-row"><button class="btn sm primary" data-informe="${esc(x.id)}">${icon('doc', 'sm')}Ver informe completo</button></div>
  </div>${list.length > 1 ? `<div class="list" style="border-top:1px solid var(--border)">${list.slice(1).map((y) => informeRow(y)).join('')}</div>` : ''}</div>`;
}

/** Informe completo en una hoja. */
export function openInforme(id, onChange) {
  const x = (store._raw('informesVisita') || []).find((r) => r.id === id);
  if (!x) { toast('Informe no encontrado', 'alert'); return; }
  openSheet({
    title: `Informe de visita · ${fmtDateFull(dia(x.fecha))}`, wide: true,
    body: `<div class="stack">
      <div><a href="#/locales/${esc(x.localId)}" data-close><b>${esc(store.localName(x.localId) !== '—' ? store.localName(x.localId) : x.localNombre)}</b></a>${x.destacado ? ' ★' : ''}<div class="small subtle">Fecha de visita: ${fmtDateFull(dia(x.fecha))} · ${hace(x.fecha)}</div></div>
      <div class="detail-grid iv-grid"><div class="stack">
        <div><h4 class="subtle">Fortalezas</h4>${bullets(x.fortalezas, 'ok')}</div>
        <div><h4 class="subtle">Mejoras detectadas</h4>${bullets(x.mejoras, 'warn')}</div>
        <div><h4 class="subtle">Acciones prioritarias</h4>${bullets(x.acciones)}</div>
        <div><h4 class="subtle">Conclusión</h4><p class="small">${esc(x.conclusion || '—')}</p></div>
      </div><div class="stack">
        <div><h4 class="subtle">Correcciones / seguimiento</h4>${seguimientoHtml(x)}</div>
        ${x.fotos ? `<p class="small subtle">${icon('camera', 'sm')} ${x.fotos} fotos en el informe original.</p>` : ''}
        <p class="xs subtle">Informe de visitas (UDO). Guardado de forma privada en el backend, no en Notion.</p>
      </div></div></div>`,
    footer: `<button class="btn danger sm" data-del>${icon('trash', 'sm')}Eliminar</button><span style="flex:1"></span><button class="btn" data-close>Cerrar</button>`,
    onMount(el, close) {
      el.querySelector('[data-del]').addEventListener('click', async () => {
        if (!(await confirmSheet({ title: 'Eliminar informe', text: 'Se borra del backend privado para todos tus dispositivos.', confirm: 'Eliminar', danger: true }))) return;
        try { await request(`/informes/${encodeURIComponent(x.id)}`, { method: 'DELETE', system: 'Informes' }); await pull().catch(() => {}); close(); toast('Informe eliminado'); onChange?.(); }
        catch (e) { toast(e.message || 'No se pudo eliminar', 'alert'); }
      });
    },
  });
}

/** Busca el local por el título del informe («100M VIALIA (SALAMANCA)» → «100M CC VIALIA (SALAMANCA)»). */
export function adivinarLocal(titulo) {
  const n = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const STOP = new Set(['cc', 'calle', 'c', 'de', 'del', 'la', 'las', 'los', 'el', 'madrid', 'y']);
  const words = (s) => n(s).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
  const t = words(titulo);
  if (!t.length) return null;
  let best = null, score = 0;
  for (const l of store.all('locales')) {
    const lw = new Set(words(l.nombre));
    const s = t.filter((w) => lw.has(w)).length / t.length;
    if (s > score) { score = s; best = l; }
  }
  return score >= 0.6 ? best : null;
}

/** Alta de un informe pegando su texto. localId preselecciona el local (desde la ficha). */
export function informeForm(localId = '', onSaved) {
  const locs = store.all('locales').filter((l) => !l.demo).sort((a, b) => a.nombre.localeCompare(b.nombre));
  openSheet({
    title: 'Añadir informe de visita', wide: true,
    body: `<form class="form" id="iv-form">
      <div class="field"><label>Texto del informe</label><textarea class="input" name="texto" rows="10" placeholder="Pega aquí el informe completo: título, «Fecha de visita: dd/mm/aaaa», Fortalezas, Mejoras detectadas, Acciones prioritarias, Conclusión y Correcciones / seguimiento."></textarea><div class="hint">Se guarda de forma privada en el backend. Si ya hay un informe de ese local y esa fecha, se actualiza.</div></div>
      <div class="field"><label>Local</label><select class="input" name="localId" required><option value="">Elige un local</option>${locs.map((l) => `<option value="${esc(l.id)}" ${l.id === localId ? 'selected' : ''}>${esc(l.nombre)}</option>`).join('')}</select></div>
      <div id="iv-prev"></div>
    </form>`,
    footer: '<button class="btn" data-close>Cancelar</button><button class="btn primary" data-save disabled>Guardar informe</button>',
    onMount(el, close) {
      const f = el.querySelector('#iv-form'), prev = el.querySelector('#iv-prev'), save = el.querySelector('[data-save]');
      let parsed = null, tocado = !!localId;
      f.localId.addEventListener('change', () => { tocado = true; });
      const paint = () => {
        parsed = null; save.disabled = true;
        if (!f.texto.value.trim()) { prev.innerHTML = ''; return; }
        try { parsed = parseInforme(f.texto.value); }
        catch (e) { prev.innerHTML = `<div class="notice">${icon('alert')}<div>${esc(e.message)}</div></div>`; return; }
        if (!tocado) { const g = adivinarLocal(parsed.titulo); if (g) f.localId.value = g.id; }
        save.disabled = false;
        prev.innerHTML = `<div class="notice info">${icon('check')}<div><b>${esc(parsed.titulo || 'Informe')}</b> · ${fmtDateFull(dia(parsed.fecha))}<br>
          ${parsed.fortalezas.length} fortalezas · ${parsed.mejoras.length} mejoras · ${parsed.acciones.length} acciones · seguimiento: ${parsed.seguimiento.length ? parsed.seguimiento.map((s) => s.estado || 'nota').join(', ') : 'sin datos'}</div></div>`;
      };
      f.texto.addEventListener('input', paint);
      save.addEventListener('click', async () => {
        if (!parsed || !f.reportValidity()) return;
        if (!backendConfigured()) { toast('Conecta la app al backend (Configuración) para guardar informes de forma privada.', 'alert'); return; }
        save.disabled = true;
        try {
          const r = await request('/informes', { method: 'POST', body: { ...parsed, localId: f.localId.value }, system: 'Informes' });
          store.applyRemote([{ system: 'backend', ref: r.item.id, collection: 'informesVisita', data: r.item }]);
          close(); toast(r.actualizado ? 'Informe actualizado' : 'Informe guardado'); onSaved?.(r.item);
        } catch (e) { save.disabled = false; toast(e.message || 'No se pudo guardar', 'alert'); }
      });
    },
  });
}

/** Engancha los clics de [data-informe] y [data-informe-add] dentro de una vista (una sola vez por vista). */
export function bindInformes(view, getLocalId, refresh) {
  if (view._ivb) return; view._ivb = 1;
  on(view, 'click', '[data-informe]', (e, el) => openInforme(el.dataset.informe, refresh));
  on(view, 'click', '[data-informe-add]', () => informeForm(getLocalId?.() || '', refresh));
}

