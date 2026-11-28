import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Edit2, Trash2, X, Eye, Users, UserCheck, UserX, Plane, Building2, HardHat, Printer } from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, hayRango, RANGO_VACIO, ymdDeFecha } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal, { camposVacios, limpiarTextos } from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { EtiquetaEstado, FilaVacia, fechaSimple } from '../components/Celdas';

const ESTADOS = [
  { valor: 'ACTIVO', etiqueta: 'Activo' },
  { valor: 'CESADO', etiqueta: 'Cesado' },
  { valor: 'VACACIONES', etiqueta: 'Vacaciones' },
  { valor: 'DESCANSO_MEDICO', etiqueta: 'Descanso médico' },
];
const GENEROS = { M: 'Masculino', F: 'Femenino', O: 'Otro' };

const FORM_VACIO = {
  id: null, codigo_trabajador: '', nombre: '', apellidos: '', dni: '', fecha_nacimiento: '', genero: '',
  telefono: '', correo_electronico: '', empresa_id: '', area: '', obra: '', cargo: '', subdivision_sede: '',
  fecha_ingreso: '', estado_trabajador: 'ACTIVO', rol: 'Trabajador',
};

const ETIQUETAS = {
  nombre: 'Nombre', apellidos: 'Apellidos', dni: 'DNI', fecha_nacimiento: 'Fecha de nacimiento', genero: 'Género',
  telefono: 'Teléfono', correo_electronico: 'Correo', empresa_id: 'Empresa', area: 'Área', obra: 'Obra',
  cargo: 'Cargo', subdivision_sede: 'Sede', fecha_ingreso: 'Fecha de ingreso', estado_trabajador: 'Estado',
};

const CAMPOS_FECHA = [
  { valor: 'fecha_ingreso', etiqueta: 'Fecha de ingreso' },
  { valor: 'created_at', etiqueta: 'Fecha de registro' },
];

const FILTROS_VACIOS = { search: '', empresa_id: '', obra: '', estado: '', rango: RANGO_VACIO, campoFecha: 'fecha_ingreso' };

const estadoDe = (t) => t.estado_trabajador || 'ACTIVO';

