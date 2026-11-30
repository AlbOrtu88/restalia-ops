// Contactos de los locales: franquiciados, encargados… con botón de llamar y de WhatsApp.
// · Los de Notion (base «Contactos») son de solo lectura.
// · Los añadidos desde la app se guardan en el backend privado (no en el repositorio público ni en Notion) y llegan
//   a todos los dispositivos con la sincronización normal.
import * as store from '../core/store.js';
import { icon, badge, empty, pageHead, field, readForm, openSheet, confirmSheet, toast, on } from '../core/ui.js';
import { esc, matches } from '../core/utils.js';
import { request, backendConfigured } from '../adapters/backend.js';
import { pull } from '../core/sync.js';
import { parseList, fmtPhone, telUrl, whatsappUrl, normPhone, firstName, tipoDe, marcaDe, fillMessage } from '../core/contactos.js';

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

// ---------- Enviar a todos: WhatsApp de uno en uno ----------
// La app nunca envía nada: abre el chat de cada contacto con el mensaje ya escrito y Alberto pulsa «Enviar».
// Lo enviado se recuerda en este dispositivo (por teléfono) para no repetir a nadie.
const DIF_KEY = 'restalia.difusion';
const MENSAJE_INICIAL = 'Hola {nombre}, ¿qué tal? Soy Alberto Ortuño, vuestro nuevo asesor en Restalia. Voy a acompañaros en el día a día del local: dudas de operaciones, incidencias, proveedores y cualquier cosa en la que pueda echaros una mano. Me iré pasando por los locales y os avisaré antes de ir a cada uno. Os dejo este número para lo que necesitéis. ¡Un saludo y encantado!';
const TIPOS = [['', 'Todos'], ['FQ', 'Franquiciados'], ['GT', 'Gerentes']];
function difLoad() {
  try { const d = JSON.parse(localStorage.getItem(DIF_KEY) || 'null'); if (d && typeof d === 'object') return { texto: d.texto ?? MENSAJE_INICIAL, enviados: d.enviados || {} }; } catch {}
  return { texto: MENSAJE_INICIAL, enviados: {} };
}
function difSave(d) { try { localStorage.setItem(DIF_KEY, JSON.stringify(d)); } catch {} }

/** Destinatarios únicos por teléfono, con nombre de pila, tipo, marca y local. */
function destinatarios() {
  const seen = new Set();
  return store.all('contactos').filter((c) => normPhone(c.telefono))
    .map((c) => { const local = c.localId ? store.localName(c.localId) : ''; return { id: c.id, tel: normPhone(c.telefono), nombre: c.nombre, pila: firstName(c.nombre), tipo: tipoDe(c), marca: marcaDe(c, local), localId: c.localId || '', local }; })
    .sort((a, b) => a.local.localeCompare(b.local, 'es') || a.nombre.localeCompare(b.nombre, 'es'))
    .filter((r) => (seen.has(r.tel) ? false : (seen.add(r.tel), true)));
}

