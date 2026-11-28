import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Trash2, Edit2, ClipboardList, FileSpreadsheet, Pill, PackageX, AlertTriangle, CalendarX, Hourglass, Coins,
} from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, hayRango, RANGO_VACIO, ymdDeFecha } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal, { camposVacios, limpiarTextos } from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, formatoSoles, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { FilaVacia, fechaSimple } from '../components/Celdas';
import KardexProducto from '../components/KardexProducto';

const TIPOS = ['MEDICAMENTO', 'INSUMO', 'OTROS'];
const PRESENTACIONES = ['AMPOLLA', 'CAJA', 'FRASCO', 'ROLLO', 'SOBRE', 'TABLETA', 'TUBO', 'UNIDAD'];
// Mismo umbral que el resaltado en rojo de la columna Stock.
const STOCK_MINIMO = 10;
const DIAS_POR_VENCER = 90;

const FORM_VACIO = {
  id: null, codigo: '', nombre: '', presentacion: '', descripcion: '', tipo: 'MEDICAMENTO',
  lote: '', fecha_vencimiento: '', costo_unitario: '',
};
const ETIQUETAS = {
  nombre: 'Nombre', presentacion: 'Presentación', tipo: 'Tipo', lote: 'Lote',
  fecha_vencimiento: 'Fecha de vencimiento', costo_unitario: 'Costo unitario', descripcion: 'Descripción',
};

const CAMPOS_FECHA = [
  { valor: 'fecha_vencimiento', etiqueta: 'Fecha de vencimiento' },
  { valor: 'created_at', etiqueta: 'Fecha de registro' },
];
const FILTROS_VACIOS = { search: '', tipo: '', stock: '', vencimiento: '', rango: RANGO_VACIO, campoFecha: 'fecha_vencimiento' };

const hoyYmd = () => ymdDeFecha(new Date());
const enDias = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return ymdDeFecha(d); };

/** 'AAAA-MM-DD' o '' (los Excel traen a veces texto suelto en el vencimiento). */
const vencimientoYmd = (m) => (/^\d{4}-\d{2}-\d{2}$/.test(m.fecha_vencimiento || '') ? m.fecha_vencimiento : '');

function estadoVencimiento(m, hoy, limite) {
  const v = vencimientoYmd(m);
  if (!v) return 'sin_fecha';
  if (v < hoy) return 'vencido';
  if (v <= limite) return 'por_vencer';
  return 'vigente';
}

