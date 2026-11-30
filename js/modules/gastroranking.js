// Gastroranking: nota, reseñas y ranking de tus locales, en SOLO LECTURA.
// Conectas una vez con tu usuario de Gastroranking: el backend pide un token, lo guarda cifrado y olvida la contraseña.
// La app nunca responde reseñas ni cambia nada en Gastroranking.
import { esc, isoDate, addDays, fmtDate } from '../core/utils.js';
import { icon, pageHead, empty, openSheet, confirmSheet, toast, on, field } from '../core/ui.js';
import * as store from '../core/store.js';
import { request, backendConfigured } from '../adapters/backend.js';
import {
  GR_WEB, GR_TREE, GR_NODE, grNodeUrl, grCenterUrl, grGet, grStatus, grCenters, clearCache, loadMap, saveMap, matchCenter,
  rows, rating, reviewCount, gps, centerIdOf, centerNameOf, fmtNum, stars, pick, fieldNames,
} from '../core/gastroranking.js';

const misLocales = () => store.all('locales').filter((l) => !l.demo);

function connectCard() {
  return `<div class="card"><div class="card-h"><h3>${icon('plug', 'sm')} Conectar con Gastroranking</h3></div><div class="card-b">
    <p class="small" style="margin:0 0 12px">Entra una vez con <b>tu usuario de Gastroranking</b>. El backend lo usa solo para pedir una llave de lectura,
    la guarda cifrada y <b>no guarda tu contraseña</b>. La app solo lee: nunca responde reseñas ni cambia nada allí.</p>
    <form data-connect class="stack" autocomplete="off">
      ${field({ label: 'Usuario de Gastroranking', name: 'username', required: true, attrs: 'autocomplete="username" autocapitalize="off" spellcheck="false"' })}
      ${field({ label: 'Contraseña', name: 'password', type: 'password', required: true, attrs: 'autocomplete="current-password"' })}
      <div class="row wrap" style="gap:8px"><button class="btn primary" type="submit">${icon('link', 'sm')}Conectar</button>
      <a class="btn" href="${grNodeUrl()}" target="_blank" rel="noopener">${icon('external', 'sm')}Abrir Gastroranking</a></div>
    </form></div></div>`;
}

function rankingCard(list, centers, map) {
  const byCenter = new Map(misLocales().map((l) => [matchCenter(l, centers, map)?.id, l]).filter(([k]) => k));
  const sorted = [...list].sort((a, b) => (rating(b) ?? -1) - (rating(a) ?? -1));
  return `<div class="card"><div class="card-h"><h3>${icon('trend', 'sm')} Nota de tus locales</h3><span class="xs subtle">Últimos 90 días · reseñas de internet</span></div>
    ${sorted.length ? `<div class="list">${sorted.map((r, i) => {
      const cid = centerIdOf(r), l = byCenter.get(cid), n = rating(r);
      return `<div class="li"><span class="li-icon ${n == null ? '' : n >= 4.3 ? 'green' : n >= 3.8 ? 'amber' : 'red'}">${i + 1}</span>
        <div class="li-main"><div class="li-title">${l ? `<a href="#/locales/${esc(l.id)}">${esc(l.nombre)}</a>` : esc(centerNameOf(r) || 'Local')}</div>
        <div class="li-sub">${n != null ? `<b>${fmtNum(n)}</b> ${stars(n)}` : 'Sin nota'} · ${fmtNum(reviewCount(r), 0)} reseñas${gps(r) != null ? ` · GPS ${fmtNum(gps(r), 0)}` : ''}</div></div>
        ${cid ? `<a class="btn ghost sm" href="${grCenterUrl(cid)}" target="_blank" rel="noopener" title="Abrir en Gastroranking">${icon('external', 'sm')}</a>` : ''}</div>`;
    }).join('')}</div>` : `<div class="card-b">${empty('Gastroranking no ha devuelto datos para tu zona')}</div>`}
    ${sorted.length ? `<details class="card-b"><summary class="xs subtle" style="cursor:pointer">Datos técnicos (para ajustar la app)</summary><p class="xs mono" style="word-break:break-all;margin-top:6px">${esc(fieldNames(sorted[0]).join(', '))}${sorted[0]?.current ? ` · current: ${esc(fieldNames(sorted[0].current).join(', '))}` : ''}</p></details>` : ''}</div>`;
}