export function enviarATodos() {
  const d = difLoad();
  const f = { tipo: '', marca: '', local: '' };
  const saltados = new Set();
  const todos = destinatarios();
  const marcas = [...new Set(todos.map((r) => r.marca))].sort();
  const locales = [...new Map(todos.filter((r) => r.localId).map((r) => [r.localId, r.local])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  const chip = (k, v, label) => `<button type="button" class="chip ${f[k] === v ? 'on' : ''}" data-f="${k}" data-v="${esc(v)}">${esc(label)}</button>`;
  const msgDe = (r) => fillMessage(d.texto, { nombre: r.pila, local: r.local });
  const waBtn = (r, cls, label) => `<a class="btn ${cls}" href="${esc(whatsappUrl(r.tel, msgDe(r)))}" target="_blank" rel="noopener" data-open="${esc(r.tel)}" style="color:${cls.includes('primary') ? '' : '#128C7E'}">${icon('chat', 'sm')}${esc(label)}</a>`;

  openSheet({
    title: 'Enviar a todos por WhatsApp', wide: true,
    body: `<div class="stack">
      <div class="field"><label for="dif-txt">Mensaje</label>
        <textarea class="textarea" id="dif-txt" rows="4">${esc(d.texto)}</textarea>
        <div class="hint">{nombre} se cambia por el nombre de pila de cada uno y {local} por su local. La app abre cada chat con el mensaje escrito: tú pulsas «Enviar» en WhatsApp y vuelves aquí.</div></div>
      <div id="dif-filtros"></div>
      <div id="dif-main"></div>
    </div>`,
    footer: `<button class="btn" data-reset>${icon('refresh', 'sm')}Empezar de cero</button><button class="btn primary" data-close>Hecho</button>`,
    onMount(el) {
      const fil = el.querySelector('#dif-filtros'), main = el.querySelector('#dif-main');
      const lista = () => todos.filter((r) => (!f.tipo || r.tipo === f.tipo) && (!f.marca || r.marca === f.marca) && (!f.local || r.localId === f.local));
      const paintFiltros = () => {
        fil.innerHTML = `<div class="stack" style="gap:8px">
          <div class="chips">${TIPOS.map(([v, l]) => chip('tipo', v, l)).join('')}</div>
          ${marcas.length > 1 ? `<div class="chips">${chip('marca', '', 'Todas las marcas')}${marcas.map((m) => chip('marca', m, m)).join('')}</div>` : ''}
          <select class="input" id="dif-local" style="min-height:40px;font-size:14px"><option value="">Todos los locales</option>${locales.map(([id, n]) => `<option value="${esc(id)}" ${f.local === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
        </div>`;
      };
      const paint = () => {
        const ls = lista();
        const hechos = ls.filter((r) => d.enviados[r.tel]).length;
        const pend = ls.filter((r) => !d.enviados[r.tel]);
        const next = pend.find((r) => !saltados.has(r.tel)) || pend[0];
        const pct = ls.length ? Math.round((hechos / ls.length) * 100) : 0;
        main.innerHTML = !ls.length ? empty('Nadie coincide con el filtro', 'users') : `
          <div class="row" style="justify-content:space-between;margin:4px 0 6px"><strong>${hechos} de ${ls.length} enviados</strong><span class="small muted">${pend.length ? `Quedan ${pend.length}` : '¡Todos enviados!'}</span></div>
          <div style="height:6px;border-radius:99px;background:var(--border);overflow:hidden;margin-bottom:12px"><div style="height:100%;width:${pct}%;background:#25D366"></div></div>
          ${next ? `<div class="card" style="padding:12px;margin-bottom:12px">
            <div class="xs subtle">Siguiente</div>
            <div class="li-title" style="margin:2px 0">${esc(next.nombre)}</div>
            <div class="li-sub">${esc([next.tipo !== 'Otro' ? next.tipo : '', next.local || 'Sin local', fmtPhone(next.tel)].filter(Boolean).join(' · '))}</div>
            <div class="small" style="white-space:pre-wrap;margin:10px 0;padding:10px;border-radius:10px;background:var(--surface-2,rgba(37,211,102,.08))">${esc(msgDe(next))}</div>
            <div class="row" style="gap:8px">${waBtn(next, 'primary', `Abrir WhatsApp con ${next.pila || next.nombre}`)}<button type="button" class="btn" data-skip="${esc(next.tel)}">Saltar</button></div>
          </div>` : ''}
          <div class="list">${ls.map((r) => { const ok = d.enviados[r.tel]; return `<div class="li"><div class="li-main">
            <div class="li-title">${esc(r.nombre)} ${ok ? badge('Enviado', 'green') : ''}</div>
            <div class="li-sub">${esc([r.local || 'Sin local', fmtPhone(r.tel)].join(' · '))}</div>
            <div class="row" style="gap:8px;margin-top:6px">${ok ? `<button type="button" class="btn sm" data-undo="${esc(r.tel)}">Desmarcar</button>` : waBtn(r, 'sm', 'WhatsApp')}</div>
          </div></div>`; }).join('')}</div>`;
      };
      paintFiltros(); paint();
      el.querySelector('#dif-txt').addEventListener('input', (e) => { d.texto = e.target.value; difSave(d); paint(); });
      on(fil, 'click', '[data-f]', (e, b) => { f[b.dataset.f] = b.dataset.v; paintFiltros(); paint(); });
      on(fil, 'change', '#dif-local', (e, s) => { f.local = s.value; paint(); });
      // Al abrir el chat se marca como enviado y pasa al siguiente (se puede desmarcar si al final no lo mandaste).
      on(main, 'click', '[data-open]', (e, a) => { d.enviados[a.dataset.open] = new Date().toISOString(); difSave(d); setTimeout(paint, 400); });
      on(main, 'click', '[data-skip]', (e, b) => { saltados.add(b.dataset.skip); paint(); });
      on(main, 'click', '[data-undo]', (e, b) => { delete d.enviados[b.dataset.undo]; saltados.delete(b.dataset.undo); difSave(d); paint(); });
      el.querySelector('[data-reset]').addEventListener('click', async () => {
        if (!Object.keys(d.enviados).length) return;
        if (!(await confirmSheet({ title: 'Empezar de cero', text: 'Se olvidan los marcados como enviados para mandar un mensaje nuevo a todos.', confirm: 'Empezar de cero' }))) return;
        d.enviados = {}; saltados.clear(); difSave(d); paint();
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
    ${pageHead('Contactos', 'Franquiciados y encargados de tus locales', `<button class="btn sm" data-todos style="color:#128C7E">${icon('chat', 'sm')}Enviar a todos</button><button class="btn sm" data-paste>${icon('upload', 'sm')}Pegar lista</button><button class="btn primary sm" data-new>${icon('plus', 'sm')}Añadir</button>`)}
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
    on(view, 'click', '[data-todos]', () => enviarATodos());
    on(view, 'click', '[data-paste]', () => pasteList(() => list(view)));
    on(view, 'click', '[data-solo]', () => { st.solo = st.solo ? '' : 'revisar'; list(view); });
    on(view, 'click', '[data-edit-contact]', (e, el) => { if (e.target.closest('[data-stop]')) return; const c = store.find('contactos', el.dataset.editContact); if (c) contactForm(c, () => list(view)); });
  }
}

export default {
  id: 'contactos', title: 'Contactos', icon: 'users',
  render(view) { list(view); },
};
