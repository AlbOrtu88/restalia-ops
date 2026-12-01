// Servidor simulado de Notion, Microsoft Entra ID, Microsoft Graph y Factorial (MCP) para pruebas locales (datos ficticios).
// node test/mock-apis.mjs  → http://localhost:8790
import http from 'node:http';

const PORT = 8790, B = `http://localhost:${PORT}`;
const log = [];
const T0 = Date.now();
const iso = (d) => new Date(T0 + d * 864e5).toISOString();
const rt = (s) => [{ plain_text: s }];
const page = (id, props, extra = {}) => ({ object: 'page', id, url: `https://www.notion.so/${id.replace(/-/g, '')}`, created_time: iso(-10), last_edited_time: iso(-1), archived: false, properties: props, ...extra });

const SCHEMAS = {
  // Copia del esquema real de «Locales» (20-nov-2026), con datos ficticios.
  'ds-locales': { 'Local': { type: 'title', title: {} }, 'Dirección': { type: 'rich_text' }, 'Estado': { type: 'select', select: { options: [{ name: 'Pendiente de asignación' }, { name: 'Activo' }, { name: 'En seguimiento' }, { name: 'Inactivo' }] } }, 'Fecha última visita': { type: 'date' }, 'Formato': { type: 'select', select: { options: [{ name: 'Calle' }, { name: 'Centro comercial' }, { name: 'Otro' }] } },
    'Marca': { type: 'select', select: { options: [{ name: 'Marca Ficticia' }] } }, 'Municipio': { type: 'rich_text' }, 'Zona': { type: 'rich_text' }, 'Gerente': { type: 'rich_text' }, 'Responsable asignado': { type: 'rich_text' },
    'Franquiciado / titular': { type: 'rich_text' }, 'Prioridad': { type: 'select', select: { options: [{ name: 'Alta' }, { name: 'Media' }, { name: 'Baja' }] } }, 'Próxima visita': { type: 'date' }, 'Notas generales': { type: 'rich_text' } },
  'ds-tareas': { 'Acción': { type: 'title', title: {} }, 'Estado': { type: 'status', status: { options: [{ name: 'Pendiente' }, { name: 'En curso' }, { name: 'Bloqueada' }, { name: 'Hecha' }, { name: 'Cancelada' }], groups: [] } }, 'Fecha compromiso': { type: 'date' }, 'Local': { type: 'rich_text' }, 'Notas': { type: 'rich_text' }, 'Origen': { type: 'select', select: { options: [{ name: 'Visita' }] } }, 'Evidencia de cierre': { type: 'rich_text' } },
  // Visitas e Incidencias con «Local» ya convertido en relación y la columna antigua renombrada a «Local (texto)».
  'ds-visitas': { 'Visita': { type: 'title', title: {} }, 'Fecha': { type: 'date' }, 'Local': { type: 'relation', relation: { data_source_id: 'ds-locales' } }, 'Local (texto)': { type: 'rich_text' },
    'Observaciones': { type: 'rich_text' }, 'Resultado general': { type: 'select', select: { options: [{ name: 'Correcta' }, { name: 'Con incidencias' }, { name: 'Crítica' }] } }, 'Motivo': { type: 'select', select: { options: [{ name: 'Visita rutinaria' }] } } },
  'ds-incidencias': { 'Incidencia': { type: 'title', title: {} }, 'Estado': { type: 'status', status: { options: [{ name: 'Nueva' }, { name: 'En curso' }, { name: 'Resuelta' }], groups: [] } }, 'Local': { type: 'relation', relation: { data_source_id: 'ds-locales' } },
    'Categoría': { type: 'select', select: { options: [{ name: 'Mantenimiento' }] } }, 'Prioridad': { type: 'select', select: { options: [{ name: 'Alta' }, { name: 'Media' }] } }, 'Severidad': { type: 'select', select: { options: [{ name: 'Crítica' }, { name: 'Alta' }, { name: 'Media' }, { name: 'Baja' }] } },
    'Fecha': { type: 'date' }, 'Fecha objetivo': { type: 'date' }, 'Causa raíz': { type: 'rich_text' }, 'Siguiente paso': { type: 'rich_text' }, 'Descripción': { type: 'rich_text' }, 'Acción correctiva': { type: 'rich_text' } },
  'ds-historial': { 'Cambio': { type: 'title', title: {} }, 'Fecha': { type: 'date' }, 'Registro afectado': { type: 'rich_text' }, 'Campo modificado': { type: 'rich_text' }, 'Aprobación vinculada': { type: 'rich_text' } },
};
let tareas = [
  page('aaaaaaaa-0000-0000-0000-000000000001', { 'Acción': { type: 'title', title: rt('Revisar cámara FICTICIA') }, 'Estado': { type: 'status', status: { name: 'Pendiente' } }, 'Fecha compromiso': { type: 'date', date: { start: iso(2).slice(0, 10) } }, 'Local': { type: 'rich_text', rich_text: rt('Local Prueba 1') }, 'Notas': { type: 'rich_text', rich_text: rt('nota') }, 'Origen': { type: 'select', select: { name: 'Visita' } }, 'Evidencia de cierre': { type: 'rich_text', rich_text: [] } }),
  page('aaaaaaaa-0000-0000-0000-000000000002', { 'Acción': { type: 'title', title: rt('Tarea dos FICTICIA') }, 'Estado': { type: 'status', status: { name: 'Hecha' } }, 'Fecha compromiso': { type: 'date', date: null }, 'Local': { type: 'rich_text', rich_text: [] }, 'Notas': { type: 'rich_text', rich_text: [] }, 'Origen': { type: 'select', select: null }, 'Evidencia de cierre': { type: 'rich_text', rich_text: [] } }),
];
const locales = [page('bbbbbbbb-0000-0000-0000-000000000001', { 'Local': { type: 'title', title: rt('Local Prueba 1') }, 'Dirección': { type: 'rich_text', rich_text: rt('Calle Falsa 1, 28222 Majadahonda') }, 'Estado': { type: 'select', select: { name: 'Activo' } }, 'Fecha última visita': { type: 'date', date: { start: iso(-5).slice(0, 10) } }, 'Formato': { type: 'select', select: { name: 'Centro comercial' } },
  'Marca': { type: 'select', select: { name: 'Marca Ficticia' } }, 'Municipio': { type: 'rich_text', rich_text: rt('Majadahonda') }, 'Zona': { type: 'rich_text', rich_text: rt('Comunidad de Madrid') }, 'Gerente': { type: 'rich_text', rich_text: rt('Gerente Ficticio') },
  'Responsable asignado': { type: 'rich_text', rich_text: rt('Responsable Ficticio') }, 'Franquiciado / titular': { type: 'rich_text', rich_text: [] }, 'Prioridad': { type: 'select', select: null }, 'Próxima visita': { type: 'date', date: null }, 'Notas generales': { type: 'rich_text', rich_text: rt('Nota ficticia') } })];
