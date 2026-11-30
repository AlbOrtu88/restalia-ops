// Contactos de los locales: franquiciados, encargados… con botón de llamar y de WhatsApp.
// · Los de Notion (base «Contactos») son de solo lectura.
// · Los añadidos desde la app se guardan en el backend privado (no en el repositorio público ni en Notion) y llegan
//   a todos los dispositivos con la sincronización normal.
import * as store from '../core/store.js';
import { icon, badge, empty, pageHead, field, readForm, openSheet, confirmSheet, toast, on } from '../core/ui.js';
import { esc, matches } from '../core/utils.js';
import { request, backendConfigured } from '../adapters/backend.js';
import { pull } from '../core/sync.js';
import { parseList, fmtPhone, telUrl, whatsappUrl, normPhone } from '../core/contactos.js';

const st = { q: '', solo: '' };
const ROLES = ['Franquiciado', 'Franquiciada', 'Gerente', 'Encargado', 'Encargada', 'Otro'];
const isPrivate = (c) => c.source?.system === 'backend';
const localesReales = () => store.all('locales').filter((l) => !l.demo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
const localOptions = (extra = 'Sin local / no está en mi cartera') => [{ value: '', label: extra }, ...localesReales().map((l) => ({ value: l.id, label: l.nombre }))];

/** Contactos de un local (para la ficha del local). */
export const contactosDe = (localId) => store.all('contactos').filter((c) => c.localId === localId && c.telefono);

/** Fila de contacto con botones de llamar y WhatsApp. */
export function contactRow(c, { showLocal = true } = {}) {
  const sub = [c.rol, showLocal ? (c.localId ? store.localName(c.localId) : c.pista ? `Sin local · «${c.pista}»` : 'Sin local') : null, fmtPhone(c.telefono)].filter(Boolean).map(esc).join(' · ');
  const btns = c.telefono ? `<div class="row" style="gap:8px;margin-top:8px"><a class="btn sm primary" href="${telUrl(c.telefono)}" data-stop aria-label="Llamar a ${esc(c.nombre)}">${icon('phone', 'sm')}Llamar</a><a class="btn sm" href="${whatsappUrl(c.telefono)}" target="_blank" rel="noopener" data-stop aria-label="WhatsApp a ${esc(c.nombre)}" style="color:#128C7E">${icon('chat', 'sm')}WhatsApp</a></div>` : '';
  return `<div class="li" ${isPrivate(c) ? `data-edit-contact="${esc(c.id)}"` : ''}><span class="li-icon blue">${icon('user', 'sm')}</span>
    <div class="li-main"><div class="li-title">${esc(c.nombre)} ${c.porConfirmar ? badge('Local por confirmar', 'amber') : ''}${c.source?.system === 'notion' ? ' <span class="xs subtle">Notion</span>' : ''}</div><div class="li-sub">${sub}</div>${btns}</div></div>`;
}

async function guardar(c) {
  if (!backendConfigured()) throw new Error('Conecta la app al backend (Configuración) para guardar teléfonos de forma privada.');
  const r = await request('/contactos', { method: 'POST', body: c, system: 'Contactos' });
  return r.item;
}
async function refrescar() { try { await pull(); } catch {} }

export function contactForm(c = {}, onSaved) {
  const isNew = !c.id;
  openSheet({
    title: isNew ? 'Nuevo contacto' : 'Editar contacto',
    body: `<form class="form" id="ct-form">
      ${field({ label: 'Nombre', name: 'nombre', value: c.nombre, required: true })}
      ${field({ label: 'Teléfono', name: 'telefono', type: 'tel', value: c.telefono ? fmtPhone(c.telefono) : '', required: true, placeholder: '+34 600 00 00 00' })}
      ${field({ label: 'Local', name: 'localId', options: localOptions(), value: c.localId || '' , hint: c.pista ? `Lo que pusiste: «${c.pista}»` : '' })}
      ${field({ label: 'Rol', name: 'rol', options: ROLES, value: c.rol || 'Franquiciado' })}
      ${field({ label: 'Notas', name: 'notas', type: 'textarea', value: c.notas || '', rows: 2 })}
      <p class="xs subtle">Se guarda solo en tu backend privado. No se publica ni se escribe en Notion.</p>
    </form>`,
    footer: `${!isNew ? `<button class="btn danger" data-del>${icon('trash', 'sm')}Eliminar</button>` : ''}<button class="btn" data-close>Cancelar</button><button class="btn primary" type="submit" form="ct-form">Guardar</button>`,
    onMount(el, close) {
      el.querySelector('#ct-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = readForm(e.target);
        if (!normPhone(d.telefono)) { toast('Revisa el teléfono', 'alert'); return; }
        try {
          await guardar({ ...d, id: c.id, pista: c.pista, porConfirmar: false });
          close(); toast('Contacto guardado'); await refrescar(); onSaved?.();
        } catch (err) { toast(err.message, 'alert'); }
      });
      el.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!(await confirmSheet({ title: 'Eliminar contacto', text: `Se borrará ${esc(c.nombre)} de todos tus dispositivos.`, confirm: 'Eliminar', danger: true }))) return;
        try { await request(`/contactos/${encodeURIComponent(c.id)}`, { method: 'DELETE', system: 'Contactos' }); close(); toast('Contacto eliminado'); await refrescar(); onSaved?.(); }
        catch (err) { toast(err.message, 'alert'); }
      });
    },
  });
}

