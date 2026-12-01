// iFlares: auditorías del año y sus planes de acción (PAC) de tus locales, en SOLO LECTURA.
// Conectas una vez con tu usuario de iFlares. La app no lanza, abre ni cambia nada: cada PAC se trabaja en iFlares.
import { esc, fmtDate } from '../core/utils.js';
import { icon, pageHead, empty, confirmSheet, toast, field } from '../core/ui.js';
import * as store from '../core/store.js';
import { request, backendConfigured } from '../adapters/backend.js';
import { ifStatus, ifPacs, ifPac, clearPacs, pacsDe, pacAbierto, pacIncompleto, pacRow, iflaresUrl, iflaresCodigo } from '../core/iflares.js';

const misLocales = () => store.all('locales').filter((l) => !l.demo && iflaresCodigo(l));

function connectCard() {
  return `<div class="card"><div class="card-h"><h3>${icon('plug', 'sm')} Conectar con iFlares</h3></div><div class="card-b">
    <p class="small" style="margin:0 0 12px">Entra con <b>tu usuario de iFlares</b>. El backend abre una sesión de lectura y la guarda cifrada.
    La app solo lee el informe de PAC (auditorías del año y su plan de acción) de tus locales. Nunca lanza ni cambia nada en iFlares.</p>
    <form data-connect class="stack" autocomplete="off">
      ${field({ label: 'Usuario de iFlares', name: 'username', required: true, attrs: 'autocomplete="username" autocapitalize="off" spellcheck="false"' })}
      ${field({ label: 'Contraseña', name: 'password', type: 'password', required: true, attrs: 'autocomplete="current-password"' })}
      <label class="row small" style="gap:8px;align-items:flex-start"><input type="checkbox" name="remember" checked style="margin-top:3px">
        <span>Reconectar sola cuando iFlares cierre la sesión (lo hace cada poco). Guarda tu contraseña <b>cifrada</b> en el backend; se borra al desconectar.</span></label>
      <div class="row wrap" style="gap:8px"><button class="btn primary" type="submit">${icon('link', 'sm')}Conectar</button>
      <a class="btn" href="${iflaresUrl()}" target="_blank" rel="noopener">${icon('external', 'sm')}Abrir iFlares</a></div>
    </form></div></div>`;
}

function contenido(items, year) {
  const locs = misLocales();
  const abiertos = items.filter(pacAbierto).sort((a, b) => String(a.pacLimite || '9').localeCompare(String(b.pacLimite || '9')));
  const vencidos = abiertos.filter((x) => x.vencido).length;
  const nombre = (x) => locs.find((l) => iflaresCodigo(l) === x.codigo)?.nombre || x.restaurante || x.codigo;
  const filas = locs.map((l) => ({ l, ult: pacsDe(l, items)[0] || null })).sort((a, b) => String(a.ult?.fecha || '').localeCompare(String(b.ult?.fecha || '')));
  const sinAud = filas.filter((f) => !f.ult).length;
  const k = (label, v, foot = '') => `<div class="card kpi"><div class="k-label">${label}</div><div class="k-value">${v}</div>${foot ? `<div class="k-foot">${foot}</div>` : ''}</div>`;
  const incompletos = items.filter(pacIncompleto).sort((a, b) => String(b.cerrado || '').localeCompare(String(a.cerrado || '')));
  return `<div class="grid g2 keep2">${k('PAC abiertos', abiertos.length, vencidos ? `${vencidos} vencido${vencidos === 1 ? '' : 's'}` : 'Ninguno vencido')}${k(`Sin auditoría ${year}`, sinAud, `de ${locs.length} locales`)}</div>
    <div class="card" data-sec="abiertos"><div class="card-h"><h3>PAC abiertos</h3><span class="xs subtle">Por fecha límite</span></div>
      ${abiertos.length ? `<div class="list">${abiertos.map((x) => pacRow(x, { titulo: nombre(x) })).join('')}</div>` : empty('No tienes PAC abiertos', 'check')}</div>
    <div class="card" data-sec="incompletos"><div class="card-h"><h3>PAC cerrados sin completar</h3><span class="xs subtle">Con tareas sin hacer</span></div>
      ${incompletos.length ? `<div class="list">${incompletos.map((x) => pacRow(x, { titulo: nombre(x) })).join('')}</div>` : empty('Todos los PAC cerrados están completos', 'check')}</div>
    <div class="card" data-sec="auditorias"><div class="card-h"><h3>Última auditoría por local</h3><span class="xs subtle">${year}</span></div><div class="list">
      ${filas.map(({ l, ult }) => (ult ? pacRow(ult, { titulo: l.nombre }) : `<a class="li" href="#/locales/${esc(l.id)}" style="color:inherit;text-decoration:none"><span class="li-icon blue">${icon('audit', 'sm')}</span><div class="li-main"><div class="li-title">${esc(l.nombre)}</div><div class="li-sub">Sin auditoría en ${year}</div></div>${icon('right', 'sm')}</a>`)).join('') || '<p class="small subtle" style="padding:0 16px 14px">No hay locales de tu cartera cargados.</p>'}
    </div></div>`;
}