const incidencias = [page('dddddddd-0000-0000-0000-000000000001', { 'Incidencia': { type: 'title', title: rt('Fuga FICTICIA') }, 'Estado': { type: 'status', status: { name: 'En curso' } }, 'Local': { type: 'relation', relation: [{ id: 'bbbbbbbb-0000-0000-0000-000000000001' }] },
  'Categoría': { type: 'select', select: { name: 'Mantenimiento' } }, 'Prioridad': { type: 'select', select: { name: 'Alta' } }, 'Severidad': { type: 'select', select: { name: 'Alta' } }, 'Fecha': { type: 'date', date: { start: iso(-2).slice(0, 10) } },
  'Fecha objetivo': { type: 'date', date: { start: iso(5).slice(0, 10) } }, 'Causa raíz': { type: 'rich_text', rich_text: rt('Junta gastada') }, 'Siguiente paso': { type: 'rich_text', rich_text: rt('Llamar al técnico') }, 'Descripción': { type: 'rich_text', rich_text: [] }, 'Acción correctiva': { type: 'rich_text', rich_text: [] } })];
const pagesOf = { 'ds-locales': () => locales, 'ds-tareas': () => tareas, 'ds-historial': () => [], 'ds-visitas': () => [], 'ds-incidencias': () => incidencias };
export const lastCreated = [];
const creadas = [];

function jwt(payload) { const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); return `${b({ alg: 'none' })}.${b(payload)}.x`; }

