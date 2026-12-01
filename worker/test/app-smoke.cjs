// Prueba de humo de la app (PWA) con Playwright: iPhone 13 y escritorio 1440 px, tema claro y oscuro.
// Requiere el Worker local (wrangler dev en :8787), los mocks (:8790) y la app servida en :8000 (FRONTEND_ORIGIN).
// Sin peticiones externas: todo lo que no sea localhost se bloquea (el mapa muestra su aviso sin conexión).
// Uso: node worker/test/app-smoke.cjs [carpeta-capturas]
const { chromium, devices } = require('playwright');
const OUT = process.argv[2] || null;
const B = 'http://localhost:8787';
const ROUTES = ['inicio', 'locales', 'contactos', 'visitas', 'incidencias', 'aprobaciones', 'agenda', 'tareas', 'factorial', 'gastroranking', 'sysaid', 'iflares', 'configuracion'];
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) fails++; };

(async () => {
  const browser = await chromium.launch();
  const runs = [
    ['iphone-claro', { ...devices['iPhone 13'], colorScheme: 'light' }],
    ['iphone-oscuro', { ...devices['iPhone 13'], colorScheme: 'dark' }],
    ['escritorio', { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }],
  ];
  for (const [name, opts] of runs) {
    const ctx = await browser.newContext({ ...opts, deviceScaleFactor: 1 });
    await ctx.route((url) => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), (r) => r.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
    page.on('dialog', (d) => d.dismiss());
    await page.goto(`${B}/`);
    await page.evaluate(() => localStorage.setItem('restalia.settings', JSON.stringify({ backendUrl: 'http://localhost:8787/api' })));
    await page.reload(); await page.waitForTimeout(600);
    ok((await page.textContent('.sync-chip').catch(() => '')).includes('Sin sesión'), `${name}: sin sesión → aviso «Sin sesión»`);
    const st = await page.evaluate(async () => (await fetch('/api/auth/key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'local-test-access-key-123456789' }), credentials: 'include' })).status);
    ok(st === 200, `${name}: acceso con llave`);
    await page.reload(); await page.waitForTimeout(800);
    await page.evaluate(async () => { const s = await import('/js/core/sync.js'); await s.syncNow(); });
    const n = await page.evaluate(async () => { const s = await import('/js/core/store.js'); return s.all('locales').filter((l) => l.source?.system === 'notion').length; });
    ok(n > 0, `${name}: locales de Notion sincronizados (${n})`);
    for (const r of ROUTES) {
      await page.goto(`${B}/#/${r}`); await page.waitForTimeout(350);
      const h = await page.locator('#view').innerText().catch(() => '');
      ok(h.trim().length > 20, `${name}: #/${r} se pinta`);
      if (OUT) await page.screenshot({ path: `${OUT}/${name}-${r}.png` });
    }
    // Gastroranking (mock): conectar con usuario y contraseña, ver la nota y la tarjeta de reputación en la ficha del local
    await page.goto(`${B}/#/gastroranking`); await page.waitForTimeout(500);
    if (await page.locator('[data-connect]').count()) {
      await page.fill('[data-connect] [name=username]', 'alberto'); await page.fill('[data-connect] [name=password]', 'clave-ficticia');
      await page.click('[data-connect] button[type=submit]'); await page.waitForTimeout(900);
    }
    const grTxt = await page.locator('#view').innerText().catch(() => '');
    ok(/Nota de tus locales/.test(grTxt) && /4,3/.test(grTxt) && /Emparejar locales/.test(grTxt), `${name}: Gastroranking conectado muestra la nota`);
    const nCentros = await page.evaluate(async () => (await (await import('/js/core/gastroranking.js')).grCenters(true)).length);
    ok(nCentros === 2, `${name}: Gastroranking junta los locales de todos los árboles (${nCentros})`);
    const porCodigo = await page.evaluate(async () => { const g = await import('/js/core/gastroranking.js'); const cs = await g.grCenters(); return g.matchCenter({ id: 'x', nombre: 'Otro nombre', codigo: 'TGB9999' }, cs, {})?.id; });
    ok(porCodigo === '777', `${name}: Gastroranking empareja por código un local colgado de «centers»`);
    const gloc = await page.evaluate(async () => { const s = await import('/js/core/store.js'); const id = s.all('locales').find((l) => l.source?.system === 'notion').id; localStorage.setItem('restalia.gastroranking.map.v1', JSON.stringify({ [id]: '501' })); return id; });
    await page.goto(`${B}/#/locales/${gloc}`); await page.waitForTimeout(900);
    const card = await page.locator('[data-gr-card]').innerText().catch(() => '');
    ok(/Reseña FICTICIA/.test(card) && /4,3/.test(card), `${name}: ficha del local con nota y reseñas de Gastroranking`);
    const kpiTxt = await page.locator('[data-gr-kpi]').innerText().catch(() => '');
    ok(/4,3/.test(kpiTxt) && /40 reseñas/.test(kpiTxt) && /\/global\/home\/501-C$/.test(await page.getAttribute('[data-gr-kpi]', 'href')), `${name}: cuadro grande de reputación con nota, reseñas y enlace`);
    ok(await page.locator('a[data-gr-link][href$="/global/home/501-C"]').count() === 1, `${name}: botón Gastroranking abre el local`);
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-gastroranking-local.png` });
    // SysAid (mock): conectar, ver los tickets por local y el cuadro «Incidencias abiertas» de la ficha
    await page.goto(`${B}/#/sysaid`); await page.waitForTimeout(500);
    if (await page.locator('[data-connect]').count()) {
      await page.fill('[data-connect] [name=username]', 'alberto'); await page.fill('[data-connect] [name=password]', 'clave-ficticia');
      await page.click('[data-connect] button[type=submit]'); await page.waitForTimeout(900);
    }
    const saTxt = await page.locator('#view').innerText().catch(() => '');
    ok(/Tickets abiertos/.test(saTxt) && /Local Prueba 1/.test(saTxt) && /Otros tickets/.test(saTxt) && /#900001/.test(saTxt), `${name}: SysAid conectado agrupa los tickets por local (también con otra marca delante)`);
    ok(await page.waitForSelector('[data-sa-notion]', { timeout: 5000 }).then(() => true, () => false), `${name}: SysAid muestra la copia en Notion`);
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-sysaid.png` });
    await page.goto(`${B}/#/inicio`); await page.waitForTimeout(900);
    const pillTxt = await page.locator('[data-sa-pill]').innerText().catch(() => '');
    const homeKpi = await page.locator('[data-sa-kpi]').innerText().catch(() => '');
    ok(/3 incidencias abiertas/.test(pillTxt) && (await page.getAttribute('[data-sa-pill]', 'href')) === '#/sysaid' && /Incidencias abiertas\s*3\s*2 de prioridad alta/.test(homeKpi), `${name}: Inicio cuenta las incidencias abiertas de SysAid`);
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-inicio-sysaid.png` });
    await page.goto(`${B}/#/locales/${gloc}`); await page.waitForTimeout(900);
    const saKpi = await page.locator('[data-sa-kpi]').innerText().catch(() => '');
    ok(/Incidencias abiertas\s*1\s*SysAid/.test(saKpi), `${name}: cuadro «Incidencias abiertas» con los tickets de SysAid del local`);
    const antesKpi = await page.evaluate(() => location.hash); await page.click('[data-sa-kpi]'); await page.waitForTimeout(400);
    ok((await page.evaluate(() => location.hash)) === antesKpi, `${name}: el cuadro «Incidencias abiertas» lleva a los tickets de este local, no a la lista general`);
    await page.click('[data-sa-list] [data-sa-ticket="900002"]'); await page.waitForTimeout(700);
    const ficha = await page.locator('.sheet').innerText().catch(() => '');
    ok(/Queja FICTICIA/.test(ficha) && /UDO > RRSS > OPERATIVA/.test(ficha) && /Respuesta FICTICIA/.test(ficha) && await page.locator('.sheet a[href$="/servicePortal/SRview/900002"]').count() === 1, `${name}: al tocar un ticket se ve qué ha pasado, sus notas y el botón para responder en SysAid`);
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-sysaid-ticket.png` });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelectorAll('.sheet-backdrop').forEach((x) => x.remove()));
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-sysaid-local.png`, fullPage: true });
    // iFlares (mock): conectar y ver los PAC abiertos (solo lectura del informe de PAC)
    await page.goto(`${B}/#/iflares`); await page.waitForTimeout(500);
    if (await page.locator('[data-connect]').count()) {
      await page.fill('[data-connect] [name=username]', 'alberto'); await page.fill('[data-connect] [name=password]', 'clave-ficticia');
      await page.click('[data-connect] button[type=submit]'); await page.waitForTimeout(900);
    }
    const ifTxt = await page.locator('#view').innerText().catch(() => '');
    ok(/PAC abiertos\s*1/.test(ifTxt) && /100M LOCAL FICTICIO \(AVILA\)/.test(ifTxt) && /16\/66 tareas/.test(ifTxt) && !/OTRO ASESOR/.test(ifTxt), `${name}: iFlares conectado muestra los PAC abiertos de la cartera`);
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-iflares.png`, fullPage: true });
    await page.goto(`${B}/#/inicio`); await page.waitForTimeout(900);
    const accTxt = await page.locator('[data-if-acc]').innerText().catch(() => ''), vencTxt = await page.locator('[data-if-venc]').innerText().catch(() => '');
    ok(/Acciones pendientes\s*1\s*PAC sin cerrar/.test(accTxt) && /Tareas vencidas\s*1\s*PAC cerrados sin completar/.test(vencTxt) && (await page.getAttribute('[data-if-venc]', 'data-href')) === '#/iflares/incompletos', `${name}: Inicio cuenta los PAC sin cerrar y los cerrados sin completar`);
    await page.click('[data-if-venc]'); await page.waitForTimeout(900);
    const incTxt = await page.locator('[data-sec="incompletos"]').innerText().catch(() => '');
    ok(/TGB LOCAL FICTICIO/.test(incTxt) && /0\/40 tareas/.test(incTxt), `${name}: «Tareas vencidas» lleva a los PAC cerrados sin completar`);
    await page.goto(`${B}/#/auditorias`); await page.waitForTimeout(900);
    ok(/Auditorías en iFlares/.test(await page.locator('[data-if-aud]').innerText().catch(() => '')), `${name}: la página Auditorías muestra las auditorías de iFlares`);
    await page.goto(`${B}/#/iflares`); await page.waitForTimeout(900);
    await page.click('[data-if-pac]'); await page.waitForTimeout(800);
    const pacTxt = await page.locator('.sheet').innerText().catch(() => '');
    ok(/53%/.test(pacTxt) && /SUELO FICTICIO SIN MANCHAS/.test(pacTxt) && /Pendiente de limpieza FICTICIA/.test(pacTxt) && /Polvo FICTICIO/.test(pacTxt), `${name}: al tocar un PAC se ve dentro de la app con la nota, los puntos, las tareas y los comentarios`);
    if (OUT) await page.screenshot({ path: `${OUT}/${name}-iflares-pac.png` });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelectorAll('.sheet-backdrop').forEach((x) => x.remove()));
    // Ficha de un local, mapa a pantalla completa y alta de visita → propuesta para Notion con el local como relación
    await page.goto(`${B}/#/locales`); await page.waitForTimeout(300);
    await page.click('button:has-text("Mapa")'); await page.waitForTimeout(400);
    await page.click('[data-mapfull]'); await page.waitForTimeout(200);
    const full = await page.evaluate(() => { const r = document.querySelector('#l-mapcard')?.getBoundingClientRect(); return r && r.width === innerWidth && r.height === innerHeight; });
    ok(full, `${name}: mapa a pantalla completa`);
    await page.click('[data-mapfull]');
    const loc = await page.evaluate(async () => { const s = await import('/js/core/store.js'); return s.all('locales').find((l) => l.source?.system === 'notion').id; });
    await page.goto(`${B}/#/visitas/nueva/${loc}`); await page.waitForTimeout(500);
    await page.fill('.sheet [name=observaciones]', 'Prueba de humo'); await page.click('.sheet [data-save]'); await page.waitForTimeout(400);
    const op = await page.evaluate(async () => { const s = await import('/js/core/store.js'); return s.all('aprobaciones').find((a) => a.op?.type === 'notion.create' && a.op.collection === 'visitas')?.op; });
    ok(op && op.fields.localRel === loc, `${name}: visita guardada → propuesta notion.create con relación al local`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(overflow <= 1, `${name}: sin scroll horizontal (${overflow}px)`);
    ok(!errors.length, `${name}: sin errores de consola${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `\n${fails} fallos` : '\nTodo correcto');
  process.exit(fails ? 1 : 0);
})();
