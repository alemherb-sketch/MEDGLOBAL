import { useCallback, useEffect, useMemo, useState } from 'react';
import Select from 'react-select';
import { RefreshCw, ArrowRightLeft, TrendingUp, TrendingDown, AlertTriangle, Stethoscope, ClipboardCheck } from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { hayRango, rangoAIso, rangoDePeriodo, RANGO_VACIO } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal, { camposVacios, limpiarTextos } from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { FechaCelda, FilaVacia } from '../components/Celdas';
import KardexProducto, { DetalleMovimiento, TipoMovimiento } from '../components/KardexProducto';
import { selectPortalProps, selectStyles } from './botiquinShared';

const STOCK_MINIMO = 10;
const FORM_VACIO = { medicamento_id: '', tipo_movimiento: 'INGRESO', cantidad: '', lote: '', fecha_vencimiento: '', observacion: '' };
const ETIQUETAS = {
  medicamento_id: 'Producto', tipo_movimiento: 'Tipo de movimiento', cantidad: 'Cantidad', lote: 'Lote',
  fecha_vencimiento: 'Fecha de vencimiento', observacion: 'Motivo',
};
// El almacen trae los movimientos del mes en curso al entrar: con años de
// historial, «todos» eran solo los ultimos 1000 y el resto no se veia.
const FILTROS_INICIALES = { search: '', tipo: '', origen: '', rango: rangoDePeriodo('mes') };

const ORIGENES = [
  { valor: 'atencion', etiqueta: 'Atenciones (recetas)' },
  { valor: 'inspeccion', etiqueta: 'Inspecciones (reposiciones)' },
  { valor: 'manual', etiqueta: 'Registro manual' },
];

const origenDe = (k) => {
  if (k.atencion_id) return 'atencion';
  if (k.inspeccion_id || /reposici[oó]n bot/i.test(k.observacion || '')) return 'inspeccion';
  return 'manual';
};

const etiquetaProducto = (m) => `${m.codigo ? `[${m.codigo}] ` : ''}${m.nombre} - ${m.presentacion} (stock: ${m.stock_actual})`;

