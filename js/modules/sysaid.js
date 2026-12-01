// SysAid: tus tickets abiertos del Call Center (quejas e incidencias de tus locales), en SOLO LECTURA.
// Conectas una vez con tu usuario de SysAid. La app no responde ni cambia tickets: cada uno se abre en SysAid.
// Los tickets abiertos se copian a Notion «Incidencias» (backend, cada 15 min) hasta que se cierran.
import { esc, fmtDate } from '../core/utils.js';
import { icon, pageHead, empty, confirmSheet, toast, on, field } from '../core/ui.js';
import * as store from '../core/store.js';
import { request, backendConfigured } from '../adapters/backend.js';
import { saStatus, saTickets, clearCache, ticketsDe, ticketRow, saPortalUrl, saMisTicketsUrl, localDeTicket } from '../core/sysaid.js';

const misLocales = () => store.all('locales').filter((l) => !l.demo);

function connectCard() {
  return `<div class="card"><div class="card-h"><h3>${icon('plug', 'sm')} Conectar con SysAid</h3></div><div class="card-b">
    <p class="small" style="margin:0 0 12px">Entra con <b>tu usuario de SysAid</b> (el mismo del portal del Call Center). El backend abre una sesión
    de lectura y la guarda cifrada. La app solo lee tus tickets abiertos: para responder, cada ticket se abre en SysAid.</p>
    <form data-connect class="stack" autocomplete="off">
      ${field({ label: 'Usuario de SysAid', name: 'username', required: true, attrs: 'autocomplete="username" autocapitalize="off" spellcheck="false"' })}
      ${field({ label: 'Contraseña', name: 'password', type: 'password', required: true, attrs: 'autocomplete="current-password"' })}
      <label class="row small" style="gap:8px;align-items:flex-start"><input type="checkbox" name="remember" checked style="margin-top:3px">
        <span>Reconectar sola cuando SysAid cierre la sesión. Guarda tu contraseña <b>cifrada</b> en el backend; se borra al desconectar.</span></label>
      <div class="row wrap" style="gap:8px"><button class="btn primary" type="submit">${icon('link', 'sm')}Conectar</button>
      <a class="btn" href="${saPortalUrl()}" target="_blank" rel="noopener">${icon('external', 'sm')}Abrir SysAid</a></div>
    </form></div></div>`;
}

function porLocal(items) {
  const locs = misLocales();
  const grupos = locs.map((l) => ({ l, ts: ticketsDe(l, items, locs) })).filter((g) => g.ts.length).sort((a, b) => b.ts.length - a.ts.length);
  const otros = items.filter((t) => !localDeTicket(t, locs));
  return `${grupos.map(({ l, ts }) => `<div class="card"><div class="card-h"><h3><a href="#/locales/${esc(l.id)}">${esc(l.nombre)}</a></h3><span class="badge">${ts.length}</span></div>
      <div class="list">${ts.map((t) => ticketRow(t, { showTitle: false })).join('')}</div></div>`).join('')}
    ${otros.length ? `<div class="card"><div class="card-h"><h3>Otros tickets</h3><span class="xs subtle">No coinciden con un local de tu cartera</span></div><div class="list">${otros.map((t) => ticketRow(t)).join('')}</div></div>` : ''}`;
}

async function render(view) {
  view.innerHTML = `${pageHead('SysAid', 'Tus tickets abiertos del Call Center, por local. Solo lectura.', `<a class="btn sm" href="${saMisTicketsUrl()}" target="_blank" rel="noopener">${icon('external', 'sm')}Mis tickets</a>`)}
    <div class="stack" style="margin-top:14px" data-body><div class="card"><p class="small subtle">Cargando SysAid…</p></div></div>`;
  const body = view.querySelector('[data-body]');
  if (!backendConfigured()) {
    body.innerHTML = `<div class="notice">${icon('plug')}<div>Para ver tus tickets hace falta el backend. Abre la app desde su dirección conectada. Mientras, el botón abre SysAid.</div></div>`;
    return;
  }
  const st = await saStatus(true);
  if (!st.connected) {
    body.innerHTML = connectCard();
    body.querySelector('[data-connect]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await request('/sysaid/connect', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value, remember: f.remember.checked }, system: 'SysAid', timeout: 30000 });
        f.password.value = '';
        toast('SysAid conectado'); clearCache(); saStatus(true); render(view);
      } catch (err) { f.password.value = ''; btn.disabled = false; toast(err.message, 'alert'); }
    });
    return;
  }
  try {
    const { items = [], counts = {} } = await saTickets();
    const k = (label, v, href) => `<a class="card kpi" href="${href}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none"><div class="k-label">${label}</div><div class="k-value">${v ?? '—'}</div></a>`;
    body.innerHTML = `<div class="grid g2 keep2">${k('Tickets abiertos', items.length, saMisTicketsUrl())}${k('Acciones de flujo', counts.actions, saMisTicketsUrl())}</div>
      ${items.length ? porLocal(items) : `<div class="card">${empty('No tienes tickets abiertos en SysAid', 'check')}</div>`}
      <div class="card card-b"><div class="row wrap" style="gap:8px;justify-content:space-between"><span class="xs subtle">Conectado como ${esc(st.user || '—')}${st.since ? ` desde el ${fmtDate(st.since)}` : ''}${st.reconnect ? ' · reconexión automática' : ''}</span>
        <span class="row" style="gap:8px"><button class="btn sm" data-refresh>${icon('refresh', 'sm')}Actualizar</button><button class="btn sm" data-disc>${icon('x', 'sm')}Desconectar</button></span></div></div>`;
    body.querySelector('[data-refresh]').addEventListener('click', () => { clearCache(); render(view); });
    notionCard(body);
    body.querySelector('[data-disc]').addEventListener('click', async () => {
      if (!(await confirmSheet({ title: 'Desconectar SysAid', text: 'El backend borra la sesión y, si la guardaste, la contraseña. Podrás volver a conectar cuando quieras.', confirm: 'Desconectar', danger: true }))) return;
      try { await request('/sysaid/disconnect', { method: 'POST', body: {}, system: 'SysAid' }); clearCache(); saStatus(true); render(view); } catch (err) { toast(err.message, 'alert'); }
    });
  } catch (e) {
    if (e.code === 'sysaid-auth') { saStatus(true); render(view); return; }
    body.innerHTML = `<div class="notice">${icon('alert')}<div>${esc(e.message)}</div></div>`;
  }
}

