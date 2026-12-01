// Lee el texto de un «Informe de visitas» (pie «UDO / INFORME DE VISITAS») pegado tal cual y lo convierte en datos.
// Sin dependencias: lo usan la app y las pruebas del backend.
//
// Estructura esperada (como en los informes de Alberto):
//   100M VIALIA (SALAMANCA)
//   Fecha de visita: 18/11/2026
//   RESUMEN DE LA VISITA · FORTALEZAS · MEJORAS DETECTADAS · ACCIONES PRIORITARIAS · CONCLUSIÓN
//   CORRECCIONES / SEGUIMIENTO (cada punto puede acabar en CORREGIDO o PENDIENTE) · EVIDENCIAS FOTOGRÁFICAS
// Las líneas que no empiezan por viñeta se unen al punto anterior (el texto copiado de un PDF llega partido).

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const SECCIONES = [
  [/^RESUMEN DE LA VISITA$/, null],
  [/^FORTALEZAS:?$/, 'fortalezas'],
  [/^MEJORAS( DETECTADAS)?:?$/, 'mejoras'],
  [/^ACCIONES( PRIORITARIAS)?:?$/, 'acciones'],
  [/^CONCLUSION(ES)?:?$/, 'conclusion'],
  [/^CORRECCIONES( \/ SEGUIMIENTO)?:?$|^SEGUIMIENTO:?$/, 'seguimiento'],
  [/^EVIDENCIAS( FOTOGRAFICAS)?:?$/, 'evidencias'],
  [/^UDO \/ INFORME DE VISITAS$/, 'fin'],
];
const BULLET = /^\s*(?:[•·▪◦*\-–—]\s*)+/;
const SIN_DATOS = /^sin informaci[oó]n de correcciones/i;

/** dd/mm/aaaa → aaaa-mm-dd (o null). */
export function fechaISO(txt) {
  const m = String(txt || '').match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  const d = new Date(Date.UTC(+y, +m[2] - 1, +m[1]));
  return Number.isNaN(d.getTime()) || d.getUTCDate() !== +m[1] ? null : d.toISOString().slice(0, 10);
}

/** Separa el estado (CORREGIDO / PENDIENTE) del texto de un punto de seguimiento. */
export function estadoDe(texto) {
  const t = String(texto || '');
  const estado = /\bCORREGID[OA]\b/.test(t) ? 'Corregido' : /\bPENDIENTE\b/.test(t) ? 'Pendiente' : null;
  const limpio = t.replace(/[.\s]*[-–—]?\s*\b(CORREGID[OA]|PENDIENTE)\b\s*[-–—:]?/g, ' ').replace(/^\s*[-–—]\s*/, '').replace(/\s+/g, ' ').replace(/\s+([.,;])/g, '$1').trim();
  return { texto: limpio.charAt(0).toUpperCase() + limpio.slice(1), estado };
}

/**
 * Convierte el texto pegado en { titulo, fecha, destacado, fortalezas[], mejoras[], acciones[], conclusion, seguimiento[{texto, estado}] }.
 * Lanza un error en español si no reconoce lo mínimo (fecha y alguna sección).
 */
export function parseInforme(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/ /g, ' ').trim()).filter(Boolean);
  const out = { titulo: '', fecha: null, destacado: false, fortalezas: [], mejoras: [], acciones: [], conclusion: '', seguimiento: [] };
  const listas = { fortalezas: [], mejoras: [], acciones: [], conclusion: [], seguimiento: [] };
  let sec = null;
  for (const line of lines) {
    const n = norm(line);
    if (/^FECHA( DE (LA )?VISITA)?\s*:/.test(n)) { out.fecha = fechaISO(line); continue; }
    const hit = SECCIONES.find(([re]) => re.test(n));
    if (hit) { sec = hit[1]; continue; }
    if (!sec) { if (!out.titulo && !out.fecha) { out.destacado = /^[★☆*]/.test(line); out.titulo = line.replace(/^[★☆*\s]+/, '').trim(); } continue; }
    if (!listas[sec]) continue; // evidencias o pie
    const bullet = BULLET.test(line);
    const txt = line.replace(BULLET, '').trim();
    if (!txt) continue;
    const arr = listas[sec];
    // Una línea sin viñeta que sigue a otra (o empieza en minúscula) es continuación del punto anterior.
    if (arr.length && (!bullet || /^[a-záéíóúñ]/.test(txt))) arr[arr.length - 1] += ` ${txt}`;
    else arr.push(txt);
  }
  out.fortalezas = listas.fortalezas;
  out.mejoras = listas.mejoras;
  out.acciones = listas.acciones;
  out.conclusion = listas.conclusion.join(' ');
  out.seguimiento = listas.seguimiento.filter((t) => !SIN_DATOS.test(t)).map(estadoDe);
  if (!out.fecha) throw new Error('No encuentro la «Fecha de visita» (dd/mm/aaaa).');
  if (!out.fortalezas.length && !out.mejoras.length && !out.acciones.length && !out.conclusion) throw new Error('No encuentro las secciones del informe (Fortalezas, Mejoras detectadas, Acciones prioritarias, Conclusión).');
  return out;
}