const Planilla = () => {
  const permisos = usePermisos('planilla');
  const [trabajadores, setTrabajadores] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [obras, setObras] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [ver, setVer] = useState(null);

  const cargar = useCallback(() => {
    setCargando(true);
    apiJson('/trabajadores/?limit=100000')
      .then(data => setTrabajadores(data || []))
      .catch(() => setTrabajadores([]))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    cargar();
    apiJson('/empresas/').then(data => setEmpresas(data || [])).catch(() => setEmpresas([]));
    apiJson('/obras/').then(data => setObras(Array.isArray(data) ? data : [])).catch(() => setObras([]));
  }, [cargar]);

  const cambiarFiltros = (cambios) => { setFiltros(prev => ({ ...prev, ...cambios })); setPage(0); };

  const filtrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return trabajadores
      .filter(t => {
        if (q && !`${t.codigo_trabajador || ''} ${t.nombre} ${t.apellidos} ${t.dni} ${t.obra || ''} ${t.cargo || ''}`.toLowerCase().includes(q)) return false;
        if (filtros.empresa_id && String(t.empresa_id || '') !== filtros.empresa_id) return false;
        if (filtros.obra && (t.obra || '') !== filtros.obra) return false;
        if (filtros.estado && estadoDe(t) !== filtros.estado) return false;
        return enRango(t[filtros.campoFecha], filtros.rango);
      })
      .sort((a, b) => (b.codigo_trabajador || '').localeCompare(a.codigo_trabajador || '', undefined, { numeric: true }));
  }, [trabajadores, filtros]);

  const resumen = useMemo(() => ({
    total: filtrados.length,
    activos: filtrados.filter(t => estadoDe(t) === 'ACTIVO').length,
    cesados: filtrados.filter(t => estadoDe(t) === 'CESADO').length,
    ausentes: filtrados.filter(t => ['VACACIONES', 'DESCANSO_MEDICO'].includes(estadoDe(t))).length,
    empresas: new Set(filtrados.map(t => t.empresa_id).filter(Boolean)).size,
    obras: new Set(filtrados.map(t => t.obra).filter(Boolean)).size,
    porObra: contarPor(filtrados, t => t.obra),
    porEmpresa: contarPor(filtrados, t => t.empresa?.nombre),
  }), [filtrados]);

  const pagina = paginar(filtrados, page);

  const abrir = (t = null) => {
    setError('');
    if (!t) { setForm({ ...FORM_VACIO }); return; }
    const copia = { ...FORM_VACIO };
    Object.keys(FORM_VACIO).forEach(clave => { copia[clave] = t[clave] ?? FORM_VACIO[clave]; });
    copia.id = t.id;
    copia.empresa_id = t.empresa_id ? String(t.empresa_id) : '';
    copia.estado_trabajador = t.estado_trabajador || 'ACTIVO';
    copia.rol = t.rol || 'Trabajador';
    setForm(copia);
  };

  const guardar = async () => {
    const datos = limpiarTextos(form);
    const faltan = camposVacios(datos, ETIQUETAS);
    if (faltan) { setError(faltan); return; }
    const { id, ...cuerpo } = datos;
    // El codigo lo asigna el servidor (TRB-0001) al crear.
    if (!id) delete cuerpo.codigo_trabajador;
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(id ? `/trabajadores/${id}` : '/trabajadores/', {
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

  const eliminar = async (t) => {
    if (!window.confirm(`¿Eliminar a ${t.nombre} ${t.apellidos} de la planilla?`)) return;
    const res = await apiFetch(`/trabajadores/${t.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const empresasActivas = empresas.filter(e => (e.estado || 'ACTIVO') === 'ACTIVO' || String(e.id) === String(form?.empresa_id));
  const hayFiltros = Boolean(filtros.search || filtros.empresa_id || filtros.obra || filtros.estado || hayRango(filtros.rango));
  const hoy = ymdDeFecha(new Date());
  const set = (campo) => (e) => setForm({ ...form, [campo]: e.target.value });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Gestión de Planilla</h1>
          <p>Trabajadores que pueden ser atendidos en tópico</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <button type="button" className="btn btn-primary" onClick={() => abrir()}>
              <Plus size={18} /> Agregar trabajador
            </button>
          )}
        </div>
      </div>

      <ResumenLista
        id="planilla"
        titulo="Dashboard de planilla"
        items={[
          { etiqueta: 'Trabajadores', valor: formatoNumero(resumen.total), icono: Users },
          { etiqueta: 'Activos', valor: formatoNumero(resumen.activos), icono: UserCheck, tono: 'exito' },
          { etiqueta: 'Cesados', valor: formatoNumero(resumen.cesados), icono: UserX, tono: resumen.cesados ? 'peligro' : 'neutro' },
          { etiqueta: 'Vacaciones / descanso', valor: formatoNumero(resumen.ausentes), icono: Plane, tono: 'alerta' },
          { etiqueta: 'Empresas', valor: formatoNumero(resumen.empresas), icono: Building2, tono: 'violeta' },
          { etiqueta: 'Obras', valor: formatoNumero(resumen.obras), icono: HardHat, tono: 'neutro' },
        ]}
      >
        <TopLista titulo="Trabajadores por obra" datos={resumen.porObra} />
        <TopLista titulo="Trabajadores por empresa" datos={resumen.porEmpresa} />
      </ResumenLista>

      <PanelFiltros
        total={`${formatoNumero(filtrados.length)} de ${formatoNumero(trabajadores.length)}`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setFiltros(FILTROS_VACIOS); setPage(0); }}
      >
        <CampoBusqueda valor={filtros.search} placeholder="Código, nombre, DNI, obra o cargo..." onChange={search => cambiarFiltros({ search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Empresa</label>
          <select className="form-control" value={filtros.empresa_id} onChange={e => cambiarFiltros({ empresa_id: e.target.value })}>
            <option value="">Todas</option>
            {empresas.map(e => <option key={e.id} value={String(e.id)}>{e.nombre}</option>)}
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Obra</label>
          <select className="form-control" value={filtros.obra} onChange={e => cambiarFiltros({ obra: e.target.value })}>
            <option value="">Todas</option>
            {obras.map(o => <option key={o.id} value={o.nombre}>{o.nombre}</option>)}
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Estado</label>
          <select className="form-control" value={filtros.estado} onChange={e => cambiarFiltros({ estado: e.target.value })}>
            <option value="">Todos</option>
            {ESTADOS.map(e => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}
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
                <th>DNI</th>
                <th>Trabajador</th>
                <th>Empresa</th>
                <th>Obra / área</th>
                <th>Estado</th>
                <th>Ingreso</th>
                <th className="col-acciones">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(cargando || pagina.filas.length === 0) && (
                <FilaVacia columnas={8} cargando={cargando} texto="No se encontraron trabajadores." />
              )}
              {pagina.filas.map(t => (
                <tr key={t.id}>
                  <td className="col-codigo">{t.codigo_trabajador || '—'}</td>
                  <td className="nowrap">{t.dni}</td>
                  <td className="col-texto">
                    {t.nombre} {t.apellidos}
                    <span className="celda-secundaria">{t.cargo || 'Sin cargo'}</span>
                  </td>
                  <td className="col-texto">{t.empresa?.nombre || <span className="text-muted">—</span>}</td>
                  <td className="col-texto">
                    {t.obra || <span className="text-muted">Sin obra</span>}
                    <span className="celda-secundaria">{[t.area, t.subdivision_sede].filter(Boolean).join(' · ') || '—'}</span>
                  </td>
                  <td><EtiquetaEstado estado={estadoDe(t)} /></td>
                  <td className="col-fecha">{t.fecha_ingreso ? fechaSimple(t.fecha_ingreso) : <span className="text-muted">—</span>}</td>
                  <td className="col-acciones">
                    <div className="acciones-fila">
                      <button type="button" className="action-btn view" title="Ver ficha" onClick={() => setVer(t)}><Eye size={16} /></button>
                      {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(t)}><Edit2 size={16} /></button>}
                      {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(t)}><Trash2 size={16} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtrados.length} unidad="trabajadores" />
      </div>

      {form && (
        <FormModal
          titulo={form.id ? 'Editar trabajador' : 'Nuevo trabajador'}
          subtitulo={form.id ? `Código ${form.codigo_trabajador || '—'}` : 'El código (TRB-0001) se asigna al guardar.'}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          ancho={820}
          textoGuardar="Guardar trabajador"
        >
          <div className="form-seccion">Datos personales</div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Nombre</label>
              <input required maxLength={100} className="form-control" value={form.nombre} onChange={set('nombre')} />
            </div>
            <div className="form-group">
              <label className="form-label">Apellidos</label>
              <input required maxLength={150} className="form-control" value={form.apellidos} onChange={set('apellidos')} />
            </div>
            <div className="form-group">
              <label className="form-label">DNI / documento</label>
              <input
                required
                maxLength={20}
                pattern="[A-Za-z0-9\-]{8,20}"
                title="8 a 20 caracteres: DNI (8 dígitos) o carné de extranjería"
                className="form-control"
                value={form.dni}
                onChange={set('dni')}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Fecha de nacimiento</label>
              <input required type="date" max={hoy} className="form-control" value={form.fecha_nacimiento} onChange={set('fecha_nacimiento')} />
            </div>
            <div className="form-group">
              <label className="form-label">Género</label>
              <select required className="form-control" value={form.genero} onChange={set('genero')}>
                <option value="">Seleccione...</option>
                {Object.entries(GENEROS).map(([v, e]) => <option key={v} value={v}>{e}</option>)}
              </select>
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
                onChange={set('telefono')}
              />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Correo electrónico</label>
              <input required type="email" maxLength={150} className="form-control" value={form.correo_electronico} onChange={set('correo_electronico')} />
            </div>
          </div>

          <div className="form-seccion">Datos corporativos</div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Empresa</label>
              <select required className="form-control" value={form.empresa_id} onChange={set('empresa_id')}>
                <option value="">Seleccione empresa...</option>
                {empresasActivas.map(e => <option key={e.id} value={String(e.id)}>{e.nombre}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Obra</label>
              <select required className="form-control" value={form.obra} onChange={set('obra')}>
                <option value="">Seleccione obra...</option>
                {obras.map(o => <option key={o.id} value={o.nombre}>{o.nombre}</option>)}
                {form.obra && !obras.some(o => o.nombre === form.obra) && <option value={form.obra}>{form.obra}</option>}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Área</label>
              <input required maxLength={150} className="form-control" value={form.area} onChange={set('area')} />
            </div>
            <div className="form-group">
              <label className="form-label">Sede</label>
              <input required maxLength={100} className="form-control" value={form.subdivision_sede} onChange={set('subdivision_sede')} />
            </div>
            <div className="form-group">
              <label className="form-label">Puesto de trabajo (cargo)</label>
              <input required maxLength={100} className="form-control" value={form.cargo} onChange={set('cargo')} />
            </div>
            <div className="form-group">
              <label className="form-label">Fecha de ingreso</label>
              <input required type="date" max={hoy} className="form-control" value={form.fecha_ingreso} onChange={set('fecha_ingreso')} />
            </div>
            <div className="form-group">
              <label className="form-label">Estado del trabajador</label>
              <select required className="form-control" value={form.estado_trabajador} onChange={set('estado_trabajador')}>
                {ESTADOS.map(e => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}
              </select>
            </div>
          </div>
        </FormModal>
      )}

      {ver && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: 620 }}>
            <div className="modal-header hide-on-print">
              <h3>Ficha del trabajador</h3>
              <button className="close-btn" type="button" onClick={() => setVer(null)}><X size={22} /></button>
            </div>
            <div className="modal-body print-area" style={{ padding: 20, background: 'white', color: 'black' }}>
              <div style={{ textAlign: 'center', marginBottom: 20, borderBottom: '2px solid #333', paddingBottom: 10 }}>
                <img src="/logo.png" alt="MEDGLOBAL" style={{ maxHeight: 50, marginBottom: 10 }} />
                <h2 style={{ margin: 0, color: 'black' }}>DATOS DEL TRABAJADOR</h2>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 14 }}>
                <div><strong>Código:</strong> {ver.codigo_trabajador || '—'}</div>
                <div><strong>Estado:</strong> {estadoDe(ver).replace(/_/g, ' ')}</div>
                <div><strong>Nombres:</strong> {ver.nombre}</div>
                <div><strong>Apellidos:</strong> {ver.apellidos}</div>
                <div><strong>DNI:</strong> {ver.dni || '—'}</div>
                <div><strong>F. nacimiento:</strong> {ver.fecha_nacimiento ? fechaSimple(ver.fecha_nacimiento) : '—'}</div>
                <div><strong>Género:</strong> {GENEROS[ver.genero] || ver.genero || '—'}</div>
                <div><strong>Teléfono:</strong> {ver.telefono || '—'}</div>
                <div style={{ gridColumn: 'span 2' }}><strong>Correo:</strong> {ver.correo_electronico || '—'}</div>
                <h4 style={{ gridColumn: 'span 2', borderBottom: '1px solid #ccc', marginTop: 10, paddingTop: 10, color: '#111' }}>Datos corporativos</h4>
                <div style={{ gridColumn: 'span 2' }}><strong>Empresa:</strong> {ver.empresa?.nombre || '—'}</div>
                <div><strong>Área:</strong> {ver.area || '—'}</div>
                <div><strong>Obra:</strong> {ver.obra || '—'}</div>
                <div><strong>Cargo:</strong> {ver.cargo || '—'}</div>
                <div><strong>Sede:</strong> {ver.subdivision_sede || '—'}</div>
                <div><strong>Fecha de ingreso:</strong> {ver.fecha_ingreso ? fechaSimple(ver.fecha_ingreso) : '—'}</div>
              </div>
            </div>
            <div className="modal-footer hide-on-print">
              <button type="button" className="btn btn-secondary" onClick={() => setVer(null)}><X size={16} /> Cerrar</button>
              <button type="button" className="btn btn-primary" onClick={() => window.print()}><Printer size={16} /> Imprimir</button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @media print {
          body * { visibility: hidden; }
          .print-area, .print-area * { visibility: visible; }
          .print-area { position: absolute; left: 0; top: 0; width: 100%; }
          .hide-on-print { display: none !important; }
          .modal-content { box-shadow: none !important; border: none !important; }
        }
      `}</style>
    </div>
  );
};

export default Planilla;
