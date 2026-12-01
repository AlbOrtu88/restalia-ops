// Lector de informes de visita pegados como texto. Texto de ejemplo inventado (los informes reales son privados).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInforme, fechaISO, estadoDe } from '../../js/core/informe-parser.js';

const EJEMPLO = `★ LOCAL DE EJEMPLO (CIUDAD)
Fecha de visita: 05/03/2026
RESUMEN DE LA VISITA
FORTALEZAS
• Servicio rápido.
• Producto correcto: pan caliente y jarras
heladas en formato homologado.
MEJORAS DETECTADAS
• Jarras de formato antiguo
• pendientes de sustitución.
ACCIONES PRIORITARIAS
• Sustituir las jarras.

• Reforzar la venta sugerida.
CONCLUSIÓN
• Buen local con margen de mejora
en imagen.
CORRECCIONES / SEGUIMIENTO
• Retiradas las cajas de sala.- CORREGIDO
• — PENDIENTE recibir material nuevo.
• Sala en uso normal.
EVIDENCIAS FOTOGRÁFICAS
UDO / INFORME DE VISITAS`;

test('lee todas las secciones y une las líneas partidas', () => {
  const r = parseInforme(EJEMPLO);
  assert.equal(r.titulo, 'LOCAL DE EJEMPLO (CIUDAD)');
  assert.equal(r.destacado, true);
  assert.equal(r.fecha, '2026-03-05');
  assert.deepEqual(r.fortalezas, ['Servicio rápido.', 'Producto correcto: pan caliente y jarras heladas en formato homologado.']);
  assert.deepEqual(r.mejoras, ['Jarras de formato antiguo pendientes de sustitución.']);
  assert.deepEqual(r.acciones, ['Sustituir las jarras.', 'Reforzar la venta sugerida.']);
  assert.equal(r.conclusion, 'Buen local con margen de mejora en imagen.');
  assert.deepEqual(r.seguimiento, [
    { texto: 'Retiradas las cajas de sala', estado: 'Corregido' },
    { texto: 'Recibir material nuevo.', estado: 'Pendiente' },
    { texto: 'Sala en uso normal.', estado: null },
  ]);
});

test('«Sin información de correcciones» deja el seguimiento vacío', () => {
  const r = parseInforme('X\nFecha de visita: 1/2/2026\nFORTALEZAS\n• Bien\nCORRECCIONES / SEGUIMIENTO\n• Sin información de correcciones registrada.');
  assert.deepEqual(r.seguimiento, []);
});

test('sin fecha o sin secciones avisa en español', () => {
  assert.throws(() => parseInforme('Hola\nFORTALEZAS\n• Bien'), /Fecha de visita/);
  assert.throws(() => parseInforme('Hola\nFecha de visita: 01/02/2026'), /secciones/);
});

test('fechas y estados', () => {
  assert.equal(fechaISO('31/02/2026'), null);
  assert.equal(fechaISO('9/1/26'), '2026-01-09');
  assert.equal(estadoDe('Hecho - CORREGIDO').estado, 'Corregido');
});