// iFlares simulado (API Symfony con token Bearer; datos ficticios). Columnas como el informe real de PAC.
const iflaresCalls = [];
let iflaresTok = 1;
const IFL_COLS = ['ID', 'Creado', 'Codigo', 'Restaurante', 'Región', 'Zona', 'País', 'Marca', 'Familia', 'Proceso', 'ID PAC', 'Estado PAC', 'PAC creado', 'PAC lanzado', 'PAC limite', 'PAC vencido', 'Aprobacion solicitada', 'Aprobado', 'Cerrado', 'Tareas posibles', 'Tareas completadas', 'Tareas vencidas', 'Puntuacion PAC'];
const ifila = (v) => v.map((valor) => ({ valor }));
function iflares(req, res, body, sub) {
  const send = (st, out) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); };
  iflaresCalls.push(`${req.method} ${sub}${req.url.includes('?') ? '?' + req.url.split('?')[1] : ''}`);
  if (req.method === 'PUT' && sub === 'usuario/alberto/validate') {
    const b = JSON.parse(body || '{}');
    if (b.password !== 'clave-ficticia') return send(200, { result: 'error', messages: ['Usuario o contraseña incorrectos'] });
    return send(200, { result: 'success', data: { token: `IFT-${iflaresTok}`, ultimologin: '2026-11-30' } });
  }
  if (req.method !== 'GET') return send(500, { result: 'error', messages: ['ESCRITURA EN IFLARES DETECTADA'] });
  if (req.headers.authorization !== `Bearer IFT-${iflaresTok}`) return send(403, { result: 'error', messages: ['Token caducado'] });
  if (sub === 'report/pacs') return send(200, { result: 'success', data: { columnas: IFL_COLS.map((etiqueta) => ({ etiqueta })), escala: { unidad: '' }, hasHeaderRow: true, filas: [
    ifila([900001, '2026-10-15 11:06:32', '0322', '100M LOCAL FICTICIO (AVILA)', 'X', 'Centro', 'ESPAÑA', '100M', 'AUDITORÍAS', 'AUDITORÍA COMPLETA 2026 (NUEVA)', 14290, 'Lanzado', '2026-10-16 13:34:08', '2026-10-16 13:39:40', '2026-12-16 00:00:00', 0, null, null, null, 66, 16, 0, 0.503125]),
    ifila([900002, '2026-02-10 16:50:35', '0322', '100M LOCAL FICTICIO (AVILA)', 'X', 'Centro', 'ESPAÑA', '100M', 'AUDITORÍAS', 'AUDITORÍA 100M 2026', null, 'Sin PAC', null, null, null, null, null, null, null, null, null, null, null]),
    ifila([900003, '2026-09-01 10:00:00', 'TGB0001', 'TGB LOCAL FICTICIO', 'X', 'Centro', 'ESPAÑA', 'TGB', 'AUDITORÍAS', 'AUDITORÍA COMPLETA 2026 (NUEVA)', 14000, 'Cerrado', '2026-09-02 10:00:00', '2026-09-02 10:05:00', '2026-10-30 00:00:00', 1, null, '2026-10-01 09:00:00', '2026-10-02 09:00:00', 40, 0, 3, 0]),
    ifila([900004, '2026-11-01 10:00:00', '9999', 'LOCAL DE OTRO ASESOR FICTICIO', 'X', 'Centro', 'ESPAÑA', '100M', 'AUDITORÍAS', 'AUDITORÍA COMPLETA 2026 (NUEVA)', null, 'Sin PAC', null, null, null, null, null, null, null, null, null, null, null]),
  ] } });
  const pm = sub.match(/^pac\/(\d+)$/);
  if (pm) {
    const punto = (nombreCampo, valorTexto, tareas, comentario) => ({ codigoCampo: 'c-' + nombreCampo.length, tipo: 'CATALOGO', valor: '1453', nombreCampo, valorTexto: [valorTexto], limite: null, accion: null, adjuntos: [], adjuntosInstancia: comentario ? [{ link: 'x/datos/1.jpg', comentario }] : [], tareas });
    const tarea = (nombre, valor, extra = {}) => ({ nombre, valor, justificacion: null, descripcion: null, nombreRellenadaPor: valor != null ? 'Persona FICTICIA' : null, rellenada: valor != null ? '2026-11-11 16:11:35' : null, comentarios: [], adjuntos: [], limite: null, ...extra });
    return send(200, { result: 'success', data: {
      id: Number(pm[1]), idInstancia: 900001, puntuacionInstancia: 0.53, nombreProceso: 'AUDITORÍA COMPLETA 2026 (NUEVA)', idLocal: pm[1] === '99' ? 9999 : 2360, nombreLocal: '100M LOCAL FICTICIO (AVILA)',
      creado: '2026-10-16 13:34:08', nombreCreadoPor: 'Auditora FICTICIA', nombreAuditadoPor: 'SISTEMA', lanzado: '2026-10-16 13:39:40', limite: '2026-12-16 00:00:00', vencido: false, aprobacionSolicitada: null, aprobado: null, cerrado: null,
      tareasPosibles: 2, tareasCompletadas: 1, tareasVencidas: 0, puntuacion: 0.5,
      historial: [{ tipo: 'CREADO', nombreUsuario: 'Auditora FICTICIA', fecha: '2026-10-16 13:34:08' }],
      campos: [{ tipo: 'PESTANA', nombreCampo: 'INTERIOR', hijos: [{ tipo: 'SECCION', nombreCampo: 'INSTALACIONES GENERALES', hijos: [
        punto('CUADROS FICTICIOS LIMPIOS', 'PARCIALMENTE', [tarea('¿Se ha solucionado? OK', 1)], 'Polvo FICTICIO en los marcos'),
        punto('SUELO FICTICIO SIN MANCHAS', 'NO', [tarea('¿Se ha solucionado?', null, { comentarios: [{ texto: 'Pendiente de limpieza FICTICIA', nombreUsuario: 'Gerente FICTICIO', fecha: '2026-11-12 10:00:00' }] })]),
      ] }] }],
    } });
  }
  return send(404, { result: 'error', messages: ['No encontrado'] });
}

