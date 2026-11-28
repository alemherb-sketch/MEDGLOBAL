import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Edit2, Trash2, UserRoundPlus, CheckCircle2, XCircle, Stethoscope, AlertTriangle } from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, hayRango, RANGO_VACIO } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal, { camposVacios, limpiarTextos } from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { EtiquetaEstado, FechaCelda, FilaVacia } from '../components/Celdas';

const FORM_VACIO = { id: null, nombre: '', apellidos: '', especialidad: '', cmp: '', telefono: '', correo: '', estado: 'ACTIVO' };
const FILTROS_VACIOS = { search: '', estado: '', especialidad: '', rango: RANGO_VACIO };
const ETIQUETAS = {
  nombre: 'Nombre', apellidos: 'Apellidos', especialidad: 'Especialidad', cmp: 'CMP / CEP',
  telefono: 'Teléfono', correo: 'Correo',
};

const PersonalSalud = () => {
  const permisos = usePermisos('personal_salud');
  const [personal, setPersonal] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    setCargando(true);
    apiJson('/personal_salud/')
      .then(data => setPersonal(data || []))
      .catch(() => setPersonal([]))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiarFiltros = (cambios) => { setFiltros(prev => ({ ...prev, ...cambios })); setPage(0); };

  const especialidades = useMemo(
    () => [...new Set(personal.map(p => (p.especialidad || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [personal]
  );

  const filtrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return personal.filter(p => {
      if (q && !`${p.nombre} ${p.apellidos} ${p.especialidad} ${p.cmp || ''}`.toLowerCase().includes(q)) return false;
      if (filtros.estado && (p.estado || 'ACTIVO') !== filtros.estado) return false;
      if (filtros.especialidad && (p.especialidad || '').trim() !== filtros.especialidad) return false;
      return enRango(p.created_at, filtros.rango);
    });
  }, [personal, filtros]);

  const resumen = useMemo(() => ({
    total: filtrados.length,
    activos: filtrados.filter(p => (p.estado || 'ACTIVO') === 'ACTIVO').length,
    inactivos: filtrados.filter(p => (p.estado || 'ACTIVO') !== 'ACTIVO').length,
    especialidades: new Set(filtrados.map(p => (p.especialidad || '').trim()).filter(Boolean)).size,
    sinColegiatura: filtrados.filter(p => !p.cmp).length,
    porEspecialidad: contarPor(filtrados, p => (p.especialidad || '').trim()),
  }), [filtrados]);

  const pagina = paginar(filtrados, page);

  const abrir = (p = null) => {
    setError('');
    setForm(p ? {
      id: p.id, nombre: p.nombre || '', apellidos: p.apellidos || '', especialidad: p.especialidad || '',
      cmp: p.cmp || '', telefono: p.telefono || '', correo: p.correo || '', estado: p.estado || 'ACTIVO',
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
      const res = await apiFetch(id ? `/personal_salud/${id}` : '/personal_salud/', {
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

  const eliminar = async (p) => {
    if (!window.confirm(`¿Eliminar a ${p.nombre} ${p.apellidos} del personal de salud?`)) return;
    const res = await apiFetch(`/personal_salud/${p.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const hayFiltros = Boolean(filtros.search || filtros.estado || filtros.especialidad || hayRango(filtros.rango));
  const conAcciones = permisos.editar || permisos.eliminar;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Personal de Salud</h1>
          <p>Médicos, enfermeras y personal que firma atenciones e inspecciones</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <button type="button" className="btn btn-primary" onClick={() => abrir()}>
              <Plus size={18} /> Agregar personal
            </button>
          )}
        </div>
      </div>

      <ResumenLista
        id="personal-salud"
        titulo="Dashboard de personal de salud"
        items={[
          { etiqueta: 'Personal', valor: formatoNumero(resumen.total), icono: UserRoundPlus },
          { etiqueta: 'Activos', valor: formatoNumero(resumen.activos), icono: CheckCircle2, tono: 'exito' },
          { etiqueta: 'Inactivos', valor: formatoNumero(resumen.inactivos), icono: XCircle, tono: resumen.inactivos ? 'peligro' : 'neutro' },
          { etiqueta: 'Especialidades', valor: formatoNumero(resumen.especialidades), icono: Stethoscope, tono: 'violeta' },
          {
            etiqueta: 'Sin CMP / CEP', valor: formatoNumero(resumen.sinColegiatura), icono: AlertTriangle,
            tono: resumen.sinColegiatura ? 'alerta' : 'exito',
          },
        ]}
      >
        <TopLista titulo="Personal por especialidad" datos={resumen.porEspecialidad} />
      </ResumenLista>

      <PanelFiltros
        total={`${filtrados.length} de ${personal.length}`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setFiltros(FILTROS_VACIOS); setPage(0); }}
      >
        <CampoBusqueda valor={filtros.search} placeholder="Nombre, especialidad o CMP..." onChange={search => cambiarFiltros({ search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Especialidad</label>
          <select className="form-control" value={filtros.especialidad} onChange={e => cambiarFiltros({ especialidad: e.target.value })}>
            <option value="">Todas</option>
            {especialidades.map(e => <option key={e} value={e}>{e}</option>)}
          </select>
        </div>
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
                <th>Nombres y apellidos</th>
                <th>Especialidad</th>
                <th>CMP / CEP</th>
                <th>Contacto</th>
                <th>Estado</th>
                <th>Registro</th>
                {conAcciones && <th className="col-acciones">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {(cargando || pagina.filas.length === 0) && (
                <FilaVacia columnas={conAcciones ? 7 : 6} cargando={cargando} texto="No se encontró personal de salud." />
              )}
              {pagina.filas.map(p => (
                <tr key={p.id}>
                  <td className="col-texto" style={{ fontWeight: 500 }}>{p.nombre} {p.apellidos}</td>
                  <td>{p.especialidad}</td>
                  <td className="nowrap">{p.cmp || <span className="text-muted">—</span>}</td>
                  <td className="col-texto">
                    {p.telefono || <span className="text-muted">Sin teléfono</span>}
                    <span className="celda-secundaria">{p.correo || 'Sin correo'}</span>
                  </td>
                  <td><EtiquetaEstado estado={p.estado} /></td>
                  <td className="col-fecha"><FechaCelda valor={p.created_at} sinHora /></td>
                  {conAcciones && (
                    <td className="col-acciones">
                      <div className="acciones-fila">
                        {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(p)}><Edit2 size={16} /></button>}
                        {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(p)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtrados.length} unidad="registros" />
      </div>

      {form && (
        <FormModal
          titulo={form.id ? 'Editar personal de salud' : 'Nuevo personal de salud'}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
        >
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Nombre</label>
              <input required maxLength={100} className="form-control" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Apellidos</label>
              <input required maxLength={150} className="form-control" value={form.apellidos} onChange={e => setForm({ ...form, apellidos: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Especialidad</label>
              <input
                required
                maxLength={100}
                list="especialidades-existentes"
                className="form-control"
                placeholder="Ej. Medicina ocupacional"
                value={form.especialidad}
                onChange={e => setForm({ ...form, especialidad: e.target.value })}
              />
              <datalist id="especialidades-existentes">
                {especialidades.map(e => <option key={e} value={e} />)}
              </datalist>
            </div>
            <div className="form-group">
              <label className="form-label">Colegiatura (CMP / CEP)</label>
              <input required maxLength={50} className="form-control" value={form.cmp} onChange={e => setForm({ ...form, cmp: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Teléfono</label>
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
              <label className="form-label">Estado</label>
              <select required className="form-control" value={form.estado} onChange={e => setForm({ ...form, estado: e.target.value })}>
                <option value="ACTIVO">Activo</option>
                <option value="INACTIVO">Inactivo</option>
              </select>
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Correo electrónico</label>
              <input required type="email" maxLength={150} className="form-control" value={form.correo} onChange={e => setForm({ ...form, correo: e.target.value })} />
            </div>
          </div>
        </FormModal>
      )}
    </div>
  );
};

export default PersonalSalud;