async function render(view, params = []) {
  view.innerHTML = `${pageHead('iFlares', 'Auditorías del año y sus planes de acción (PAC) en tus locales. Solo lectura.', `<a class="btn sm" href="${iflaresUrl('chequeos')}" target="_blank" rel="noopener">${icon('external', 'sm')}Chequeos</a>`)}
    <div class="stack" style="margin-top:14px" data-body><div class="card"><p class="small subtle">Cargando iFlares…</p></div></div>`;
  const body = view.querySelector('[data-body]');
  if (!backendConfigured()) {
    body.innerHTML = `<div class="notice">${icon('plug')}<div>Para ver los PAC hace falta el backend. Abre la app desde su dirección conectada. Mientras, el botón abre iFlares.</div></div>`;
    return;
  }
  const st = await ifStatus(true);
  if (!st.connected) {
    body.innerHTML = connectCard();
    body.querySelector('[data-connect]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await request('/iflares/connect', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value, remember: f.remember.checked }, system: 'iFlares', timeout: 30000 });
        f.password.value = '';
        toast('iFlares conectado'); clearPacs(); ifStatus(true); render(view);
      } catch (err) { f.password.value = ''; btn.disabled = false; toast(err.message, 'alert'); }
    });
    return;
  }
  try {
    const { items = [], year = new Date().getFullYear() } = await ifPacs();
    body.innerHTML = `${contenido(items, year)}
      <div class="card card-b"><div class="row wrap" style="gap:8px;justify-content:space-between"><span class="xs subtle">Conectado como ${esc(st.user || '—')}${st.since ? ` desde el ${fmtDate(st.since)}` : ''}${st.reconnect ? ' · reconexión automática' : ''}</span>
        <span class="row" style="gap:8px"><button class="btn sm" data-refresh>${icon('refresh', 'sm')}Actualizar</button><button class="btn sm" data-disc>${icon('x', 'sm')}Desconectar</button></span></div></div>`;
    // #/iflares/abiertos, /incompletos o /auditorias: baja a esa tarjeta (desde los cuadros de Inicio).
    const sec = params[0] && body.querySelector(`[data-sec="${CSS.escape(params[0])}"]`);
    if (sec) requestAnimationFrame(() => sec.scrollIntoView({ block: 'start' }));
    body.querySelector('[data-refresh]').addEventListener('click', () => { clearPacs(); render(view, params); });
    body.querySelector('[data-disc]').addEventListener('click', async () => {
      if (!(await confirmSheet({ title: 'Desconectar iFlares', text: 'El backend borra la sesión y, si la guardaste, la contraseña. Podrás volver a conectar cuando quieras.', confirm: 'Desconectar', danger: true }))) return;
      try { await request('/iflares/disconnect', { method: 'POST', body: {}, system: 'iFlares' }); clearPacs(); ifStatus(true); render(view); } catch (err) { toast(err.message, 'alert'); }
    });
  } catch (e) {
    if (e.code === 'iflares-auth') { ifStatus(true); render(view); return; }
    body.innerHTML = `<div class="notice">${icon('alert')}<div>${esc(e.message)}</div></div>`;
  }
}

/**
 * Ficha del local: rellena el cuadro «Última auditoría» y la tarjeta de PAC con iFlares.
 * Sin backend o sin conectar, el cuadro se queda con las auditorías de la app y lo indica.
 */