/** Copia en Notion «Incidencias»: el backend guarda cada ticket abierto (cada 15 min) y lo marca cerrado al cerrarse en SysAid. */
async function notionCard(body) {
  let n;
  try { n = await request('/sysaid/notion', { system: 'SysAid' }); } catch { return; }
  if (!n?.activo) return;
  const box = document.createElement('div');
  box.className = 'card card-b';
  const pinta = (x) => {
    box.innerHTML = `<div class="row wrap" style="gap:8px;justify-content:space-between"><span class="small">${icon('check', 'sm')} <b>${x.enNotion}</b> ${x.enNotion === 1 ? 'ticket guardado' : 'tickets guardados'} en Notion · Incidencias${x.at ? ` <span class="xs subtle">· ${fmtDate(x.at)}</span>` : ''}</span>
      <button class="btn sm" data-sa-notion>${icon('refresh', 'sm')}Guardar ahora</button></div>
      <p class="xs subtle" style="margin:6px 0 0">Se guardan solos cada 15 minutos y se marcan cerrados cuando los cierras en SysAid.</p>`;
    box.querySelector('[data-sa-notion]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await request('/sysaid/notion', { method: 'POST', body: {}, system: 'SysAid', timeout: 60000 });
        toast(`Notion: ${r.creadas || 0} nuevas, ${r.cerradas || 0} cerradas${r.pendientes ? `, ${r.pendientes} pendientes` : ''}`);
        pinta(await request('/sysaid/notion', { system: 'SysAid' }));
      } catch (err) { toast(err.message, 'alert'); pinta(x); }
    });
  };
  pinta(n);
  body.append(box);
}

/**
 * Ficha del local: rellena el cuadro grande «Incidencias abiertas» y la lista de tickets con SysAid.
 * Sin backend o sin conectar, el cuadro se queda con las incidencias de la app y lo indica.
 */
export async function fillLocalTickets(listEl, l, kpiEl = null) {
  if (!backendConfigured()) return;
  const kpi = (v, f, href) => {
    if (!kpiEl) return;
    if (v != null) kpiEl.querySelector('[data-v]').textContent = v;
    kpiEl.querySelector('[data-f]').textContent = f;
    if (href) kpiEl.href = href;
  };
  try {
    const st = await saStatus();
    if (!st.connected) {
      kpi(null, 'Conecta SysAid', '#/sysaid');
      if (listEl) listEl.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">Conecta SysAid en <a href="#/sysaid">Más → SysAid</a> para ver aquí los tickets abiertos de este local.</p>`;
      return;
    }
    const ts = ticketsDe(l, (await saTickets()).items || [], misLocales());
    const antiguo = ts.map((t) => t.creado).filter(Boolean).sort()[0];
    kpi(ts.length, ts.length ? `SysAid${antiguo ? ` · el más antiguo, ${fmtDate(antiguo)}` : ''}` : 'SysAid · sin tickets abiertos', '#/sysaid');
    if (listEl) listEl.innerHTML = ts.length ? `<div class="list">${ts.map((t) => ticketRow(t, { showTitle: false })).join('')}</div>` : `<p class="small subtle" style="padding:0 16px 14px">Sin tickets abiertos en SysAid para este local.</p>`;
  } catch (e) {
    kpi(null, 'SysAid no disponible', '#/sysaid');
    if (listEl) listEl.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">${esc(e.message)}</p>`;
  }
}

export default { id: 'sysaid', title: 'SysAid', icon: 'alert', render };