function pairCard(centers, map) {
  const locs = misLocales();
  const rowsHtml = locs.map((l) => {
    const m = matchCenter(l, centers, map);
    return `<div class="li"><span class="li-icon ${m ? 'green' : 'amber'}">${icon(m ? 'check' : 'link')}</span><div class="li-main"><div class="li-title">${esc(l.nombre)}</div>
      <div class="li-sub">${m ? esc(m.name) : 'Sin emparejar'}${map[l.id] ? ' · a mano' : ''}</div></div><button class="btn ghost sm" data-pair="${esc(l.id)}">${m ? 'Cambiar' : 'Elegir'}</button></div>`;
  }).join('');
  const ok = locs.filter((l) => matchCenter(l, centers, map)).length;
  return `<details class="card card-b" ${ok < locs.length ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:600">Emparejar locales (${ok}/${locs.length})</summary>
    <p class="xs subtle" style="margin:8px 0">Así cada ficha de local muestra su nota y abre su página en Gastroranking. Se guarda en este dispositivo.</p>
    ${locs.length ? `<div class="list">${rowsHtml}</div>` : empty('Aún no hay locales reales en la app')}</details>`;
}

function pairSheet(view, l, centers) {
  const map = loadMap();
  const cur = matchCenter(l, centers, map);
  openSheet({
    title: `Gastroranking · ${l.nombre}`,
    body: `<input class="input" data-q placeholder="Buscar local de Gastroranking" style="margin-bottom:8px"><div class="list" data-list style="max-height:50vh;overflow:auto"></div>`,
    footer: map[l.id] ? '<button class="btn" data-clear>Quitar emparejado a mano</button>' : '',
    onMount(el, close) {
      const list = el.querySelector('[data-list]');
      const paint = (q = '') => {
        const n = q.toLowerCase();
        list.innerHTML = centers.filter((c) => !n || c.name.toLowerCase().includes(n)).slice(0, 80)
          .map((c) => `<button class="li" data-c="${esc(c.id)}" style="width:100%;text-align:left"><div class="li-main"><div class="li-title">${esc(c.name)}</div></div>${cur?.id === c.id ? icon('check', 'sm') : ''}</button>`).join('') || empty('Sin coincidencias');
      };
      paint();
      el.querySelector('[data-q]').addEventListener('input', (e) => paint(e.target.value));
      on(list, 'click', '[data-c]', (e, b) => { saveMap({ ...loadMap(), [l.id]: b.dataset.c }); close(); render(view); toast('Local emparejado'); });
      el.querySelector('[data-clear]')?.addEventListener('click', () => { const m = loadMap(); delete m[l.id]; saveMap(m); close(); render(view); });
    },
  });
}

async function render(view) {
  view.innerHTML = `${pageHead('Gastroranking', 'Nota, reseñas y ranking de tus locales. Solo lectura.', `<a class="btn sm" href="${grNodeUrl()}" target="_blank" rel="noopener">${icon('external', 'sm')}Abrir panel</a>`)}
    <div class="stack" style="margin-top:14px" data-body><div class="card"><p class="small subtle">Cargando Gastroranking…</p></div></div>`;
  const body = view.querySelector('[data-body]');
  if (!backendConfigured()) {
    body.innerHTML = `<div class="notice">${icon('plug')}<div>Para ver datos hace falta el backend. Abre la app desde su dirección conectada. Mientras, los botones abren Gastroranking.</div></div>`;
    return;
  }
  const st = await grStatus(true);
  if (!st.connected) {
    body.innerHTML = connectCard();
    body.querySelector('[data-connect]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await request('/gastroranking/connect', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value }, system: 'Gastroranking', timeout: 30000 });
        f.password.value = '';
        toast('Gastroranking conectado'); clearCache(); render(view);
      } catch (err) { f.password.value = ''; btn.disabled = false; toast(err.message, 'alert'); }
    });
    return;
  }
  try {
    const after = isoDate(addDays(new Date(), -90)), before = isoDate(new Date());
    const centers = await grCenters();
    const map = loadMap();
    // Ranking de cada árbol donde hay locales de Alberto, quedándonos solo con sus locales.
    const mios = new Set(misLocales().map((l) => matchCenter(l, centers, map)?.id).filter(Boolean));
    const arboles = [...new Set(centers.filter((c) => mios.has(c.id)).map((c) => c.tree))];
    const partes = await Promise.all((arboles.length ? arboles : [GR_TREE]).map((t) => grGet('reviews_center_ranking', { tree: t, review_type: 'internet', after, before }).then(rows).catch(() => null)));
    const todas = partes.filter(Boolean).flat();
    const ranking = partes.some(Boolean) ? (mios.size ? todas.filter((r) => mios.has(centerIdOf(r))) : todas) : null;
    body.innerHTML = `${ranking ? rankingCard(ranking, centers, map) : `<div class="notice">${icon('alert')}<div>No se pudo leer el ranking. Los enlaces siguen funcionando.</div></div>`}
      ${pairCard(centers, map)}
      <div class="card card-b"><div class="row wrap" style="gap:8px;justify-content:space-between"><span class="xs subtle">Conectado como ${esc(st.user || '—')}${st.since ? ` desde el ${fmtDate(st.since)}` : ''}</span>
        <span class="row" style="gap:8px"><button class="btn sm" data-refresh>${icon('refresh', 'sm')}Actualizar</button><button class="btn sm" data-disc>${icon('x', 'sm')}Desconectar</button></span></div></div>`;
    on(body, 'click', '[data-pair]', (e, b) => { const l = store.find('locales', b.dataset.pair); if (l) pairSheet(view, l, centers); });
    body.querySelector('[data-refresh]').addEventListener('click', () => { clearCache(); render(view); });
    body.querySelector('[data-disc]').addEventListener('click', async () => {
      if (!(await confirmSheet({ title: 'Desconectar Gastroranking', text: 'El backend borra la llave de lectura. Podrás volver a conectar cuando quieras.', confirm: 'Desconectar', danger: true }))) return;
      try { await request('/gastroranking/disconnect', { method: 'POST', body: {}, system: 'Gastroranking' }); clearCache(); render(view); } catch (err) { toast(err.message, 'alert'); }
    });
  } catch (e) {
    body.innerHTML = `<div class="notice">${icon('alert')}<div>${esc(e.message)}</div></div>${e.code === 'gastroranking-auth' ? connectCard() : ''}`;
    if (e.code === 'gastroranking-auth') render(view);
  }
}

