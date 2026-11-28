import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Edit2, FileSpreadsheet, BookOpen, Search as SearchIcon, CalendarPlus } from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { hayRango, rangoAIso, rangoDePeriodo, RANGO_VACIO } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal, { camposVacios, limpiarTextos } from '../components/FormModal';
import ResumenLista, { formatoNumero } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion } from '../components/Filtros';
import { FechaCelda, FilaVacia } from '../components/Celdas';

const POR_PAGINA = 20;
const FORM_VACIO = { id: null, codigo: '', descripcion: '' };

/** Arma la consulta del listado. El CIE-10 trae ~15.000 codigos, asi que la
 *  busqueda, la fecha y la paginacion se resuelven en el servidor. */
const consulta = ({ skip, limit, search, rango }) => {
  const params = new URLSearchParams({ skip: String(skip), limit: String(limit) });
  if (search) params.set('search', search);
  const { desde, hasta } = rangoAIso(rango);
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  return `/diagnosticos/?${params.toString()}`;
};

const DiagnosticosCie10 = () => {
  const permisos = usePermisos('cie10');
  const [diagnosticos, setDiagnosticos] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalCatalogo, setTotalCatalogo] = useState(0);
  const [delMes, setDelMes] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [rango, setRango] = useState(RANGO_VACIO);
  const [cargando, setCargando] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const cargar = useCallback(() => {
    setCargando(true);
    apiJson(consulta({ skip: page * POR_PAGINA, limit: POR_PAGINA, search, rango }))
      .then(data => {
        setDiagnosticos(data.items || []);
        setTotal(data.total || 0);
      })
      .catch(() => { setDiagnosticos([]); setTotal(0); })
      .finally(() => setCargando(false));
  }, [page, search, rango]);

  // Totales del dashboard: el catalogo completo y lo registrado este mes.
  const cargarResumen = useCallback(() => {
    apiJson(consulta({ skip: 0, limit: 1, search: '', rango: RANGO_VACIO }))
      .then(d => setTotalCatalogo(d.total || 0)).catch(() => {});
    apiJson(consulta({ skip: 0, limit: 1, search: '', rango: rangoDePeriodo('mes') }))
      .then(d => setDelMes(d.total || 0)).catch(() => {});
  }, []);

  useEffect(() => {
    const espera = setTimeout(cargar, 300);
    return () => clearTimeout(espera);
  }, [cargar]);

  useEffect(() => { cargarResumen(); }, [cargarResumen]);

  const recargarTodo = () => { cargar(); cargarResumen(); };

  const abrir = (d = null) => {
    setError('');
    setForm(d ? { id: d.id, codigo: d.codigo, descripcion: d.descripcion } : { ...FORM_VACIO });
  };

  const guardar = async () => {
    const datos = limpiarTextos(form);
    const faltan = camposVacios(datos, { codigo: 'Código', descripcion: 'Descripción' });
    if (faltan) { setError(faltan); return; }
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(datos.id ? `/diagnosticos/${datos.id}` : '/diagnosticos/', {
        method: datos.id ? 'PUT' : 'POST',
        body: JSON.stringify({ codigo: datos.codigo.toUpperCase(), descripcion: datos.descripcion }),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      setForm(null);
      recargarTodo();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const eliminar = async (d) => {
    if (!window.confirm(`¿Eliminar el diagnóstico ${d.codigo} del catálogo?`)) return;
    const res = await apiFetch(`/diagnosticos/${d.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    recargarTodo();
  };

  const importar = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setIsImporting(true);
    const datos = new FormData();
    datos.append('file', file);
    try {
      const res = await apiFetch('/diagnosticos/importar/', { method: 'POST', body: datos });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      const respuesta = await res.json();
      alert(respuesta.message || 'Importación completada');
      recargarTodo();
    } catch (err) {
      alert('Error en la importación: ' + err.message);
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const hayFiltros = Boolean(search || hayRango(rango));
  const conAcciones = permisos.editar || permisos.eliminar;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Catálogo de Diagnósticos (CIE-10)</h1>
          <p>Códigos que se eligen en el diagnóstico de cada atención</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <>
              <input type="file" accept=".xlsx, .xls" style={{ display: 'none' }} ref={fileInputRef} onChange={importar} />
              <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={isImporting}>
                <FileSpreadsheet size={18} /> {isImporting ? 'Importando…' : 'Importar Excel'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => abrir()}>
                <Plus size={18} /> Nuevo diagnóstico
              </button>
            </>
          )}
        </div>
      </div>

      <ResumenLista
        id="cie10"
        titulo="Dashboard del catálogo CIE-10"
        items={[
          { etiqueta: 'Diagnósticos en catálogo', valor: formatoNumero(totalCatalogo), icono: BookOpen },
          { etiqueta: 'Coinciden con los filtros', valor: formatoNumero(total), icono: SearchIcon, tono: 'violeta' },
          { etiqueta: 'Registrados este mes', valor: formatoNumero(delMes), icono: CalendarPlus, tono: 'exito' },
        ]}
      />

      <PanelFiltros
        total={`${formatoNumero(total)} registros`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setSearch(''); setRango(RANGO_VACIO); setPage(0); }}
      >
        <CampoBusqueda valor={search} placeholder="Código o descripción..." onChange={v => { setSearch(v); setPage(0); }} />
        <FiltroFechas etiqueta="Fecha de registro" valor={rango} onChange={r => { setRango(r); setPage(0); }} />
      </PanelFiltros>

      <div className="glass-panel panel-tabla">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Descripción / enfermedad</th>
                <th>Registro</th>
                {conAcciones && <th className="col-acciones">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {(cargando || diagnosticos.length === 0) && (
                <FilaVacia columnas={conAcciones ? 4 : 3} cargando={cargando} texto="No se encontraron diagnósticos." />
              )}
              {!cargando && diagnosticos.map(d => (
                <tr key={d.id}>
                  <td className="col-codigo">{d.codigo}</td>
                  <td className="col-texto-largo">{d.descripcion}</td>
                  <td className="col-fecha"><FechaCelda valor={d.created_at} sinHora /></td>
                  {conAcciones && (
                    <td className="col-acciones">
                      <div className="acciones-fila">
                        {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(d)}><Edit2 size={16} /></button>}
                        {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(d)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={page} totalPaginas={totalPaginas} onCambiar={setPage} total={total} unidad="diagnósticos" />
      </div>

      {form && (
        <FormModal
          titulo={form.id ? 'Editar diagnóstico' : 'Registrar nuevo diagnóstico'}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          ancho={520}
          textoGuardar="Guardar diagnóstico"
        >
          <div className="form-group">
            <label className="form-label">Código CIE-10</label>
            <input
              required
              maxLength={50}
              className="form-control"
              placeholder="Ej. J00"
              style={{ textTransform: 'uppercase' }}
              value={form.codigo}
              onChange={e => setForm({ ...form, codigo: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Descripción / enfermedad</label>
            <textarea
              required
              maxLength={255}
              rows={4}
              className="form-control"
              value={form.descripcion}
              onChange={e => setForm({ ...form, descripcion: e.target.value })}
            />
          </div>
        </FormModal>
      )}
    </div>
  );
};

export default DiagnosticosCie10;