// Factorial: metadatos OAuth, registro dinámico de clientes, token y servidor MCP (JSON-RPC, respuestas JSON y SSE).
export const factorialCalls = [];
// Gastroranking simulado (API Django con token; datos ficticios).
const gastroCalls = [];
function gastro(req, res, body, sub) {
  const send = (st, out) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); };
  gastroCalls.push(`${req.method} ${sub}${req.url.includes('?') ? '?' + req.url.split('?')[1] : ''}`);
  if (sub === 'api-token-auth/' && req.method === 'POST') {
    const b = JSON.parse(body || '{}');
    return b.username === 'alberto' && b.password === 'clave-ficticia' ? send(200, { token: 'GRT-ficticio-123' }) : send(400, { non_field_errors: ['Unable to log in with provided credentials.'] });
  }
  if (req.method !== 'GET') return send(500, { error: 'ESCRITURA EN GASTRORANKING DETECTADA' });
  if (req.headers.authorization === 'Token GRT-revocado') return send(401, { detail: 'Invalid token.' });
  if (req.headers.authorization !== 'Token GRT-ficticio-123') return send(401, { detail: 'Authentication credentials were not provided.' });
  if (sub === 'user_info/') return send(200, { username: 'alberto', trees: [{ id: 2, name: 'Árbol FICTICIO' }, { id: 5, name: 'Otro árbol FICTICIO' }] });
  if (sub === 'tree/' && /tree=5/.test(req.url)) return send(200, [{ id: 900, name: 'Zona 2 FICTICIA', level: 1, centers: [{ id: 777, name: 'TGB9999 TGB FICTICIO (MADRID)' }] }]);
  if (sub === 'tree/') return send(200, [{ id: 13539, name: 'Zona FICTICIA', level: 1, children: [{ id: 13540, name: 'Subzona FICTICIA', level: 2, centers: [{ id: 501, name: '100M CC FICTICIO (MAJADAHONDA)' }] }] }]);
  if (sub === 'reviews_center_ranking/') return send(200, [{ center_id: 501, center_name: '100M CC FICTICIO (MAJADAHONDA)', review_count: 40, review_rating_global: 8.6, gps: 61 }]);
  if (sub === 'reviews/') return send(200, { count: 1, next: null, results: [{ id: 1, stars: 5, text: 'Reseña FICTICIA', date: '2026-11-28', site: 'Google' }] });
  return send(404, { detail: 'Not found.' });
}
// SysAid simulado (API REST clásica con cookie de sesión; datos ficticios).
const sysaidCalls = [];
let sysaidSes = 1;
const sysaidCerrados = new Set();
const SYSAID_PASS = 'Cl@ve%25 fic+ticia%';
const SR = (id, title, prio = 'Alta') => ({ id: String(id), canUpdate: true, info: [
  { key: 'title', value: title, valueCaption: title }, { key: 'status', value: 2, valueCaption: 'Abierto' }, { key: 'priority', value: 3, valueCaption: prio },
  { key: 'urgency', value: null, valueCaption: '' }, { key: 'sr_type', value: 1, valueCaption: 'Incidente' },
  { key: 'insert_time', value: Date.UTC(2026, 10, 27, 9, 3), valueCaption: '27-11-2026 10:03:38' }, { key: 'update_time', value: Date.UTC(2026, 10, 30, 12, 56), valueCaption: '30-11-2026 13:56:54' }] });