/** Pegar una lista (de WhatsApp, notas…) y darla de alta de golpe, revisando el local de cada uno. */
function pasteList(onSaved) {
  const locales = localesReales();
  let rows = [];
  openSheet({
    title: 'Pegar lista de teléfonos', wide: true,
    body: `<div class="stack">
      <p class="small muted">Pega tal cual, por ejemplo «Carlos TGB Vaguada» y en la línea siguiente «+34 600 00 00 00». La app propone el local; revisa los marcados en ámbar.</p>
      <textarea class="input" id="ct-paste" rows="7" placeholder="Nombre MARCA Local&#10;+34 600 00 00 00"></textarea>
      <div id="ct-preview"></div>
    </div>`,
    footer: `<button class="btn" data-close>Cancelar</button><button class="btn primary" data-save disabled>Guardar</button>`,
    onMount(el, close) {
      const prev = el.querySelector('#ct-preview'), btn = el.querySelector('[data-save]');
      const existing = new Set(store.all('contactos').map((c) => normPhone(c.telefono)).filter(Boolean));
      const paint = () => {
        rows = parseList(el.querySelector('#ct-paste').value, locales).map((r) => ({ ...r, ya: existing.has(r.telefono) }));
        btn.disabled = !rows.some((r) => !r.ya);
        btn.textContent = `Guardar ${rows.filter((r) => !r.ya).length || ''}`.trim();
        prev.innerHTML = rows.length ? `<div class="list">${rows.map((r, i) => `<div class="li"><div class="li-main">
            <div class="li-title">${esc(r.nombre)} · <span class="mono">${esc(fmtPhone(r.telefono))}</span> ${r.ya ? badge('Ya está', 'green') : !r.seguro ? badge('Revisar local', 'amber') : ''}</div>
            <div class="li-sub">«${esc(r.pista || '—')}»</div>
            ${r.ya ? '' : `<select class="input" data-row="${i}" style="margin-top:6px;min-height:36px;font-size:14px">${localOptions('Sin local / no está en mi cartera').map((o) => `<option value="${esc(o.value)}" ${o.value === (r.localId || '') ? 'selected' : ''}>${esc(r.candidatos.length > 1 && r.candidatos.includes(o.value) ? `★ ${o.label}` : o.label)}</option>`).join('')}</select>`}
          </div></div>`).join('')}</div>` : '<p class="small subtle">Aún no se reconoce ningún teléfono.</p>';
      };
      el.querySelector('#ct-paste').addEventListener('input', paint);
      on(prev, 'change', 'select[data-row]', (e, s) => { const r = rows[+s.dataset.row]; r.localId = s.value || null; r.seguro = true; });
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        let ok = 0;
        for (const r of rows.filter((x) => !x.ya)) {
          try { await guardar({ nombre: r.nombre, telefono: r.telefono, localId: r.localId, pista: r.pista, rol: 'Franquiciado', porConfirmar: !r.seguro }); ok++; }
          catch (err) { toast(`${r.nombre}: ${err.message}`, 'alert'); }
        }
        if (ok) { toast(`${ok} contacto${ok > 1 ? 's' : ''} guardado${ok > 1 ? 's' : ''}`); close(); await refrescar(); onSaved?.(); } else btn.disabled = false;
      });
    },
  });
}

function list(view) {
  const all = store.all('contactos').filter((c) => c.telefono);
  const shown = all.filter((c) => (!st.solo || (st.solo === 'revisar' ? c.porConfirmar || !c.localId : true))
    && matches({ ...c, _local: c.localId ? store.localName(c.localId) : '' }, st.q, ['nombre', 'telefono', 'rol', '_local', 'pista']))
    .sort((a, b) => (+!!b.porConfirmar - +!!a.porConfirmar) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const revisar = all.filter((c) => c.porConfirmar || !c.localId).length;
  view.innerHTML = `
    ${pageHead('Contactos', 'Franquiciados y encargados de tus locales', `<button class="btn sm" data-paste>${icon('upload', 'sm')}Pegar lista</button><button class="btn primary sm" data-new>${icon('plus', 'sm')}Añadir</button>`)}
    <div class="row wrap" style="margin-bottom:12px;gap:8px">
      <input class="input" id="ct-q" placeholder="Buscar nombre, local o teléfono" value="${esc(st.q)}" style="flex:1;min-width:200px">
      ${revisar ? `<button class="btn sm ${st.solo ? 'primary' : ''}" data-solo>${st.solo ? 'Ver todos' : `Por revisar · ${revisar}`}</button>` : ''}
    </div>
    <div class="card"><div class="list">${shown.map((c) => contactRow(c)).join('') || empty(all.length ? 'Ningún contacto coincide' : 'Aún no hay teléfonos. Pulsa «Pegar lista» para añadir varios de golpe.', 'users')}</div></div>
    <p class="xs subtle" style="margin-top:8px">Los teléfonos se guardan en tu backend privado: no van al repositorio público ni a Notion. Toca un contacto para editarlo o cambiar su local.</p>`;
  const q = view.querySelector('#ct-q');
  q.addEventListener('input', () => { st.q = q.value; const pos = q.selectionStart; list(view); const n = view.querySelector('#ct-q'); n.focus(); n.setSelectionRange(pos, pos); });
  if (!view._ct) {
    view._ct = 1;
    on(view, 'click', '[data-new]', () => contactForm({}, () => list(view)));
    on(view, 'click', '[data-paste]', () => pasteList(() => list(view)));
    on(view, 'click', '[data-solo]', () => { st.solo = st.solo ? '' : 'revisar'; list(view); });
    on(view, 'click', '[data-edit-contact]', (e, el) => { if (e.target.closest('[data-stop]')) return; const c = store.find('contactos', el.dataset.editContact); if (c) contactForm(c, () => list(view)); });
  }
}

export default {
  id: 'contactos', title: 'Contactos', icon: 'users',
  render(view) { list(view); },
};