const Medicamentos = () => {
  const permisos = usePermisos('medicamentos');
  const [medicamentos, setMedicamentos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [kardexDe, setKardexDe] = useState(null);
  const [importando, setImportando] = useState(false);
  const fileInputRef = useRef(null);

  const cargar = useCallback(() => {
    setCargando(true);
    apiJson('/medicamentos/')
      .then(data => setMedicamentos(data || []))
      .catch(() => setMedicamentos([]))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiarFiltros = (cambios) => { setFiltros(prev => ({ ...prev, ...cambios })); setPage(0); };

  const hoy = hoyYmd();
  const limiteVencer = enDias(DIAS_POR_VENCER);

  const filtrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return medicamentos.filter(m => {
      if (q && !`${m.codigo || ''} ${m.nombre} ${m.presentacion} ${m.tipo || ''} ${m.lote || ''}`.toLowerCase().includes(q)) return false;
      if (filtros.tipo && (m.tipo || 'MEDICAMENTO') !== filtros.tipo) return false;
      const stock = m.stock_actual || 0;
      if (filtros.stock === 'sin' && stock > 0) return false;
      if (filtros.stock === 'bajo' && (stock === 0 || stock > STOCK_MINIMO)) return false;
      if (filtros.stock === 'normal' && stock <= STOCK_MINIMO) return false;
      if (filtros.vencimiento && estadoVencimiento(m, hoy, limiteVencer) !== filtros.vencimiento) return false;
      return enRango(filtros.campoFecha === 'fecha_vencimiento' ? vencimientoYmd(m) : m.created_at, filtros.rango);
    });
  }, [medicamentos, filtros, hoy, limiteVencer]);

  const resumen = useMemo(() => ({
    total: filtrados.length,
    sinStock: filtrados.filter(m => (m.stock_actual || 0) === 0).length,
    stockBajo: filtrados.filter(m => (m.stock_actual || 0) > 0 && (m.stock_actual || 0) <= STOCK_MINIMO).length,
    vencidos: filtrados.filter(m => estadoVencimiento(m, hoy, limiteVencer) === 'vencido').length,
    porVencer: filtrados.filter(m => estadoVencimiento(m, hoy, limiteVencer) === 'por_vencer').length,
    valor: filtrados.reduce((s, m) => s + (m.stock_actual || 0) * (m.costo_unitario || 0), 0),
    porTipo: contarPor(filtrados, m => m.tipo || 'MEDICAMENTO'),
    masValor: filtrados
      .map(m => ({ nombre: m.nombre, valor: (m.stock_actual || 0) * (m.costo_unitario || 0) }))
      .filter(x => x.valor > 0)
      .sort((a, b) => b.valor - a.valor),
  }), [filtrados, hoy, limiteVencer]);

  const pagina = paginar(filtrados, page);

  const abrir = (m = null) => {
    setError('');
    setForm(m ? {
      id: m.id, codigo: m.codigo || '', nombre: m.nombre || '', presentacion: m.presentacion || '',
      descripcion: m.descripcion || '', tipo: m.tipo || 'MEDICAMENTO', lote: m.lote || '',
      fecha_vencimiento: vencimientoYmd(m), costo_unitario: m.costo_unitario ?? '',
    } : { ...FORM_VACIO });
  };

  const guardar = async () => {
    const datos = limpiarTextos({ ...form, costo_unitario: String(form.costo_unitario ?? '') });
    const faltan = camposVacios(datos, ETIQUETAS);
    if (faltan) { setError(faltan); return; }
    const costo = Number(datos.costo_unitario);
    if (Number.isNaN(costo) || costo < 0) { setError('El costo unitario debe ser un número mayor o igual a cero.'); return; }
    const { id, ...cuerpo } = datos;
    cuerpo.costo_unitario = costo;
    // El codigo lo asigna el servidor (MED-0001) al crear; al editar se conserva.
    if (!id) delete cuerpo.codigo;
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(id ? `/medicamentos/${id}` : '/medicamentos/', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(cuerpo),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      setForm(null);
      cargar();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async (m) => {
    if (!window.confirm(`¿Eliminar «${m.nombre}» del catálogo?`)) return;
    const res = await apiFetch(`/medicamentos/${m.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const importar = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setImportando(true);
    const datos = new FormData();
    datos.append('file', file);
    try {
      const res = await apiFetch('/medicamentos/importar/', { method: 'POST', body: datos });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      alert((await res.json()).message || 'Importación completada');
      cargar();
    } catch (err) {
      alert('Error en la importación: ' + err.message);
    } finally {
      setImportando(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const hayFiltros = Boolean(filtros.search || filtros.tipo || filtros.stock || filtros.vencimiento || hayRango(filtros.rango));
  const set = (campo) => (e) => setForm({ ...form, [campo]: e.target.value });
  const presentaciones = form && form.presentacion && !PRESENTACIONES.includes(form.presentacion)
    ? [...PRESENTACIONES, form.presentacion] : PRESENTACIONES;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Catálogo de Medicamentos</h1>
          <p>Farmacia · productos, insumos, lotes y stock disponible</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <>
              <input type="file" accept=".xlsx, .xls" style={{ display: 'none' }} ref={fileInputRef} onChange={importar} />
              <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={importando}>
                <FileSpreadsheet size={18} /> {importando ? 'Importando…' : 'Importar Excel'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => abrir()}>
                <Plus size={18} /> Nuevo producto
              </button>
            </>
          )}
        </div>
      </div>

      <ResumenLista
        id="medicamentos"
        titulo="Dashboard del catálogo"
        items={[
          { etiqueta: 'Productos', valor: formatoNumero(resumen.total), icono: Pill },
          {
            etiqueta: 'Sin stock', valor: formatoNumero(resumen.sinStock), icono: PackageX,
            tono: resumen.sinStock ? 'peligro' : 'exito', onClick: () => cambiarFiltros({ stock: 'sin' }),
          },
          {
            etiqueta: `Stock bajo (≤ ${STOCK_MINIMO})`, valor: formatoNumero(resumen.stockBajo), icono: AlertTriangle,
            tono: resumen.stockBajo ? 'alerta' : 'exito', onClick: () => cambiarFiltros({ stock: 'bajo' }),
          },
          {
            etiqueta: 'Vencidos', valor: formatoNumero(resumen.vencidos), icono: CalendarX,
            tono: resumen.vencidos ? 'peligro' : 'exito', onClick: () => cambiarFiltros({ vencimiento: 'vencido' }),
          },
          {
            etiqueta: `Vencen en ${DIAS_POR_VENCER} días`, valor: formatoNumero(resumen.porVencer), icono: Hourglass,
            tono: resumen.porVencer ? 'alerta' : 'exito', onClick: () => cambiarFiltros({ vencimiento: 'por_vencer' }),
          },
          { etiqueta: 'Valor del inventario', valor: formatoSoles(resumen.valor), icono: Coins, tono: 'violeta', detalle: 'Stock × costo unitario' },
        ]}
      >
        <TopLista titulo="Productos por tipo" datos={resumen.porTipo} />
        <TopLista titulo="Mayor valor en stock" datos={resumen.masValor} formato={formatoSoles} />
      </ResumenLista>

      <PanelFiltros
        total={`${formatoNumero(filtrados.length)} de ${formatoNumero(medicamentos.length)}`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setFiltros(FILTROS_VACIOS); setPage(0); }}
      >
        <CampoBusqueda valor={filtros.search} placeholder="Código, nombre, presentación o lote..." onChange={search => cambiarFiltros({ search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Tipo</label>
          <select className="form-control" value={filtros.tipo} onChange={e => cambiarFiltros({ tipo: e.target.value })}>
            <option value="">Todos</option>
            {TIPOS.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Stock</label>
          <select className="form-control" value={filtros.stock} onChange={e => cambiarFiltros({ stock: e.target.value })}>
            <option value="">Todos</option>
            <option value="sin">Sin stock</option>
            <option value="bajo">Stock bajo</option>
            <option value="normal">Stock normal</option>
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Vencimiento</label>
          <select className="form-control" value={filtros.vencimiento} onChange={e => cambiarFiltros({ vencimiento: e.target.value })}>
            <option value="">Todos</option>
            <option value="vencido">Vencidos</option>
            <option value="por_vencer">Por vencer ({DIAS_POR_VENCER} días)</option>
            <option value="vigente">Vigentes</option>
            <option value="sin_fecha">Sin fecha</option>
          </select>
        </div>
        <FiltroFechas
          valor={filtros.rango}
          onChange={rango => cambiarFiltros({ rango })}
          campos={CAMPOS_FECHA}
          campo={filtros.campoFecha}
          onCampoChange={campoFecha => cambiarFiltros({ campoFecha })}
        />
      </PanelFiltros>

      <div className="glass-panel panel-tabla">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Producto</th>
                <th>Tipo</th>
                <th>Presentación</th>
                <th>Lote / vence</th>
                <th className="col-num">P. unit.</th>
                <th className="col-num">Stock</th>
                <th className="col-acciones">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(cargando || pagina.filas.length === 0) && (
                <FilaVacia columnas={8} cargando={cargando} texto="No se encontraron productos." />
              )}
              {pagina.filas.map(m => {
                const venc = estadoVencimiento(m, hoy, limiteVencer);
                const stock = m.stock_actual || 0;
                return (
                  <tr key={m.id}>
                    <td className="col-codigo">{m.codigo}</td>
                    <td className="col-texto-largo">
                      {m.nombre}
                      {m.descripcion && <span className="celda-secundaria">{m.descripcion}</span>}
                    </td>
                    <td className="nowrap">{m.tipo || 'MEDICAMENTO'}</td>
                    <td>{m.presentacion}</td>
                    <td>
                      {m.lote ? `Lote ${m.lote}` : <span className="text-muted">Sin lote</span>}
                      <span className={`celda-secundaria ${venc === 'vencido' ? 'text-danger' : venc === 'por_vencer' ? 'text-warning' : ''}`}>
                        {m.fecha_vencimiento ? `Vence ${vencimientoYmd(m) ? fechaSimple(m.fecha_vencimiento) : m.fecha_vencimiento}` : 'Sin vencimiento'}
                        {venc === 'vencido' && ' · vencido'}
                      </span>
                    </td>
                    <td className="col-num">S/ {Number(m.costo_unitario || 0).toFixed(2)}</td>
                    <td className="col-num">
                      <span className={`etiqueta-estado ${stock === 0 ? 'etiqueta-estado--peligro' : stock <= STOCK_MINIMO ? 'etiqueta-estado--alerta' : 'etiqueta-estado--exito'}`}>
                        {stock}
                      </span>
                    </td>
                    <td className="col-acciones">
                      <div className="acciones-fila">
                        <button type="button" className="action-btn view" title="Ver movimientos (kardex)" onClick={() => setKardexDe(m)}><ClipboardList size={16} /></button>
                        {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(m)}><Edit2 size={16} /></button>}
                        {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(m)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtrados.length} unidad="productos" />
      </div>

      {form && (
        <FormModal
          titulo={form.id ? 'Editar producto' : 'Nuevo producto'}
          subtitulo={form.id ? `Código ${form.codigo}` : 'El código (MED-0001) se asigna al guardar. El stock se mueve desde Almacén / Kardex.'}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          ancho={720}
        >
          <div className="form-grid">
            <div className="form-group span-todo">
              <label className="form-label">Nombre</label>
              <input required maxLength={150} className="form-control" value={form.nombre} onChange={set('nombre')} />
            </div>
            <div className="form-group">
              <label className="form-label">Presentación</label>
              <select required className="form-control" value={form.presentacion} onChange={set('presentacion')}>
                <option value="">Seleccione...</option>
                {presentaciones.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Tipo</label>
              <select required className="form-control" value={form.tipo} onChange={set('tipo')}>
                {TIPOS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Lote</label>
              <input required maxLength={50} className="form-control" value={form.lote} onChange={set('lote')} />
            </div>
            <div className="form-group">
              <label className="form-label">Fecha de vencimiento</label>
              <input required type="date" className="form-control" value={form.fecha_vencimiento} onChange={set('fecha_vencimiento')} />
            </div>
            <div className="form-group">
              <label className="form-label">Costo unitario (S/)</label>
              <input required type="number" step="0.01" min="0" className="form-control" value={form.costo_unitario} onChange={set('costo_unitario')} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Descripción</label>
              <textarea required rows={2} className="form-control" value={form.descripcion} onChange={set('descripcion')} />
            </div>
          </div>
        </FormModal>
      )}

      {kardexDe && <KardexProducto medicamento={kardexDe} onCerrar={() => setKardexDe(null)} />}
    </div>
  );
};

export default Medicamentos;
