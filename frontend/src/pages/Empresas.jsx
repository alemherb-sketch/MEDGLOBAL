import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Edit2, Trash2, Building2, CheckCircle2, XCircle, AlertTriangle, CalendarPlus } from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, hayRango, rangoDePeriodo, RANGO_VACIO } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal, { camposVacios, limpiarTextos } from '../components/FormModal';
import ResumenLista, { formatoNumero } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { EtiquetaEstado, FechaCelda, FilaVacia } from '../components/Celdas';

const FORM_VACIO = { id: null, nombre: '', ruc: '', direccion: '', telefono: '', correo_electronico: '', estado: 'ACTIVO' };
const FILTROS_VACIOS = { search: '', estado: '', rango: RANGO_VACIO };

const ETIQUETAS = {
  nombre: 'Razón social', ruc: 'RUC', direccion: 'Dirección', telefono: 'Teléfono', correo_electronico: 'Correos',
};

const incompleta = (e) => !e.direccion || !e.telefono || !e.correo_electronico;

const Empresas = () => {
  const permisos = usePermisos('empresas');
  const [empresas, setEmpresas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    setCargando(true);
    apiJson('/empresas/')
      .then(data => setEmpresas(data || []))
      .catch(() => setEmpresas([]))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiarFiltros = (cambios) => { setFiltros(prev => ({ ...prev, ...cambios })); setPage(0); };

  const filtradas = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return empresas.filter(e => {
      if (q && !`${e.nombre} ${e.ruc} ${e.direccion || ''}`.toLowerCase().includes(q)) return false;
      if (filtros.estado && (e.estado || 'ACTIVO') !== filtros.estado) return false;
      return enRango(e.created_at, filtros.rango);
    });
  }, [empresas, filtros]);

  const resumen = useMemo(() => {
    const mes = rangoDePeriodo('mes');
    return {
      total: filtradas.length,
      activas: filtradas.filter(e => (e.estado || 'ACTIVO') === 'ACTIVO').length,
      inactivas: filtradas.filter(e => (e.estado || 'ACTIVO') !== 'ACTIVO').length,
      incompletas: filtradas.filter(incompleta).length,
      delMes: filtradas.filter(e => enRango(e.created_at, mes)).length,
    };
  }, [filtradas]);

  const pagina = paginar(filtradas, page);

  const abrir = (empresa = null) => {
    setError('');
    setForm(empresa ? {
      id: empresa.id,
      nombre: empresa.nombre || '',
      ruc: empresa.ruc || '',
      direccion: empresa.direccion || '',
      telefono: empresa.telefono || '',
      correo_electronico: empresa.correo_electronico || '',
      estado: empresa.estado || 'ACTIVO',
    } : { ...FORM_VACIO });
  };

  const guardar = async () => {
    const datos = limpiarTextos(form);
    const faltan = camposVacios(datos, ETIQUETAS);
    if (faltan) { setError(faltan); return; }
    const { id, ...cuerpo } = datos;
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(id ? `/empresas/${id}` : '/empresas/', {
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

  const eliminar = async (empresa) => {
    if (!window.confirm(`¿Eliminar la empresa «${empresa.nombre}»?`)) return;
    const res = await apiFetch(`/empresas/${empresa.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const hayFiltros = Boolean(filtros.search || filtros.estado || hayRango(filtros.rango));
  const conAcciones = permisos.editar || permisos.eliminar;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Directorio de Empresas</h1>
          <p>Empresas clientes y contratistas atendidas</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <button type="button" className="btn btn-primary" onClick={() => abrir()}>
              <Plus size={18} /> Agregar empresa
            </button>
          )}
        </div>
      </div>

      <ResumenLista
        id="empresas"
        titulo="Dashboard de empresas"
        items={[
          { etiqueta: 'Empresas', valor: formatoNumero(resumen.total), icono: Building2 },
          { etiqueta: 'Activas', valor: formatoNumero(resumen.activas), icono: CheckCircle2, tono: 'exito' },
          { etiqueta: 'Inactivas', valor: formatoNumero(resumen.inactivas), icono: XCircle, tono: resumen.inactivas ? 'peligro' : 'neutro' },
          {
            etiqueta: 'Datos incompletos', valor: formatoNumero(resumen.incompletas), icono: AlertTriangle,
            tono: resumen.incompletas ? 'alerta' : 'exito', detalle: 'Sin dirección, teléfono o correo',
          },
          { etiqueta: 'Registradas este mes', valor: formatoNumero(resumen.delMes), icono: CalendarPlus, tono: 'violeta' },
        ]}
      />

      <PanelFiltros
        total={`${filtradas.length} de ${empresas.length}`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setFiltros(FILTROS_VACIOS); setPage(0); }}
      >
        <CampoBusqueda valor={filtros.search} placeholder="RUC, razón social o dirección..." onChange={search => cambiarFiltros({ search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Estado</label>
          <select className="form-control" value={filtros.estado} onChange={e => cambiarFiltros({ estado: e.target.value })}>
            <option value="">Todos</option>
            <option value="ACTIVO">Activo</option>
            <option value="INACTIVO">Inactivo</option>
          </select>
        </div>
        <FiltroFechas etiqueta="Fecha de registro" valor={filtros.rango} onChange={rango => cambiarFiltros({ rango })} />
      </PanelFiltros>

      <div className="glass-panel panel-tabla">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>RUC</th>
                <th>Razón social</th>
                <th>Contacto</th>
                <th>Estado</th>
                <th>Registro</th>
                {conAcciones && <th className="col-acciones">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {(cargando || pagina.filas.length === 0) && (
                <FilaVacia columnas={conAcciones ? 6 : 5} cargando={cargando} texto="No se encontraron empresas." />
              )}
              {pagina.filas.map(e => (
                <tr key={e.id}>
                  <td className="col-codigo">{e.ruc}</td>
                  <td className="col-texto-largo">
                    {e.nombre}
                    <span className="celda-secundaria">{e.direccion || 'Sin dirección'}</span>
                  </td>
                  <td className="col-texto">
                    {e.telefono || <span className="text-muted">Sin teléfono</span>}
                    <span className="celda-secundaria">{e.correo_electronico || 'Sin correo'}</span>
                  </td>
                  <td><EtiquetaEstado estado={e.estado} /></td>
                  <td className="col-fecha"><FechaCelda valor={e.created_at} sinHora /></td>
                  {conAcciones && (
                    <td className="col-acciones">
                      <div className="acciones-fila">
                        {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(e)}><Edit2 size={16} /></button>}
                        {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(e)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtradas.length} unidad="empresas" />
      </div>

      {form && (
        <FormModal
          titulo={form.id ? 'Editar empresa' : 'Nueva empresa'}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          textoGuardar="Guardar empresa"
        >
          <div className="form-grid">
            <div className="form-group span-todo">
              <label className="form-label">Razón social</label>
              <input required maxLength={150} className="form-control" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">RUC</label>
              <input
                required
                className="form-control"
                inputMode="numeric"
                pattern="\d{11}"
                maxLength={11}
                title="El RUC tiene 11 dígitos"
                value={form.ruc}
                onChange={e => setForm({ ...form, ruc: e.target.value.replace(/\D/g, '') })}
              />
              <span className="form-ayuda">11 dígitos.</span>
            </div>
            <div className="form-group">
              <label className="form-label">Estado</label>
              <select required className="form-control" value={form.estado} onChange={e => setForm({ ...form, estado: e.target.value })}>
                <option value="ACTIVO">Activo</option>
                <option value="INACTIVO">Inactivo</option>
              </select>
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Dirección fiscal / sede</label>
              <input required maxLength={250} className="form-control" value={form.direccion} onChange={e => setForm({ ...form, direccion: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Teléfono de contacto</label>
              <input
                required
                type="tel"
                maxLength={50}
                pattern="[0-9+()\-\s]{6,}"
                title="Solo números, espacios, +, - y paréntesis (mínimo 6)"
                className="form-control"
                value={form.telefono}
                onChange={e => setForm({ ...form, telefono: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Correos electrónicos</label>
              <input
                required
                type="email"
                multiple
                className="form-control"
                placeholder="email1@emp.com, email2@emp.com"
                value={form.correo_electronico}
                onChange={e => setForm({ ...form, correo_electronico: e.target.value })}
              />
              <span className="form-ayuda">Separe varios correos con comas.</span>
            </div>
          </div>
        </FormModal>
      )}
    </div>
  );
};

export default Empresas;
