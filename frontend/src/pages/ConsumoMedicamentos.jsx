import { useCallback, useEffect, useMemo, useState } from 'react';
import Select from 'react-select';
import { Download, Printer, Pill, Package, CalendarDays, Coins, Receipt } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiJson } from '../api';
import { hayRango, rangoDePeriodo, textoRango } from '../fecha';
import ResumenLista, { formatoNumero, formatoSoles, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros } from '../components/Filtros';
import { selectPortalProps, selectStyles } from './botiquinShared';

/** «2026-07-31» → «31/07»: con muchos dias en el rango el encabezado completo
 *  hace que la tabla no quepa a lo ancho. */
const fechaCorta = (iso) => {
  const partes = String(iso || '').split('-');
  return partes.length === 3 ? `${partes[2]}/${partes[1]}` : iso;
};

const REPORTE_VACIO = { rango_fechas: [], medicamentos: [], totales: { sub_total: 0, igv: 0, total: 0 } };
// Se abre con el mes en curso ya calculado, en vez de una tabla vacia que
// pedia apretar «Buscar».
const filtrosIniciales = () => ({ search: '', empresa_id: '', obra: '', rango: rangoDePeriodo('mes') });

const ConsumoMedicamentos = () => {
  const [empresas, setEmpresas] = useState([]);
  const [obras, setObras] = useState([]);
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const [reporte, setReporte] = useState(REPORTE_VACIO);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiJson('/empresas/').then(setEmpresas).catch(() => setEmpresas([]));
    apiJson('/obras/').then(data => setObras(Array.isArray(data) ? data : [])).catch(() => setObras([]));
  }, []);

  const empresaOptions = useMemo(
    () => empresas.map(e => ({ value: String(e.id), label: `${e.nombre}${e.ruc ? ` (${e.ruc})` : ''}` })),
    [empresas]
  );

  // El reporte del servidor filtra por dia AAAA-MM-DD: se le pasa el rango tal cual.
  const consultar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filtros.empresa_id) params.append('empresa_id', filtros.empresa_id);
      if (filtros.obra) params.append('obra', filtros.obra);
      if (filtros.rango.desde) params.append('fecha_inicio', filtros.rango.desde);
      if (filtros.rango.hasta) params.append('fecha_fin', filtros.rango.hasta);
      setReporte(await apiJson(`/reportes/consumo-medicamentos?${params.toString()}`) || REPORTE_VACIO);
    } catch (err) {
      setError(err.message);
      setReporte(REPORTE_VACIO);
    } finally {
      setCargando(false);
    }
  }, [filtros.empresa_id, filtros.obra, filtros.rango]);

  useEffect(() => { consultar(); }, [consultar]);

  const medicamentosFiltrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    if (!q) return reporte.medicamentos;
    return reporte.medicamentos.filter(m => `${m.codigo || ''} ${m.nombre || ''} ${m.presentacion || ''}`.toLowerCase().includes(q));
  }, [reporte.medicamentos, filtros.search]);

  const resumen = useMemo(() => {
    const unidades = reporte.medicamentos.reduce((s, m) => s + (m.sub_total_cantidad || 0), 0);
    const porUnidades = reporte.medicamentos.map(m => ({ nombre: m.nombre, valor: m.sub_total_cantidad || 0 })).sort((a, b) => b.valor - a.valor);
    const porGasto = reporte.medicamentos.map(m => ({ nombre: m.nombre, valor: m.total_soles || 0 })).sort((a, b) => b.valor - a.valor);
    return { unidades, productos: reporte.medicamentos.length, dias: reporte.rango_fechas.length, porUnidades, porGasto };
  }, [reporte]);

  const empresaNombre = empresas.find(e => String(e.id) === filtros.empresa_id)?.nombre || 'Todas las empresas';
  const obraNombre = filtros.obra || 'Todas las obras';

  const exportarExcel = () => {
    if (!reporte.medicamentos.length) return;
    const aoa = [
      ['Reporte de Consumo de Medicamentos'],
      ['Empresa: ' + empresaNombre],
      ['Obra: ' + obraNombre],
      ['Fechas: ' + textoRango(filtros.rango)],
      [],
      ['Código', 'Medicamento', 'Presentación', ...reporte.rango_fechas, 'Sub Total (Cant)', 'Precio UND', 'Total (Soles)'],
    ];
    reporte.medicamentos.forEach(med => {
      aoa.push([
        med.codigo, med.nombre, med.presentacion,
        ...reporte.rango_fechas.map(f => med.consumos[f] || 0),
        med.sub_total_cantidad, med.precio_und, med.total_soles,
      ]);
    });
    aoa.push([]);
    const fila = (etiqueta, valor) => {
      const r = new Array(3 + reporte.rango_fechas.length + 3).fill('');
      r[3 + reporte.rango_fechas.length + 1] = etiqueta;
      r[3 + reporte.rango_fechas.length + 2] = valor;
      return r;
    };
    aoa.push(fila('SUB TOTAL', reporte.totales.sub_total), fila('IGV (18%)', reporte.totales.igv), fila('TOTAL GENERAL', reporte.totales.total));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(aoa), 'Consumo Medicamentos');
    XLSX.writeFile(libro, 'Reporte_Consumo_Medicamentos.xlsx');
  };

  const hayFiltros = Boolean(filtros.search || filtros.empresa_id || filtros.obra || hayRango(filtros.rango));

  return (
    <div className="consumo-page">
      <div className="page-header no-print">
        <div>
          <h1>Consumo de Medicamentos</h1>
          <p>Farmacia · lo dispensado en atenciones por empresa y obra, con su costo</p>
        </div>
        <div className="page-header-acciones">
          <button type="button" className="btn btn-secondary" onClick={exportarExcel} disabled={!reporte.medicamentos.length}>
            <Download size={18} /> Exportar Excel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={!reporte.medicamentos.length}>
            <Printer size={18} /> Imprimir
          </button>
        </div>
      </div>

      <ResumenLista
        id="consumo"
        titulo="Dashboard de consumo"
        items={[
          { etiqueta: 'Productos consumidos', valor: formatoNumero(resumen.productos), icono: Pill },
          { etiqueta: 'Unidades dispensadas', valor: formatoNumero(resumen.unidades), icono: Package, tono: 'violeta' },
          { etiqueta: 'Días con consumo', valor: formatoNumero(resumen.dias), icono: CalendarDays, tono: 'neutro' },
          { etiqueta: 'Sub total', valor: formatoSoles(reporte.totales.sub_total), icono: Receipt, tono: 'neutro' },
          { etiqueta: 'IGV (18%)', valor: formatoSoles(reporte.totales.igv), icono: Receipt, tono: 'alerta' },
          { etiqueta: 'Total general', valor: formatoSoles(reporte.totales.total), icono: Coins, tono: 'exito' },
        ]}
      >
        <TopLista titulo="Más dispensados (unidades)" datos={resumen.porUnidades} />
        <TopLista titulo="Mayor gasto (S/)" datos={resumen.porGasto} formato={formatoSoles} />
      </ResumenLista>

      <PanelFiltros
        titulo="Filtros del reporte"
        total={cargando ? 'Calculando…' : `${formatoNumero(medicamentosFiltrados.length)} productos`}
        hayFiltros={hayFiltros}
        onLimpiar={() => setFiltros(filtrosIniciales())}
      >
        <CampoBusqueda valor={filtros.search} placeholder="Código o medicamento..." onChange={search => setFiltros({ ...filtros, search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Empresa</label>
          <Select
            styles={selectStyles}
            {...selectPortalProps}
            options={empresaOptions}
            isClearable
            placeholder="Todas..."
            value={empresaOptions.find(o => o.value === filtros.empresa_id) || null}
            onChange={opt => setFiltros({ ...filtros, empresa_id: opt ? opt.value : '' })}
            noOptionsMessage={() => 'Sin resultados'}
          />
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Obra</label>
          <select className="form-control" value={filtros.obra} onChange={e => setFiltros({ ...filtros, obra: e.target.value })}>
            <option value="">Todas</option>
            {obras.map(o => <option key={o.id} value={o.nombre}>{o.nombre}</option>)}
          </select>
        </div>
        <FiltroFechas etiqueta="Fecha de atención" valor={filtros.rango} onChange={rango => setFiltros({ ...filtros, rango })} />
      </PanelFiltros>

      {error && <div className="alerta-error no-print" role="alert">{error}</div>}

      <div className="glass-panel panel-tabla print-full-width">
        <div className="print-only" style={{ display: 'none', padding: 20, borderBottom: '2px solid #000' }}>
          <h2 style={{ color: '#000', margin: '0 0 12px' }}>Reporte de Consumo de Medicamentos</h2>
          <div style={{ display: 'flex', gap: 40, color: '#000', marginBottom: 8, flexWrap: 'wrap' }}>
            <div><strong>Empresa:</strong> {empresaNombre}</div>
            <div><strong>Obra:</strong> {obraNombre}</div>
            <div><strong>Rango de fechas:</strong> {textoRango(filtros.rango)}</div>
          </div>
          <div style={{ display: 'flex', gap: 40, color: '#000', flexWrap: 'wrap' }}>
            <div><strong>Sub total:</strong> S/ {reporte.totales.sub_total.toFixed(2)}</div>
            <div><strong>IGV (18%):</strong> S/ {reporte.totales.igv.toFixed(2)}</div>
            <div><strong>Total general:</strong> S/ {reporte.totales.total.toFixed(2)}</div>
          </div>
        </div>
        {medicamentosFiltrados.length > 0 ? (
          <div className="table-container">
            <table className="table tabla-matriz">
              <thead>
                <tr>
                  <th className="col-fija">Medicamento</th>
                  <th>Presentación</th>
                  {reporte.rango_fechas.map(f => <th key={f} className="col-centro" title={f}>{fechaCorta(f)}</th>)}
                  <th className="col-num">Sub total (cant)</th>
                  <th className="col-num">Precio und</th>
                  <th className="col-num">Total (S/)</th>
                </tr>
              </thead>
              <tbody>
                {medicamentosFiltrados.map(med => (
                  <tr key={med.id}>
                    <td className="col-fija">
                      <span style={{ fontWeight: 600 }}>{med.nombre}</span>
                      <span className="celda-secundaria">{med.codigo}</span>
                    </td>
                    <td className="nowrap">{med.presentacion}</td>
                    {reporte.rango_fechas.map(f => (
                      <td key={f} className="col-centro" style={{ color: med.consumos[f] ? '#fff' : 'var(--text-muted)' }}>
                        {med.consumos[f] || 0}
                      </td>
                    ))}
                    <td className="col-num" style={{ fontWeight: 700 }}>{med.sub_total_cantidad}</td>
                    <td className="col-num">{med.precio_und.toFixed(2)}</td>
                    <td className="col-num" style={{ fontWeight: 700, color: 'var(--primary-color)' }}>{med.total_soles.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={reporte.rango_fechas.length + 4} className="col-num" style={{ fontWeight: 600 }}>Sub total</td>
                  <td className="col-num">{reporte.totales.sub_total.toFixed(2)}</td>
                </tr>
                <tr>
                  <td colSpan={reporte.rango_fechas.length + 4} className="col-num" style={{ fontWeight: 600 }}>IGV (18%)</td>
                  <td className="col-num">{reporte.totales.igv.toFixed(2)}</td>
                </tr>
                <tr>
                  <td colSpan={reporte.rango_fechas.length + 4} className="col-num" style={{ fontWeight: 700 }}>Total general</td>
                  <td className="col-num" style={{ fontWeight: 700 }}>{reporte.totales.total.toFixed(2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <div className="vacio" style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
            {cargando ? 'Calculando el reporte…' : (reporte.medicamentos.length ? 'Sin coincidencias para la búsqueda.' : 'No hubo consumo de medicamentos en el periodo elegido.')}
          </div>
        )}
      </div>

      <style>{`
        @media print {
          .consumo-page .no-print { display: none !important; }
          .consumo-page .print-only { display: block !important; }
          .consumo-page .panel-tabla { border: none !important; box-shadow: none !important; background: transparent !important; }
          .consumo-page .table th { background: #f1f5f9 !important; color: #000 !important; border: 1px solid #ddd !important; position: static !important; }
          .consumo-page .table td { color: #000 !important; border: 1px solid #ddd !important; background: #fff !important; position: static !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </div>
  );
};

export default ConsumoMedicamentos;