function sysaid(req, res, body, sub) {
  const send = (st, out, h = {}) => { res.writeHead(st, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(out)); };
  sysaidCalls.push(`${req.method} ${sub}`);
  if (sub === 'login' && req.method === 'POST') {
    const b = JSON.parse(body || '{}');
    // Como el SysAid real: decodifica usuario y contraseña con URLDecoder (un «%» suelto da 500).
    let u, pw;
    try { u = decodeURIComponent(String(b.user_name).replace(/\+/g, ' ')); pw = decodeURIComponent(String(b.password).replace(/\+/g, ' ')); }
    catch { return send(500, { status: 500, message: 'Enduser login failed. java.lang.IllegalArgumentException: URLDecoder: Illegal hex characters in escape (%) pattern' }); }
    if (u !== 'alberto' || ![SYSAID_PASS, 'clave-ficticia'].includes(pw)) return send(401, { status: '401', message: 'Invalid user name or password' });
    return send(200, { user: { name: 'alberto' } }, { 'Set-Cookie': [`JSESSIONID=SES-${sysaidSes}; Path=/; Secure; HttpOnly`, 'SERVERID=srv1; Path=/'] });
  }
  if (req.method !== 'GET') return send(500, { error: 'ESCRITURA EN SYSAID DETECTADA' });
  if (!(req.headers.cookie || '').includes(`JSESSIONID=SES-${sysaidSes}`)) return send(401, { status: '401', message: 'Session expired' });
  if (sub === 'sr') return send(200, [SR(900001, 'TGB CC PRUEBA FICTICIA (MADRID)'), SR(900002, 'TCO LOCAL PRUEBA 1'), SR(900003, '100M OTRO LOCAL FICTICIO (AVILA)', 'Media')].filter((x) => !sysaidCerrados.has(x.id)));
  if (sub === 'sr/900002') return send(200, { id: '900002', info: [
    { key: 'title', value: 'TCO LOCAL PRUEBA 1', valueCaption: 'TCO LOCAL PRUEBA 1' }, { key: 'description', value: 'Queja FICTICIA de un cliente', valueCaption: 'Queja FICTICIA de un cliente' },
    { key: 'problem_type', value: 'UDO', valueCaption: 'UDO' }, { key: 'problem_sub_type', value: 'RRSS', valueCaption: 'RRSS' }, { key: 'third_level_category', value: 'OPERATIVA', valueCaption: 'OPERATIVA' },
    { key: 'status', value: 2, valueCaption: 'Abierto' }, { key: 'priority', value: 3, valueCaption: 'Alta' }, { key: 'responsibility', value: 1, valueCaption: 'Persona FICTICIA' },
    { key: 'notes', value: ['Alberto (30-11-2026 13:56:55):\r\n\tRespuesta FICTICIA'], valueCaption: null }] });
  if (/^sr\/9000\d\d$/.test(sub)) { const id = sub.slice(3); return send(200, { id, info: [{ key: 'title', value: `TICKET ${id}`, valueCaption: `TICKET ${id}` }, { key: 'description', value: `Queja FICTICIA ${id}`, valueCaption: `Queja FICTICIA ${id}` }, { key: 'priority', value: 3, valueCaption: 'Alta' }, { key: 'notes', value: [] }] }); }
  if (sub === 'sr/count') return send(200, { count: 0 });
  if (sub === 'action_item/count') return send(200, { count: 2 });
  return send(404, { message: 'Not found' });
}
let fClients = 0;
const F_TOOLS = [
  { name: 'clock_in', description: 'Ficha la entrada del empleado', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_clock_status', description: 'Estado del fichaje', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: {} } },
  { name: 'list_leaves', description: 'Ausencias del empleado', inputSchema: { type: 'object', properties: {} } },
  { name: 'request_time_off', description: 'Pide vacaciones', inputSchema: { type: 'object', required: ['start_on', 'finish_on'], properties: { start_on: { type: 'string', format: 'date' }, finish_on: { type: 'string', format: 'date' } } } },
];
function factorialMcp(req, res, body) {
  const auth = req.headers.authorization || '';
  if (!/^Bearer FAT-/.test(auth)) { res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }); res.end(); return; }
  const msg = JSON.parse(body || '{}');
  if (msg.method === 'initialize') { res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'ses-1' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'factorial-mock', version: '1' } } })); return; }
  if (req.headers['mcp-session-id'] !== 'ses-1') { res.writeHead(400); res.end('sin sesión'); return; }
  if (!msg.id) { res.writeHead(202); res.end(); return; }
  let result;
  if (msg.method === 'tools/list') result = { tools: F_TOOLS };
  else if (msg.method === 'tools/call') {
    factorialCalls.push(msg.params);
    const n = msg.params.name;
    result = n === 'get_clock_status' ? { content: [{ type: 'text', text: JSON.stringify({ clocked_in: false }) }] }
      : n === 'list_leaves' ? { content: [{ type: 'text', text: JSON.stringify([{ type: 'Vacaciones', start_on: '2026-12-22', finish_on: '2026-12-26' }]) }] }
      : n === 'clock_in' ? { content: [{ type: 'text', text: 'Entrada fichada a las 09:00' }] }
      : { content: [{ type: 'text', text: 'Solicitud enviada' }] };
  }
  // tools/call responde en SSE (como hace un servidor Streamable HTTP real); el resto en JSON.
  if (msg.method === 'tools/call') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })}\n\n`); return; }
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
}

const routes = [
  ['GET', /^\/factorial-mcp\/\.well-known\/oauth-authorization-server$/, () => [200, { issuer: `${B}/factorial-mcp/`, authorization_endpoint: `${B}/factorial-api/oauth/authorize`, token_endpoint: `${B}/factorial-api/oauth/token`, registration_endpoint: `${B}/factorial-mcp/oauth/register`, code_challenge_methods_supported: ['S256'] }]],
  ['POST', /^\/factorial-mcp\/oauth\/register$/, (m, body) => { const d = JSON.parse(body || '{}'); if (!d.redirect_uris?.[0]?.endsWith('/api/factorial/callback')) return [400, { error: 'invalid_redirect_uri' }]; fClients++; return [201, { client_id: 'fc-' + fClients, client_secret: 'fs-secreto', redirect_uris: d.redirect_uris }]; }],
  ['GET', /^\/factorial-api\/oauth\/authorize$/, () => [200, {}]],
  ['POST', /^\/factorial-api\/oauth\/token$/, (m, body) => {
    const p = new URLSearchParams(body);
    if (!p.get('client_id')?.startsWith('fc-') || p.get('client_secret') !== 'fs-secreto' || !p.get('resource')?.includes('/factorial-mcp/')) return [401, { error: 'invalid_client' }];
    if (p.get('grant_type') === 'authorization_code' && (!p.get('code_verifier') || !p.get('redirect_uri'))) return [400, { error: 'invalid_request' }];
    return [200, { access_token: 'FAT-' + Date.now(), refresh_token: 'FRT', expires_in: 3600, scope: 'time_tracking time_off' }];
  }],
  ['GET', /^\/login\/([^/]+)\/oauth2\/v2\.0\/authorize$/, () => [200, {}]],
  ['POST', /^\/__del$/, () => { tareas = tareas.slice(0, 1); return [200, {}]; }],
  ['POST', /^\/login\/([^/]+)\/oauth2\/v2\.0\/token$/, (m, body) => {
    const p = new URLSearchParams(body);
    if (p.get('grant_type') === 'authorization_code' && !p.get('code_verifier')) return [400, { error: 'invalid_request' }];
    return [200, { access_token: 'AT-' + Date.now(), refresh_token: 'RT', expires_in: 3600, scope: p.get('scope') || 'Mail.Read', id_token: jwt({ tid: m[1], preferred_username: p.get('code') === 'otro' ? 'otra@persona.test' : 'test@example.com', name: 'Usuario Prueba', oid: 'me-oid' }) }];
  }],
  ['GET', /^\/notion\/data_sources\/([^/]+)$/, (m) => SCHEMAS[m[1]] ? [200, { object: 'data_source', id: m[1], title: rt(m[1]), properties: SCHEMAS[m[1]] }] : [404, { code: 'object_not_found' }]],
  ['POST', /^\/notion\/data_sources\/([^/]+)\/query$/, (m, body) => {
    const q = JSON.parse(body || '{}'); const all = pagesOf[m[1]]?.() || [];
    const start = Number(q.start_cursor || 0); const size = 1; // paginación de 1 en 1 para probarla
    const slice = all.slice(start, start + size);
    return [200, { object: 'list', results: slice, has_more: start + size < all.length, next_cursor: start + size < all.length ? String(start + size) : null }];
  }],
  // Nominatim simulado: encuentra direcciones de Majadahonda; el resto, sin resultado.
  ['GET', /^\/geo\/search$/, (m, b, url) => { const q = new URL(url, B).searchParams.get('q') || ''; return [200, /majadahonda/i.test(q) && !/local/i.test(q) ? [{ lat: '40.4728', lon: '-3.8722', display_name: 'Majadahonda (ficticio)' }] : []]; }],
  ['GET', /^\/notion\/pages\/([^/]+)$/, (m) => { const pg = [...tareas, ...locales, ...incidencias, ...creadas].find((t) => t.id === m[1]); return pg ? [200, pg] : [404, { code: 'object_not_found' }]; }],
  ['PATCH', /^\/notion\/pages\/([^/]+)$/, (m, body) => { const pg = [...tareas, ...locales, ...incidencias, ...creadas].find((t) => t.id === m[1]); if (!pg) return [404, {}]; const pr = JSON.parse(body).properties; Object.assign(pg.properties, Object.fromEntries(Object.entries(pr).map(([k, v]) => [k, { type: Object.keys(v)[0], ...v }]))); pg.last_edited_time = new Date().toISOString(); return [200, pg]; }],
  ['POST', /^\/notion\/pages$/, (m, body) => { lastCreated.push(JSON.parse(body)); const pg = { object: 'page', id: 'cccccccc-0000-0000-0000-' + String(100000000000 + lastCreated.length), url: 'https://www.notion.so/nueva', properties: JSON.parse(body).properties }; creadas.push(pg); return [200, pg]; }],
  ['GET', /^\/graph\/me\/calendarView\/delta/, (m, b, url) => url.includes('page=2')
    ? [200, { value: [{ id: 'ev2', '@removed': { reason: 'deleted' } }], '@odata.deltaLink': `${B}/graph/me/calendarView/delta?token=d1` }]
    : [200, { value: [{ id: 'ev1', subject: 'Reunión FICTICIA', start: { dateTime: iso(1).slice(0, 19) }, end: { dateTime: iso(1.05).slice(0, 19) }, attendees: [{}], isOnlineMeeting: true, webLink: 'https://outlook/ev1', showAs: 'busy' }], '@odata.nextLink': `${B}/graph/me/calendarView/delta?page=2` }]],
  ['GET', /^\/graph\/me\/mailFolders\/inbox\/messages\/delta/, () => [200, { value: [{ id: 'm1', subject: 'Presupuesto FICTICIO', from: { emailAddress: { name: 'Proveedor Prueba', address: 'p@x.test' } }, receivedDateTime: iso(0), bodyPreview: '¿Puedes confirmarlo antes del jueves?', importance: 'normal', webLink: 'https://outlook/m1', flag: { flagStatus: 'notFlagged' } }], '@odata.deltaLink': `${B}/graph/me/mailFolders/inbox/messages/delta?token=x` }]],
  ['GET', /^\/graph\/me\/drive\/root\/delta/, () => [200, { value: [{ id: 'f0', name: 'Carpeta', folder: {} }, { id: 'f1', name: 'Procedimiento de apertura FICTICIO.pdf', file: {}, webUrl: 'https://sp/f1', lastModifiedDateTime: iso(-3), parentReference: { path: '/drive/root:/Operaciones' }, size: 1000 }], '@odata.deltaLink': `${B}/graph/me/drive/root/delta?token=x` }]],
  ['GET', /^\/graph\/me\/chats/, () => [200, { value: [{ id: 'c1', topic: 'Chat prueba', webUrl: 'https://teams/c1', lastMessagePreview: { id: 'lm1', createdDateTime: iso(0), body: { content: '<p>Necesito el informe para mañana</p>' }, from: { user: { displayName: 'Compañero Prueba' } } } }] }]],
  ['POST', /^\/graph\/search\/query$/, () => [200, { value: [{ hitsContainers: [{ hits: [{ summary: 'procedimiento de <c0>apertura</c0>', resource: { id: 'f1', name: 'Procedimiento de apertura FICTICIO.pdf', webUrl: 'https://x.sharepoint.com/sites/ops/f1', lastModifiedDateTime: iso(-3), parentReference: { path: '/drive/root:/Operaciones' } } }] }] }] }]],
];

// Calendario publicado de Outlook (ICS) simulado: una visita mañana, una serie semanal con una excepción y un evento cancelado.
const icsDay = (offset) => { const d = new Date(Date.now() + offset * 864e5); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };
let icsCancel = false;
const icsText = () => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'METHOD:PUBLISH', 'BEGIN:VTIMEZONE', 'TZID:Romance Standard Time', 'END:VTIMEZONE',
  'BEGIN:VEVENT', 'UID:visita-1', 'SUMMARY:Visita operativa · Local Prueba 1', 'DESCRIPTION:Programada desde Restalia Ops\\nrestalia-local:bbbbbbbb-0000-0000-0000-000000000001',
  'LOCATION:Calle Ficticia 1\\, Majadahonda', `DTSTART;TZID=Romance Standard Time:${icsDay(1)}T100000`, `DTEND;TZID=Romance Standard Time:${icsDay(1)}T113000`, 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:serie-1', 'SUMMARY:Comité FICTICIO', 'ORGANIZER;CN="Persona Ficticia":mailto:x@example.com', 'ATTENDEE;CN=Y:mailto:y@example.com',
  `DTSTART;TZID=Romance Standard Time:${icsDay(-3)}T090000`, `DTEND;TZID=Romance Standard Time:${icsDay(-3)}T100000`, 'RRULE:FREQ=WEEKLY;COUNT=4',
  'X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.microsoft.com/l/meetup-join/ficticio', 'END:VEVENT',
  ...(icsCancel ? [] : ['BEGIN:VEVENT', 'UID:puntual-1', 'SUMMARY:Reunión puntual FICTICIA', `DTSTART;TZID=Romance Standard Time:${icsDay(2)}T160000`, `DTEND;TZID=Romance Standard Time:${icsDay(2)}T170000`, 'END:VEVENT']),
  'END:VCALENDAR'].join('\r\n');

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    log.push(`${req.method} ${req.url}`);
    if (req.url === '/__log') { res.end(JSON.stringify(log)); return; }
    if (req.url === '/__created') { res.end(JSON.stringify(lastCreated)); return; }
    if (req.url === '/ics/calendar.ics') { res.writeHead(200, { 'Content-Type': 'text/calendar' }); res.end(icsText()); return; }
    if (req.url === '/__ics-cancel') { icsCancel = true; res.end('ok'); return; }
    const path = req.url.split('?')[0];
    if (req.url === '/__sysaid') { res.end(JSON.stringify(sysaidCalls)); return; }
    if (req.url.startsWith('/__sysaid-close/')) { sysaidCerrados.add(req.url.split('/').pop()); res.end('ok'); return; }
    if (req.url === '/__sysaid-expire') { sysaidSes++; res.end('ok'); return; }
    if (path.startsWith('/sysaid/api/v1/')) { sysaid(req, res, body, path.slice('/sysaid/api/v1/'.length)); return; }
    if (req.url === '/__iflares') { res.end(JSON.stringify(iflaresCalls)); return; }
    if (req.url === '/__iflares-expire') { iflaresTok++; res.end('ok'); return; }
    if (path.startsWith('/iflares/')) { iflares(req, res, body, path.slice('/iflares/'.length)); return; }
    if (req.url === '/__gastro') { res.end(JSON.stringify(gastroCalls)); return; }
    if (path.startsWith('/gastro/backend/api/v1/')) { gastro(req, res, body, path.slice('/gastro/backend/api/v1/'.length)); return; }
    if (req.url === '/__factorial') { res.end(JSON.stringify(factorialCalls)); return; }
    if (path === '/factorial-mcp/' && req.method === 'POST') { factorialMcp(req, res, body); return; }
    if (/^\/graph\//.test(path) && req.method !== 'GET' && path !== '/graph/search/query') { res.writeHead(500); res.end('ESCRITURA EN GRAPH DETECTADA'); return; }
    for (const [m, re, fn] of routes) {
      const mm = req.method === m && path.match(re);
      if (mm && /authorize$/.test(path)) { const q = new URL(req.url, B).searchParams; res.writeHead(302, { Location: `${q.get('redirect_uri')}?code=abc&state=${q.get('state')}` }); res.end(); return; }
      if (mm) { const [st, out] = fn(mm, body, req.url); res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); return; }
    }
    res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'NotFound' } }));
  });
}).listen(PORT, () => console.log('mock en', B));