const Almacen = () => {
  const permisos = usePermisos('almacen');
  const [medicamentos, setMedicamentos] = useState([]);
  const [movimientos, setMovimientos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [filtros, setFiltros] = useState(FILTROS_INICIALES);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [kardexDe, setKardexDe] = useState(null);

  const cargarMedicamentos = useCallback(() => {
    apiJson('/medicamentos/').then(data => setMedicamentos(data || [])).catch(() => setMedicamentos([]));
  }, []);

  // La fecha se filtra en el servidor: un periodo viejo no entraba en los 1000 recientes.
  const cargarMovimientos = useCallback(() => {
    setCargando(true);
    const { desde, hasta } = rangoAIso(filtros.rango);
    const params = new URLSearchParams();
    if (desde) params.set('desde', desde);
    if (hasta) params.set('hasta', hasta);
    const q = params.toString();
    apiJson(`/kardex/todos/${q ? `?${q}` : ''}`)
      .then(data => setMovimientos(data || []))
      .catch(() => setMovimientos([]))
      .finally(() => setCargando(false));
  }, [filtros.rango]);

  useEffect(() => { cargarMedicamentos(); }, [cargarMedicamentos]);
  useEffect(() => { cargarMovimientos(); }, [cargarMovimientos]);

  const cambiarFiltros = (cambios) => { setFiltros(prev => ({ ...prev, ...cambios })); setPage(0); };

  const filtrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return movimientos.filter(k => {
      const m = k.medicamento || {};
      if (q && ![m.codigo, m.nombre, m.tipo, k.observacion, k.usuario, k.lote].filter(Boolean).join(' ').toLowerCase().includes(q)) return false;
      if (filtros.tipo && k.tipo_movimiento !== filtros.tipo) return false;
      if (filtros.origen && origenDe(k) !== filtros.origen) return false;
      return true;
    });
  }, [movimientos, filtros]);

  const resumen = useMemo(() => {
    const suma = (lista) => lista.reduce((s, k) => s + (k.cantidad || 0), 0);
    const ingresos = filtrados.filter(k => k.tipo_movimiento === 'INGRESO');
    const salidas = filtrados.filter(k => k.tipo_movimiento === 'SALIDA');
    return {
      total: filtrados.length,
      ingresos: suma(ingresos),
      salidas: suma(salidas),
      porRecetas: suma(salidas.filter(k => origenDe(k) === 'atencion')),
      porReposicion: suma(salidas.filter(k => origenDe(k) === 'inspeccion')),
      stockBajo: medicamentos.filter(m => (m.stock_actual || 0) <= STOCK_MINIMO).length,
      masSalidas: contarPor(salidas, k => k.medicamento?.nombre, k => k.cantidad),
      masIngresos: contarPor(ingresos, k => k.medicamento?.nombre, k => k.cantidad),
    };
  }, [filtrados, medicamentos]);

  const pagina = paginar(filtrados, page);

  const opciones = useMemo(
    () => medicamentos.map(m => ({ value: String(m.id), label: etiquetaProducto(m) })),
    [medicamentos]
  );
  const seleccionado = form && medicamentos.find(m => String(m.id) === String(form.medicamento_id));

  const elegirProducto = (opcion) => {
    const m = medicamentos.find(x => String(x.id) === (opcion?.value || ''));
    // Lote y vencimiento salen del catalogo: casi siempre son esos, y en una
    // salida el que registra no tiene por que buscarlos.
    setForm(prev => ({
      ...prev,
      medicamento_id: opcion ? opcion.value : '',
      lote: m?.lote || prev.lote,
      fecha_vencimiento: (/^\d{4}-\d{2}-\d{2}$/.test(m?.fecha_vencimiento || '') ? m.fecha_vencimiento : prev.fecha_vencimiento),
    }));
  };

  const guardar = async () => {
    const datos = limpiarTextos({ ...form, cantidad: String(form.cantidad || '') });
    const faltan = camposVacios(datos, ETIQUETAS);
    if (faltan) { setError(faltan); return; }
    const cantidad = parseInt(datos.cantidad, 10);
    if (!Number.isInteger(cantidad) || cantidad <= 0) { setError('La cantidad debe ser un número entero mayor a cero.'); return; }
    if (datos.tipo_movimiento === 'SALIDA' && seleccionado && cantidad > (seleccionado.stock_actual || 0)) {
      setError(`Stock insuficiente: hay ${seleccionado.stock_actual || 0} unidades de «${seleccionado.nombre}».`);
      return;
    }
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch('/kardex/', { method: 'POST', body: JSON.stringify({ ...datos, cantidad }) });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      setForm(null);
      cargarMovimientos();
      cargarMedicamentos();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const hayFiltros = Boolean(filtros.search || filtros.tipo || filtros.origen || hayRango(filtros.rango));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Control de Almacén (Kardex)</h1>
          <p>Farmacia · ingresos y salidas de stock. Las recetas de atenciones y las reposiciones de inspecciones se descuentan solas.</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <button type="button" className="btn btn-primary" onClick={() => { setError(''); setForm({ ...FORM_VACIO }); }}>
              <RefreshCw size={18} /> Registrar movimiento
            </button>
          )}
        </div>
      </div>

      <ResumenLista
        id="almacen"
        titulo="Dashboard del almacén"
        items={[
          { etiqueta: 'Movimientos', valor: formatoNumero(resumen.total), icono: ArrowRightLeft },
          { etiqueta: 'Unidades ingresadas', valor: formatoNumero(resumen.ingresos), icono: TrendingUp, tono: 'exito' },
          { etiqueta: 'Unidades despachadas', valor: formatoNumero(resumen.salidas), icono: TrendingDown, tono: 'peligro' },
          { etiqueta: 'Por recetas', valor: formatoNumero(resumen.porRecetas), icono: Stethoscope, tono: 'violeta', detalle: 'Salidas por atenciones' },
          { etiqueta: 'Por reposiciones', valor: formatoNumero(resumen.porReposicion), icono: ClipboardCheck, tono: 'alerta', detalle: 'Salidas a botiquines' },
          { etiqueta: `Productos con stock ≤ ${STOCK_MINIMO}`, valor: formatoNumero(resumen.stockBajo), icono: AlertTriangle, tono: resumen.stockBajo ? 'peligro' : 'exito', detalle: 'Hoy, en todo el catálogo' },
        ]}
      >
        <TopLista titulo="Productos con más salidas" datos={resumen.masSalidas} />
        <TopLista titulo="Productos con más ingresos" datos={resumen.masIngresos} />
      </ResumenLista>

      <PanelFiltros
        total={`${formatoNumero(filtrados.length)} movimientos`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setFiltros({ ...FILTROS_INICIALES, rango: RANGO_VACIO }); setPage(0); }}
      >
        <CampoBusqueda valor={filtros.search} placeholder="Código, producto, motivo o usuario..." onChange={search => cambiarFiltros({ search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Movimiento</label>
          <select className="form-control" value={filtros.tipo} onChange={e => cambiarFiltros({ tipo: e.target.value })}>
            <option value="">Todos</option>
            <option value="INGRESO">Ingresos</option>
            <option value="SALIDA">Salidas</option>
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Origen</label>
          <select className="form-control" value={filtros.origen} onChange={e => cambiarFiltros({ origen: e.target.value })}>
            <option value="">Todos</option>
            {ORIGENES.map(o => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
          </select>
        </div>
        <FiltroFechas valor={filtros.rango} onChange={rango => cambiarFiltros({ rango })} />
      </PanelFiltros>

      <div className="glass-panel panel-tabla">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Código</th>
                <th>Producto</th>
                <th>Movimiento</th>
                <th>Detalle</th>
                <th className="col-num">Cant.</th>
                <th className="col-num">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {(cargando || pagina.filas.length === 0) && (
                <FilaVacia columnas={7} cargando={cargando} texto="No hay movimientos para los filtros elegidos." />
              )}
              {pagina.filas.map(k => {
                const m = k.medicamento || {};
                return (
                  <tr key={k.id} style={{ cursor: m.id ? 'pointer' : 'default' }} onClick={() => m.id && setKardexDe(m)} title="Ver el kardex completo de este producto">
                    <td className="col-fecha"><FechaCelda valor={k.fecha} /></td>
                    <td className="col-codigo">{m.codigo}</td>
                    <td className="col-texto">
                      {m.nombre}
                      <span className="celda-secundaria">{m.tipo || 'MEDICAMENTO'}</span>
                    </td>
                    <td><TipoMovimiento tipo={k.tipo_movimiento} /></td>
                    <td className="col-texto-largo"><DetalleMovimiento k={k} /></td>
                    <td className="col-num" style={{ fontWeight: 700, color: k.tipo_movimiento === 'INGRESO' ? '#34d399' : '#f87171' }}>
                      {k.tipo_movimiento === 'INGRESO' ? '+' : '-'}{k.cantidad}
                    </td>
                    <td className="col-num" style={{ fontWeight: 700 }}>{k.saldo}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtrados.length} unidad="movimientos" />
      </div>

      {form && (
        <FormModal
          titulo="Registrar movimiento de kardex"
          subtitulo="Ingresos por compra o ajuste, y salidas manuales. Las recetas y reposiciones no se registran aquí."
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          textoGuardar="Registrar movimiento"
        >
          <div className="form-group">
            <label className="form-label">Producto</label>
            <Select
              {...selectPortalProps}
              styles={selectStyles}
              required
              options={opciones}
              value={opciones.find(o => o.value === String(form.medicamento_id)) || null}
              onChange={elegirProducto}
              isClearable
              placeholder="Busque por código o nombre..."
              noOptionsMessage={() => 'Sin resultados'}
            />
            {seleccionado && (
              <span className="form-ayuda">
                Stock actual: <strong>{seleccionado.stock_actual}</strong>
                {form.tipo_movimiento === 'SALIDA' && ` · máximo a retirar: ${seleccionado.stock_actual}`}
              </span>
            )}
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Tipo de movimiento</label>
              <select required className="form-control" value={form.tipo_movimiento} onChange={e => setForm({ ...form, tipo_movimiento: e.target.value })}>
                <option value="INGRESO">Ingreso (+)</option>
                <option value="SALIDA">Salida (-)</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Cantidad</label>
              <input
                required
                type="number"
                min="1"
                step="1"
                max={form.tipo_movimiento === 'SALIDA' && seleccionado ? Math.max(1, seleccionado.stock_actual || 0) : undefined}
                className="form-control"
                value={form.cantidad}
                onChange={e => setForm({ ...form, cantidad: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Lote</label>
              <input required maxLength={50} className="form-control" value={form.lote} onChange={e => setForm({ ...form, lote: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Fecha de vencimiento</label>
              <input required type="date" className="form-control" value={form.fecha_vencimiento} onChange={e => setForm({ ...form, fecha_vencimiento: e.target.value })} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Motivo / observación</label>
              <input
                required
                maxLength={200}
                className="form-control"
                placeholder="Ej.: Compra factura F001-123, ajuste por inventario físico, merma..."
                value={form.observacion}
                onChange={e => setForm({ ...form, observacion: e.target.value })}
              />
            </div>
          </div>
        </FormModal>
      )}

      {kardexDe && <KardexProducto medicamento={kardexDe} onCerrar={() => setKardexDe(null)} />}
    </div>
  );
};

export default Almacen;
