/** Informes imprimibles de Inspección (ventana aparte, lista para «Guardar como PDF»). */
import { API_URL } from '../config';
import { parseFechaUtc } from '../fecha';

const ESTADO_LABEL = {
  BUENO: 'Bueno', REGULAR: 'Regular', MALO: 'Malo',
  CONFORME: 'Conforme', VENCIDO: 'Vencido', FALTANTE: 'Faltante', DETERIORADO: 'Deteriorado',
};

const escHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

export const assetUrl = (path) => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path) || path.startsWith('blob:') || path.startsWith('data:')) return path;
  return `${API_URL || ''}${path}`;
};

/** URL absoluta: la ventana de impresion no comparte el origen relativo del API. */
const absUrl = (path) => {
  const u = assetUrl(path);
  if (!u) return '';
  if (/^https?:\/\//i.test(u) || u.startsWith('blob:') || u.startsWith('data:')) return u;
  const origen = (API_URL && /^https?:\/\//i.test(API_URL)) ? API_URL.replace(/\/$/, '') : window.location.origin;
  return `${origen}${u.startsWith('/') ? u : `/${u}`}`;
};

export const listarImagenes = (imagenes) => {
  let lista = imagenes;
  if (typeof lista === 'string') {
    try { lista = JSON.parse(lista); } catch { lista = []; }
  }
  return Array.isArray(lista) ? lista.filter(Boolean) : [];
};

const fechaHora = (valor) => {
  const fecha = parseFechaUtc(valor);
  return fecha ? fecha.toLocaleString('es-PE') : '—';
};

export const etiquetaBotiquinCorta = (bot) => (bot
  ? `${bot.codigo ? `${bot.codigo} · ` : ''}${bot.tipo_botiquin?.nombre || bot.tipo_equipo || ''}${bot.ubicacion ? ` · ${bot.ubicacion}` : ''}`
  : '—');

const nombreResponsable = (ins) => (ins.responsable
  ? `${ins.responsable.nombre || ''} ${ins.responsable.apellidos || ''}`.trim()
  : '—');

const ESPERAR_IMAGENES = `
  <script>
    function listoParaImprimir() {
      var imgs = Array.prototype.slice.call(document.images || []);
      if (!imgs.length) { setTimeout(function(){ window.print(); }, 200); return; }
      var pendientes = imgs.length;
      var listo = function() { pendientes -= 1; if (pendientes <= 0) setTimeout(function(){ window.print(); }, 150); };
      imgs.forEach(function(img) { if (img.complete) return listo(); img.onload = listo; img.onerror = listo; });
      setTimeout(function(){ window.print(); }, 5000);
    }
    window.onload = listoParaImprimir;
  </script>`;

function abrirVentana(html) {
  const w = window.open('', '_blank');
  if (!w) {
    alert('Permita ventanas emergentes para generar el PDF.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

const ESTILOS_BASE = `
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Tahoma, sans-serif; color: #0f172a; margin: 28px; font-size: 13px; }
  h1 { margin: 0 0 4px; font-size: 20px; color: #0c4a6e; }
  h3 { margin: 18px 0 8px; font-size: 14px; color: #0f172a; }
  .sub { color: #64748b; margin-bottom: 18px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; margin-bottom: 18px; }
  .meta div { border-bottom: 1px solid #e2e8f0; padding: 6px 0; }
  .meta strong { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 9px; vertical-align: top; }
  th { background: #0ea5e9; color: #fff; text-align: left; }
  .muted { color: #94a3b8; font-size: 12px; }
  .footer { margin-top: 26px; font-size: 11px; color: #94a3b8; }
  @media print {
    body { margin: 12mm; }
    .no-print { display: none !important; }
    th, .kpi, img { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    tr { page-break-inside: avoid; }
  }`;

const BOTON_IMPRIMIR = `
  <div class="no-print" style="margin-bottom:16px">
    <button onclick="window.print()" style="padding:8px 16px;background:#0ea5e9;color:#fff;border:0;border-radius:6px;cursor:pointer;font-weight:600">
      Imprimir / Guardar PDF
    </button>
  </div>`;

/** Informe de una inspeccion, con espacio para la firma del responsable. */
export function imprimirInspeccion(ins) {
  const bot = ins.botiquin;
  const responsable = nombreResponsable(ins);
  const filas = (ins.insumos || []).map(i => `
    <tr>
      <td>${escHtml(i.medicamento?.nombre || i.medicamento_id)}</td>
      <td style="text-align:center">${escHtml(i.cantidad)}</td>
      <td style="text-align:center">${escHtml(ESTADO_LABEL[i.estado] || i.estado || '—')}</td>
      <td style="text-align:center">${i.cantidad_repuesta ? escHtml(i.cantidad_repuesta) : (i.reposicion === 'SI' ? 'Sí' : '—')}</td>
    </tr>`).join('') || '<tr><td colspan="4" style="text-align:center">Sin insumos</td></tr>';
  const imagenes = listarImagenes(ins.imagenes);
  const imgsHtml = imagenes.length
    ? imagenes.map(u => `<figure class="img-card"><img src="${escHtml(absUrl(u))}" alt="Evidencia" /></figure>`).join('')
    : '<p class="muted">Sin imágenes adjuntas en esta inspección.</p>';

  abrirVentana(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>
    <title>Informe de Inspección ${escHtml(ins.codigo || '')}</title>
    <style>${ESTILOS_BASE}
      .obs { margin-top: 16px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; }
      .imgs { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 10px; }
      .img-card { margin: 0; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; }
      .img-card img { display: block; width: 220px; height: 160px; object-fit: cover; }
      .firma-wrap { margin-top: 36px; display: flex; justify-content: flex-end; page-break-inside: avoid; }
      .firma-box { width: 280px; text-align: center; }
      .firma-line { height: 70px; border-bottom: 1.5px solid #0f172a; margin-bottom: 8px; }
      .firma-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 4px; }
      .firma-name { font-weight: 600; font-size: 13px; }
    </style></head><body>
    ${BOTON_IMPRIMIR}
    <h1>MEDGLOBAL — Informe de Inspección de Botiquín</h1>
    <p class="sub">Documento generado el ${escHtml(new Date().toLocaleString('es-PE'))}</p>
    <div class="meta">
      <div><strong>ID inspección</strong>${escHtml(ins.codigo || '—')}</div>
      <div><strong>Fecha de inspección</strong>${escHtml(fechaHora(ins.fecha))}</div>
      <div><strong>Responsable</strong>${escHtml(responsable)}</div>
      <div><strong>Botiquín</strong>${escHtml(etiquetaBotiquinCorta(bot))}</div>
      <div><strong>Empresa</strong>${escHtml(bot?.empresa?.nombre || '—')}</div>
      <div><strong>Área</strong>${escHtml(bot?.area || '—')}</div>
      <div><strong>Ubicación</strong>${escHtml(bot?.ubicacion || '—')}</div>
    </div>
    <h3>Lista de insumos</h3>
    <table>
      <thead><tr><th>Insumo</th><th style="width:70px">Cant.</th><th style="width:110px">Estado</th><th style="width:110px">Repuesto</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>
    <div class="obs"><strong>Observaciones:</strong><br/>${escHtml(ins.observaciones || '—')}</div>
    <h3>Imagen / evidencias adjuntas</h3>
    <div class="imgs">${imgsHtml}</div>
    <div class="firma-wrap"><div class="firma-box">
      <div class="firma-label">Firma del responsable</div>
      <div class="firma-line"></div>
      <div class="firma-name">${escHtml(responsable)}</div>
    </div></div>
    <p class="footer">MEDGLOBAL · Sistema de gestión médica · ${escHtml(ins.codigo || 'Inspección')}</p>
    ${ESPERAR_IMAGENES}
    </body></html>`);
}

/** Listado de inspecciones segun los filtros del historial, con sus cifras. */
export function imprimirReporteGeneral(inspecciones, { periodo, empresa, busqueda }) {
  if (!inspecciones.length) {
    alert('No hay inspecciones para los filtros aplicados.');
    return;
  }
  let insumos = 0;
  let noConformes = 0;
  let repuestas = 0;
  inspecciones.forEach(ins => (ins.insumos || []).forEach(i => {
    insumos += 1;
    if (!['CONFORME', 'BUENO'].includes((i.estado || '').toUpperCase())) noConformes += 1;
    repuestas += i.cantidad_repuesta || 0;
  }));
  const botiquines = new Set(inspecciones.map(i => i.botiquin_id).filter(Boolean)).size;

  const filas = inspecciones.map((ins, idx) => {
    const lista = ins.insumos || [];
    const fotos = listarImagenes(ins.imagenes);
    return `<tr>
      <td>${escHtml(ins.codigo || String(idx + 1))}</td>
      <td>${escHtml(fechaHora(ins.fecha))}</td>
      <td>${escHtml(etiquetaBotiquinCorta(ins.botiquin))}</td>
      <td>${escHtml(ins.botiquin?.area || '—')}</td>
      <td>${escHtml(ins.botiquin?.empresa?.nombre || '—')}</td>
      <td>${escHtml(nombreResponsable(ins))}</td>
      <td style="text-align:center">${lista.length}</td>
      <td style="text-align:center">${lista.filter(i => !['CONFORME', 'BUENO'].includes((i.estado || '').toUpperCase())).length}</td>
      <td style="text-align:center">${lista.reduce((s, i) => s + (i.cantidad_repuesta || 0), 0)}</td>
      <td>${escHtml(ins.observaciones || '—')}</td>
      <td class="evid">${fotos.length ? fotos.map(u => `<img src="${escHtml(absUrl(u))}" alt="Evidencia" />`).join('') : '<span class="muted">Sin foto</span>'}</td>
    </tr>`;
  }).join('');

  abrirVentana(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>
    <title>Reporte General de Inspección</title>
    <style>${ESTILOS_BASE}
      body { font-size: 12px; margin: 24px; }
      .meta { grid-template-columns: 1fr 1fr 1fr; }
      .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin: 12px 0 18px; }
      .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
      .kpi span { display: block; font-size: 10px; color: #64748b; text-transform: uppercase; }
      .kpi strong { display: block; font-size: 20px; margin-top: 4px; color: #0c4a6e; }
      .kpi.warn strong { color: #b91c1c; }
      th { font-size: 11px; }
      .evid { width: 140px; }
      .evid img { width: 88px; height: 66px; object-fit: cover; border: 1px solid #cbd5e1; border-radius: 4px; margin: 2px; }
    </style></head><body>
    ${BOTON_IMPRIMIR}
    <h1>MEDGLOBAL — Reporte General de Inspección</h1>
    <p class="sub">Documento generado el ${escHtml(new Date().toLocaleString('es-PE'))}</p>
    <div class="meta">
      <div><strong>Periodo</strong>${escHtml(periodo)}</div>
      <div><strong>Empresa</strong>${escHtml(empresa)}</div>
      <div><strong>Búsqueda</strong>${escHtml(busqueda || '—')}</div>
    </div>
    <div class="kpis">
      <div class="kpi"><span>Inspecciones</span><strong>${inspecciones.length}</strong></div>
      <div class="kpi"><span>Botiquines</span><strong>${botiquines}</strong></div>
      <div class="kpi"><span>Insumos revisados</span><strong>${insumos}</strong></div>
      <div class="kpi warn"><span>No conformes</span><strong>${noConformes}</strong></div>
      <div class="kpi"><span>Unidades repuestas</span><strong>${repuestas}</strong></div>
    </div>
    <table>
      <thead><tr>
        <th>ID</th><th>Fecha</th><th>Botiquín</th><th>Área</th><th>Empresa</th><th>Responsable</th>
        <th>Ítems</th><th>No conf.</th><th>Repuesto</th><th>Observaciones</th><th>Evidencia</th>
      </tr></thead>
      <tbody>${filas}</tbody>
    </table>
    <p class="footer">MEDGLOBAL · Sistema de gestión médica · Reporte general según filtros aplicados</p>
    ${ESPERAR_IMAGENES}
    </body></html>`);
}