export async function fillLocalPacs(listEl, l, kpiEl = null) {
  if (!backendConfigured() || !iflaresCodigo(l)) { if (listEl) listEl.closest('.card')?.remove(); return; }
  const kpi = (v, f) => {
    if (!kpiEl) return;
    if (v != null) { const el = kpiEl.querySelector('[data-v]'); el.textContent = v; el.className = 'k-value'; el.style.fontSize = '20px'; }
    kpiEl.querySelector('[data-f]').textContent = f;
  };
  try {
    const st = await ifStatus();
    if (!st.connected) {
      kpi(null, 'Conecta iFlares');
      if (listEl) listEl.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">Conecta iFlares en <a href="#/iflares">Más → iFlares</a> para ver aquí las auditorías y el PAC de este local.</p>`;
      return;
    }
    const { items = [], year } = await ifPacs();
    const xs = pacsDe(l, items);
    const ult = xs[0];
    const abierto = xs.find(pacAbierto);
    if (ult) {
      const pac = abierto ? `PAC ${abierto.vencido ? 'vencido' : 'abierto'} · ${abierto.completadas ?? 0}/${abierto.tareas ?? '?'} tareas` : `PAC ${String(ult.estado).toLowerCase()}`;
      kpi(fmtDate(ult.fecha), `iFlares · ${pac}`);
      // La nota de la auditoría solo viene en la ficha del PAC: si la hay, el cuadro muestra la nota y la fecha va abajo.
      if (ult.pacId && kpiEl) ifPac(ult.pacId).then((p) => { if (p?.auditoria?.nota != null) kpi(`${Math.round(p.auditoria.nota * 100)}%`, `${fmtDate(ult.fecha)} · ${pac}`); }).catch(() => {});
    } else kpi('—', `iFlares · sin auditoría en ${year}`);
    if (listEl) listEl.innerHTML = xs.length ? `<div class="list">${xs.map((x) => pacRow(x)).join('')}</div>` : `<p class="small subtle" style="padding:0 16px 14px">Sin auditorías en iFlares en ${year}.</p>`;
  } catch (e) {
    kpi(null, 'iFlares no disponible');
    if (listEl) listEl.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">${esc(e.message)}</p>`;
  }
}

/** Página Auditorías: tarjeta con la última auditoría de iFlares de cada local de la cartera. */
export async function fillAuditorias(el) {
  if (!el) return;
  if (!backendConfigured()) { el.remove(); return; }
  try {
    if (!(await ifStatus()).connected) { el.innerHTML = `<div class="card-h"><h3>Auditorías en iFlares</h3></div><p class="small subtle" style="padding:0 16px 14px">Conecta iFlares en <a href="#/iflares">Más → iFlares</a> para ver aquí tus auditorías y sus PAC.</p>`; return; }
    const { items = [], year } = await ifPacs();
    const filas = misLocales().map((l) => ({ l, ult: pacsDe(l, items)[0] || null })).sort((a, b) => String(b.ult?.fecha || '').localeCompare(String(a.ult?.fecha || '')));
    el.innerHTML = `<div class="card-h"><h3>Auditorías en iFlares · ${year}</h3><a class="xs" href="#/iflares">PAC</a></div><div class="list">
      ${filas.map(({ l, ult }) => (ult ? pacRow(ult, { titulo: l.nombre }) : `<a class="li" href="#/locales/${esc(l.id)}" style="color:inherit;text-decoration:none"><span class="li-icon blue">${icon('audit', 'sm')}</span><div class="li-main"><div class="li-title">${esc(l.nombre)}</div><div class="li-sub">Sin auditoría en ${year}</div></div>${icon('right', 'sm')}</a>`)).join('') || '<p class="small subtle" style="padding:0 16px 14px">No hay locales de tu cartera cargados.</p>'}</div>`;
  } catch (e) { el.innerHTML = `<div class="card-h"><h3>Auditorías en iFlares</h3></div><p class="small subtle" style="padding:0 16px 14px">${esc(e.message)}</p>`; }
}

/** Inicio: con iFlares conectado, los cuadros de auditorías, acciones y tareas vencidas cuentan los PAC de la cartera. */
export async function fillInicio(view) {
  if (!backendConfigured()) return;
  try {
    if (!(await ifStatus()).connected) return;
    const { items = [], year } = await ifPacs();
    if (!view.isConnected) return;
    const set = (sel, v, foot, href) => { const k = view.querySelector(sel); if (!k) return; k.dataset.href = href; k.querySelector('.k-value').textContent = v; const f = k.querySelector('.k-foot'); if (f) f.innerHTML = foot; };
    const sinAud = misLocales().filter((l) => !pacsDe(l, items).length).length;
    const abiertos = items.filter(pacAbierto), vencidos = abiertos.filter((x) => x.vencido).length;
    const incompletos = items.filter(pacIncompleto);
    set('[data-if-aud]', sinAud, `sin auditoría en ${year} · iFlares`, '#/auditorias');
    set('[data-if-acc]', abiertos.length, `${vencidos ? `<span class="down">${vencidos} vencido${vencidos === 1 ? '' : 's'}</span> · ` : ''}PAC sin cerrar`, '#/iflares/abiertos');
    set('[data-if-venc]', incompletos.length, incompletos.length ? '<span class="down">PAC cerrados sin completar</span>' : 'PAC cerrados completos', '#/iflares/incompletos');
  } catch { /* sin iFlares: se quedan los datos de la app */ }
}

export default { id: 'iflares', title: 'iFlares', icon: 'audit', render };