/** Tarjeta de reputación para la ficha de un local (se rellena sola si Gastroranking está conectado). */
export async function fillLocalCard(el, l, kpiEl = null) {
  if (!el || !backendConfigured()) return;
  // Cuadro grande del resumen: nota sobre 5 y nº de reseñas; al tocarlo abre el local en Gastroranking.
  const kpi = (v, f, href) => {
    if (!kpiEl) return;
    kpiEl.querySelector('[data-v]').innerHTML = v;
    kpiEl.querySelector('[data-f]').textContent = f;
    if (href) { kpiEl.href = href; kpiEl.target = '_blank'; kpiEl.rel = 'noopener'; }
  };
  try {
    const st = await grStatus();
    if (!st.connected) kpi('—', 'Conecta Gastroranking');
    if (!st.connected) { el.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">Conecta Gastroranking en <a href="#/gastroranking">Más → Gastroranking</a> para ver aquí la nota y las últimas reseñas.</p>`; return; }
    const c = matchCenter(l, await grCenters());
    if (!c) kpi('—', 'Sin emparejar');
    if (!c) { el.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">Este local aún no está emparejado. Hazlo en <a href="#/gastroranking">Gastroranking</a>.</p>`; return; }
    const after = isoDate(addDays(new Date(), -90)), before = isoDate(new Date());
    const [rk, rv] = await Promise.all([
      grGet('reviews_center_ranking', { tree: c.tree ?? GR_TREE, center: c.id, review_type: 'internet', after, before }).catch(() => null),
      grGet('reviews', { tree: c.tree ?? GR_TREE, center: c.id, ordering: '-date', page_size: 5 }).catch(() => null),
    ]);
    const me = rows(rk).find((r) => centerIdOf(r) === c.id) || rows(rk)[0];
    const reviews = rows(rv).slice(0, 5);
    const nota = me ? rating(me) : null;
    kpi(nota != null ? `${fmtNum(nota)}<span class="xs subtle" style="font-weight:500"> /5</span>` : 'Sin nota', me && reviewCount(me) != null ? `${fmtNum(reviewCount(me), 0)} reseñas · 90 días` : 'Gastroranking', grCenterUrl(c.id));
    el.innerHTML = `<div class="card-b stack">
      ${me ? `<div class="row wrap" style="gap:12px"><b style="font-size:22px">${fmtNum(rating(me))}</b><span>${stars(rating(me))}</span><span class="xs subtle">${fmtNum(reviewCount(me), 0)} reseñas en 90 días${gps(me) != null ? ` · GPS ${fmtNum(gps(me), 0)}` : ''}</span></div>` : ''}
      ${reviews.map((r) => { const s = rating(r); const t = pick(r, ['text', 'comment', 'review_text', 'title']) || ''; const d = pick(r, ['date', 'review_date', 'created']); const site = pick(r, ['site_name', 'site']);
        return `<div class="small"><span class="subtle">${d ? fmtDate(d) : ''}${site && typeof site !== 'object' ? ` · ${esc(site)}` : ''}${s != null ? ` · ${stars(s)}` : ''}</span><br>${esc(String(t).slice(0, 280)) || '<span class="subtle">Sin texto</span>'}</div>`; }).join('') || (me ? '' : '<p class="small subtle">Sin datos recientes.</p>')}
      <a class="small" href="${grCenterUrl(c.id)}" target="_blank" rel="noopener">${icon('external', 'sm')} Ver todo en Gastroranking</a></div>`;
  } catch (e) { kpi('—', 'No disponible'); el.innerHTML = `<p class="small subtle" style="padding:0 16px 14px">${esc(e.message)}</p>`; }
}

export { GR_WEB };
export default { id: 'gastroranking', title: 'Gastroranking', icon: 'trend', render };
