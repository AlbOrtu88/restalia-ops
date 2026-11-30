// Contactos de locales (franquiciados, encargados…). Los teléfonos se guardan en el backend privado, nunca en el repositorio.
// Aquí: leer una lista pegada tal cual (p. ej. de WhatsApp) y proponer a qué local corresponde cada contacto.

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// Siglas de marca tal y como empiezan los nombres de los locales en Notion.
const BRANDS = ['100M', 'TGB', 'MLS', 'CLS'];
// Palabras que no sirven para ubicar un local.
const STOP = new Set(['FQ', 'CC', 'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'CALLE', 'C/', 'PLAZA', 'MADRID', 'BLUE', 'Y']);

const PHONE_RE = /(\+?\d[\d\s.-]{7,}\d)/;
export const phoneDigits = (s) => String(s || '').replace(/[^\d+]/g, '');
export function normPhone(raw) {
  let d = phoneDigits(raw).replace(/^00/, '+');
  if (!d.startsWith('+')) d = d.length === 9 ? `+34${d}` : `+${d}`;
  return /^\+\d{8,15}$/.test(d) ? d : null;
}
/** +34 658 75 29 53 */
export function fmtPhone(p) {
  const d = normPhone(p);
  if (!d) return p || '';
  const m = d.match(/^\+34(\d{3})(\d{2})(\d{2})(\d{2})$/);
  return m ? `+34 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : d;
}
export const telUrl = (p) => `tel:${normPhone(p) || phoneDigits(p)}`;
export const whatsappUrl = (p, text = '') => `https://wa.me/${(normPhone(p) || '').replace('+', '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

// ---------- Mensaje a varios (WhatsApp uno a uno) ----------
const cap = (w) => w.charAt(0).toUpperCase() + (w === w.toUpperCase() ? w.slice(1).toLowerCase() : w.slice(1));
/** «JESÚS García FQ CLS La Vaguada» → «Jesús». */
export function firstName(nombre) {
  const w = String(nombre || '').trim().split(/\s+/).find((x) => /\p{L}/u.test(x)) || '';
  return cap(w.replace(/[^\p{L}'-]/gu, ''));
}
/** FQ (franquiciado), GT (gerente/encargado) u Otro, por la etiqueta del nombre o por el rol. */
export function tipoDe(c) {
  const t = norm(c.nombre).split(' ');
  if (t.includes('FQ')) return 'FQ';
  if (t.includes('GT')) return 'GT';
  const r = norm(c.rol);
  if (/FRANQUICI|SOCI|PROPIETARI/.test(r)) return 'FQ';
  if (/GERENT|ENCARGAD|RESPONSABLE/.test(r)) return 'GT';
  return 'Otro';
}
/** Marca (100M, TGB, MLS, CLS) por el nombre del local o, si no, por la etiqueta del nombre. */
export function marcaDe(c, localNombre = '') {
  const l = norm(localNombre).split(' ')[0];
  if (BRANDS.includes(l)) return l;
  return norm(c.nombre).split(' ').find((t) => BRANDS.includes(t)) || 'Otra';
}
/** Rellena {nombre} y {local} del mensaje. */
export const fillMessage = (texto, { nombre = '', local = '' } = {}) =>
  String(texto || '').replace(/\{\s*nombre\s*\}/gi, nombre).replace(/\{\s*local\s*\}/gi, local);

const brandOf = (l) => BRANDS.find((b) => norm(l.nombre).startsWith(b + ' ')) || null;

/** Separa «Bismarck 100M Sor Angela De Cruz» en nombre de la persona y pista del local. */
export function splitLine(line) {
  const words = String(line).trim().split(/\s+/).filter(Boolean);
  const i = words.findIndex((w) => BRANDS.includes(norm(w)) || norm(w) === 'FQ');
  const cut = i > 0 ? i : Math.min(1, words.length);
  return { nombre: words.slice(0, cut).join(' '), pista: words.slice(cut).join(' ') };
}

/**
 * Propone el local para una pista («TGB VAGUADA», «Salamanca»).
 * Devuelve { localId, seguro, candidatos } — seguro solo si hay marca y un único local encaja.
 */
export function matchLocal(pista, locales) {
  const tokens = norm(pista).split(' ').filter(Boolean);
  const brand = tokens.find((t) => BRANDS.includes(t)) || null;
  const words = tokens.filter((t) => !BRANDS.includes(t) && !STOP.has(t) && t.length >= 3);
  if (!words.length) return { localId: null, seguro: false, candidatos: [] };
  const pool = brand ? locales.filter((l) => brandOf(l) === brand) : locales;
  const scored = pool.map((l) => {
    const hay = norm(`${l.nombre} ${l.municipio || l.ciudad || ''}`);
    return { l, score: words.filter((w) => hay.includes(w)).length };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return { localId: null, seguro: false, candidatos: [] };
  const top = scored.filter((x) => x.score === scored[0].score).map((x) => x.l);
  return { localId: top.length === 1 ? top[0].id : null, seguro: top.length === 1 && !!brand, candidatos: top.map((l) => l.id) };
}

/**
 * Lee una lista pegada: líneas «Nombre MARCA Local» seguidas de su teléfono (o todo en la misma línea).
 * Devuelve [{ nombre, telefono, pista, localId, seguro, candidatos }].
 */
export function parseList(text, locales = []) {
  const out = [];
  let pending = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-•*·]|\d{1,2}[.)])\s+/, '').trim();
    if (!line) continue;
    const ph = line.match(PHONE_RE);
    const rest = ph ? line.replace(ph[0], '').replace(/[:\-–,]+\s*$/, '').trim() : line;
    if (ph && normPhone(ph[0])) {
      const who = rest || pending;
      if (who) out.push({ ...splitLine(who), telefono: normPhone(ph[0]) });
      pending = null;
    } else pending = rest;
  }
  return out.map((c) => ({ ...c, ...matchLocal(c.pista, locales) }));
}
