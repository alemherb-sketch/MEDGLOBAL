import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus, Edit2, Trash2, UserCog, ShieldCheck, UserCheck, UserX, Users as UsersIcon, Clock, Lock, Unlock,
  History, KeyRound,
} from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, hayRango, RANGO_VACIO } from '../fecha';
import { useSesion } from '../sesion';
import FormModal, { camposVacios } from '../components/FormModal';
import ResumenLista, { formatoNumero } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { EtiquetaEstado, FechaCelda, FilaVacia } from '../components/Celdas';

const ACCIONES = ['ver', 'crear', 'editar', 'eliminar'];
const ETIQUETA_ACCION = { ver: 'Ver', crear: 'Crear', editar: 'Editar', eliminar: 'Eliminar / Anular' };

/** Plantillas para no marcar casilla por casilla los perfiles habituales. */
const PLANTILLAS = [
  {
    nombre: 'Solo lectura',
    permisos: (modulos) => Object.fromEntries(modulos.map(m => [m.clave, ['ver']])),
  },
  {
    nombre: 'Tópico / médico',
    permisos: () => ({
      dashboard: ['ver'], atenciones: ['ver', 'crear', 'editar'], planilla: ['ver', 'crear', 'editar'],
      cie10: ['ver'], personal_salud: ['ver'], medicamentos: ['ver'], consumo: ['ver'],
    }),
  },
  {
    nombre: 'Farmacia',
    permisos: () => ({
      dashboard: ['ver'], almacen: ['ver', 'crear'], medicamentos: ['ver', 'crear', 'editar', 'eliminar'],
      consumo: ['ver'],
    }),
  },
  {
    nombre: 'Inspector de botiquines',
    permisos: () => ({
      botiquines: ['ver', 'crear', 'editar'], inspecciones: ['ver', 'crear', 'editar'],
      almacen: ['ver'], medicamentos: ['ver'],
    }),
  },
  {
    nombre: 'Acceso completo',
    permisos: (modulos) => Object.fromEntries(modulos.map(m => [m.clave, [...m.acciones]])),
  },
];

const FORM_VACIO = {
  id: null, username: '', nombre: '', password: '', confirmar: '', rol: 'ESTANDAR', estado: 'ACTIVO', permisos: {},
};

const CAMPOS_FECHA = [
  { valor: 'creado_en', etiqueta: 'Fecha de creación' },
  { valor: 'ultimo_ingreso', etiqueta: 'Último ingreso' },
];

function ResumenPermisos({ usuario, modulos }) {
  if (usuario.rol === 'ADMIN') return <span className="etiqueta-estado etiqueta-estado--violeta">Todos + administrar</span>;
  if (!usuario.permisos_personalizados) return <span className="etiqueta-estado">Todos (cuenta anterior)</span>;
  const nombres = Object.fromEntries(modulos.map(m => [m.clave, m.nombre]));
  const lista = Object.entries(usuario.permisos || {});
  if (!lista.length) return <span className="text-muted">Sin permisos</span>;
  return (
    <div className="chips">
      {lista.map(([modulo, acciones]) => (
        <span key={modulo} className="chip" title={acciones.map(a => ETIQUETA_ACCION[a] || a).join(', ')}>
          {nombres[modulo] || modulo}
          {acciones.length > 1 ? ` · ${acciones.length}` : ''}
        </span>
      ))}
    </div>
  );
}

function MatrizPermisos({ modulos, valor, onChange, deshabilitado }) {
  const grupos = useMemo(() => {
    const mapa = new Map();
    modulos.forEach(m => {
      if (!mapa.has(m.grupo)) mapa.set(m.grupo, []);
      mapa.get(m.grupo).push(m);
    });
    return [...mapa.entries()];
  }, [modulos]);

  const tiene = (modulo, accion) => (valor[modulo] || []).includes(accion);

  const alternar = (modulo, accion) => {
    const actuales = new Set(valor[modulo] || []);
    if (actuales.has(accion)) {
      actuales.delete(accion);
      // Sin «ver» las demas no sirven: no hay pantalla donde usarlas.
      if (accion === 'ver') actuales.clear();
    } else {
      actuales.add(accion);
      actuales.add('ver');
    }
    const info = modulos.find(m => m.clave === modulo);
    const ordenadas = info.acciones.filter(a => actuales.has(a));
    const siguiente = { ...valor };
    if (ordenadas.length) siguiente[modulo] = ordenadas; else delete siguiente[modulo];
    onChange(siguiente);
  };

  const alternarFila = (m) => {
    const completa = m.acciones.every(a => tiene(m.clave, a));
    const siguiente = { ...valor };
    if (completa) delete siguiente[m.clave]; else siguiente[m.clave] = [...m.acciones];
    onChange(siguiente);
  };

  const alternarColumna = (accion) => {
    const aplicables = modulos.filter(m => m.acciones.includes(accion));
    const completa = aplicables.every(m => tiene(m.clave, accion));
    const siguiente = { ...valor };
    aplicables.forEach(m => {
      const actuales = new Set(siguiente[m.clave] || []);
      if (completa) {
        actuales.delete(accion);
        if (accion === 'ver') actuales.clear();
      } else {
        actuales.add(accion);
        actuales.add('ver');
      }
      const ordenadas = m.acciones.filter(a => actuales.has(a));
      if (ordenadas.length) siguiente[m.clave] = ordenadas; else delete siguiente[m.clave];
    });
    onChange(siguiente);
  };

  return (
    <div className="table-container" style={{ border: '1px solid var(--border-color)', borderRadius: 12 }}>
      <table className="table matriz-permisos">
        <thead>
          <tr>
            <th>Módulo</th>
            {ACCIONES.map(a => (
              <th key={a} className="col-centro">
                <button type="button" className="btn-enlace" disabled={deshabilitado} onClick={() => alternarColumna(a)}
                        title={`Marcar o desmarcar «${ETIQUETA_ACCION[a]}» en todos`}>
                  {ETIQUETA_ACCION[a]}
                </button>
              </th>
            ))}
            <th className="col-centro">Todo</th>
          </tr>
        </thead>
        <tbody>
          {grupos.map(([grupo, lista]) => (
            <FilasGrupo
              key={grupo}
              grupo={grupo}
              lista={lista}
              tiene={tiene}
              alternar={alternar}
              alternarFila={alternarFila}
              deshabilitado={deshabilitado}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilasGrupo({ grupo, lista, tiene, alternar, alternarFila, deshabilitado }) {
  return (
    <>
      <tr className="grupo-permisos"><td colSpan={6}>{grupo}</td></tr>
      {lista.map(m => (
        <tr key={m.clave}>
          <td>{m.nombre}</td>
          {ACCIONES.map(a => (
            <td key={a} className="col-centro">
              {m.acciones.includes(a) ? (
                <input
                  type="checkbox"
                  checked={tiene(m.clave, a)}
                  disabled={deshabilitado}
                  onChange={() => alternar(m.clave, a)}
                  aria-label={`${ETIQUETA_ACCION[a]} en ${m.nombre}`}
                />
              ) : <span className="no-aplica" title="No aplica a este módulo">—</span>}
            </td>
          ))}
          <td className="col-centro">
            <input
              type="checkbox"
              checked={m.acciones.every(a => tiene(m.clave, a))}
              disabled={deshabilitado}
              onChange={() => alternarFila(m)}
              aria-label={`Todo en ${m.nombre}`}
            />
          </td>
        </tr>
      ))}
    </>
  );
}

const Usuarios = () => {
  const { usuario: yo, recargar } = useSesion();
  const [tab, setTab] = useState('cuentas');
  const [usuarios, setUsuarios] = useState([]);
  const [catalogo, setCatalogo] = useState({ modulos: [], acciones: {} });
  const [actividad, setActividad] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');

  const [filtros, setFiltros] = useState({ search: '', rol: '', estado: '', rango: RANGO_VACIO, campoFecha: 'creado_en' });
  const [filtrosActividad, setFiltrosActividad] = useState({ search: '', rango: RANGO_VACIO });
  const [page, setPage] = useState(0);
  const [pageActividad, setPageActividad] = useState(0);

  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState('');

  const cargar = useCallback(() => {
    setCargando(true);
    Promise.all([apiJson('/admin/usuarios'), apiJson('/admin/permisos')])
      .then(([lista, cat]) => {
        setUsuarios(lista || []);
        setCatalogo(cat || { modulos: [], acciones: {} });
        setErrorCarga('');
      })
      .catch(err => setErrorCarga(err.message))
      .finally(() => setCargando(false));
  }, []);

  const cargarActividad = useCallback(() => {
    apiJson('/admin/actividad?limit=500').then(setActividad).catch(() => setActividad([]));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (tab === 'actividad') cargarActividad(); }, [tab, cargarActividad]);

  const filtrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return usuarios.filter(u => {
      if (q && !`${u.username} ${u.nombre}`.toLowerCase().includes(q)) return false;
      if (filtros.rol && u.rol !== filtros.rol) return false;
      if (filtros.estado && u.estado !== filtros.estado) return false;
      return enRango(u[filtros.campoFecha], filtros.rango);
    });
  }, [usuarios, filtros]);

  const actividadFiltrada = useMemo(() => {
    const q = filtrosActividad.search.trim().toLowerCase();
    return actividad.filter(e => {
      if (q && !`${e.actor} ${e.accion} ${e.objetivo} ${e.detalle}`.toLowerCase().includes(q)) return false;
      return enRango(e.creado_en, filtrosActividad.rango);
    });
  }, [actividad, filtrosActividad]);

  const resumen = useMemo(() => {
    const hace30 = Date.now() - 30 * 24 * 3600 * 1000;
    return {
      total: filtrados.length,
      activas: filtrados.filter(u => u.estado === 'ACTIVO').length,
      bloqueadas: filtrados.filter(u => u.estado !== 'ACTIVO').length,
      admins: filtrados.filter(u => u.rol === 'ADMIN').length,
      especificos: filtrados.filter(u => u.rol !== 'ADMIN' && u.permisos_personalizados).length,
      recientes: filtrados.filter(u => u.ultimo_ingreso && new Date(u.ultimo_ingreso).getTime() >= hace30).length,
    };
  }, [filtrados]);

  const pagina = paginar(filtrados, page);
  const paginaActividad = paginar(actividadFiltrada, pageActividad);

  const abrirNuevo = () => {
    setErrorForm('');
    setForm({ ...FORM_VACIO, permisos: PLANTILLAS[0].permisos(catalogo.modulos) });
  };

  const abrirEditar = (u) => {
    setErrorForm('');
    setForm({
      id: u.id, username: u.username, nombre: u.nombre || '', password: '', confirmar: '',
      rol: u.rol, estado: u.estado, permisos: u.permisos || {},
    });
  };

  const cerrar = () => { if (!guardando) setForm(null); };

  const guardar = async () => {
    const esNuevo = !form.id;
    const faltan = camposVacios(form, { username: 'Usuario', nombre: 'Nombre completo' });
    if (faltan) { setErrorForm(faltan); return; }
    if (/\s/.test(form.username.trim())) { setErrorForm('El usuario no puede tener espacios.'); return; }
    if (esNuevo || form.password) {
      if (form.password.length < 8) { setErrorForm('La contraseña debe tener al menos 8 caracteres.'); return; }
      if (form.password !== form.confirmar) { setErrorForm('Las contraseñas no coinciden.'); return; }
    }
    if (form.rol !== 'ADMIN' && !Object.keys(form.permisos || {}).length) {
      setErrorForm('Asigne al menos un permiso a la cuenta.');
      return;
    }

    const datos = {
      nombre: form.nombre.trim(),
      rol: form.rol,
      estado: form.estado,
      ...(form.rol !== 'ADMIN' ? { permisos: form.permisos } : {}),
      ...(form.password ? { password: form.password } : {}),
    };
    if (esNuevo) datos.username = form.username.trim();

    setGuardando(true);
    setErrorForm('');
    try {
      const res = await apiFetch(esNuevo ? '/admin/usuarios' : `/admin/usuarios/${form.id}`, {
        method: esNuevo ? 'POST' : 'PATCH',
        body: JSON.stringify(datos),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      setForm(null);
      cargar();
      if (form.id === yo?.id) recargar();
    } catch (err) {
      setErrorForm(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const cambiarEstado = async (u) => {
    const bloquear = u.estado === 'ACTIVO';
    const texto = bloquear
      ? `¿Bloquear la cuenta «${u.username}»? No podrá iniciar sesión y se cerrarán sus sesiones abiertas.`
      : `¿Activar la cuenta «${u.username}»?`;
    if (!window.confirm(texto)) return;
    const res = await apiFetch(`/admin/usuarios/${u.id}`, {
      method: 'PATCH', body: JSON.stringify({ estado: bloquear ? 'BLOQUEADO' : 'ACTIVO' }),
    });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const eliminar = async (u) => {
    if (!window.confirm(`¿Eliminar la cuenta «${u.username}»? Dejará de poder entrar y desaparecerá de la lista. El nombre de usuario no podrá volver a usarse.`)) return;
    const res = await apiFetch(`/admin/usuarios/${u.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const hayFiltros = Boolean(filtros.search || filtros.rol || filtros.estado || hayRango(filtros.rango));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Usuarios</h1>
          <p>Cuentas de acceso y sus permisos específicos por módulo</p>
        </div>
        <div className="page-header-acciones">
          <button type="button" className="btn btn-primary" onClick={abrirNuevo} disabled={!catalogo.modulos.length}>
            <Plus size={18} /> Nuevo usuario
          </button>
        </div>
      </div>

      <div className="pestanas">
        {[{ id: 'cuentas', label: 'Cuentas', icon: UsersIcon }, { id: 'actividad', label: 'Actividad', icon: History }].map(t => (
          <button key={t.id} type="button" className={`btn ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(t.id)}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </div>

      {errorCarga && <div className="alerta-error" role="alert">{errorCarga}</div>}

      {tab === 'cuentas' && (
        <>
          <ResumenLista
            id="usuarios"
            titulo="Dashboard de usuarios"
            items={[
              { etiqueta: 'Cuentas', valor: formatoNumero(resumen.total), icono: UsersIcon },
              { etiqueta: 'Activas', valor: formatoNumero(resumen.activas), icono: UserCheck, tono: 'exito' },
              { etiqueta: 'Bloqueadas', valor: formatoNumero(resumen.bloqueadas), icono: UserX, tono: resumen.bloqueadas ? 'peligro' : 'neutro' },
              { etiqueta: 'Administradores', valor: formatoNumero(resumen.admins), icono: ShieldCheck, tono: 'violeta' },
              { etiqueta: 'Con permisos específicos', valor: formatoNumero(resumen.especificos), icono: KeyRound, tono: 'alerta' },
              { etiqueta: 'Ingresaron (30 días)', valor: formatoNumero(resumen.recientes), icono: Clock, tono: 'neutro' },
            ]}
          />

          <PanelFiltros
            total={`${filtrados.length} de ${usuarios.length}`}
            hayFiltros={hayFiltros}
            onLimpiar={() => { setFiltros({ search: '', rol: '', estado: '', rango: RANGO_VACIO, campoFecha: 'creado_en' }); setPage(0); }}
          >
            <CampoBusqueda valor={filtros.search} placeholder="Usuario o nombre..." onChange={v => { setFiltros({ ...filtros, search: v }); setPage(0); }} />
            <div className="form-group filtro-campo">
              <label className="form-label">Rol</label>
              <select className="form-control" value={filtros.rol} onChange={e => { setFiltros({ ...filtros, rol: e.target.value }); setPage(0); }}>
                <option value="">Todos</option>
                <option value="ADMIN">Administrador</option>
                <option value="ESTANDAR">Permisos específicos</option>
              </select>
            </div>
            <div className="form-group filtro-campo">
              <label className="form-label">Estado</label>
              <select className="form-control" value={filtros.estado} onChange={e => { setFiltros({ ...filtros, estado: e.target.value }); setPage(0); }}>
                <option value="">Todos</option>
                <option value="ACTIVO">Activo</option>
                <option value="BLOQUEADO">Bloqueado</option>
              </select>
            </div>
            <FiltroFechas
              valor={filtros.rango}
              onChange={rango => { setFiltros({ ...filtros, rango }); setPage(0); }}
              campos={CAMPOS_FECHA}
              campo={filtros.campoFecha}
              onCampoChange={campoFecha => setFiltros({ ...filtros, campoFecha })}
            />
          </PanelFiltros>

          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Rol / estado</th>
                    <th>Permisos</th>
                    <th>Creado</th>
                    <th>Último ingreso</th>
                    <th className="col-acciones">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {(cargando || pagina.filas.length === 0) && (
                    <FilaVacia columnas={6} cargando={cargando} texto="No hay cuentas para los filtros elegidos." />
                  )}
                  {pagina.filas.map(u => (
                    <tr key={u.id}>
                      <td className="col-texto">
                        <strong style={{ color: 'var(--primary-color)' }}>{u.username}</strong>
                        {u.id === yo?.id && <span className="text-muted"> (usted)</span>}
                        <span className="celda-secundaria">{u.nombre}</span>
                      </td>
                      <td>
                        <div className="chips" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                          <span className={`etiqueta-estado ${u.rol === 'ADMIN' ? 'etiqueta-estado--violeta' : 'etiqueta-estado--info'}`}>
                            {u.rol === 'ADMIN' ? 'Administrador' : 'Estándar'}
                          </span>
                          <EtiquetaEstado estado={u.estado} />
                        </div>
                      </td>
                      <td className="col-texto-largo"><ResumenPermisos usuario={u} modulos={catalogo.modulos} /></td>
                      <td className="col-fecha"><FechaCelda valor={u.creado_en} /></td>
                      <td className="col-fecha"><FechaCelda valor={u.ultimo_ingreso} vacio="Nunca" /></td>
                      <td className="col-acciones">
                        <div className="acciones-fila">
                          <button type="button" className="action-btn edit" title="Editar" onClick={() => abrirEditar(u)}><Edit2 size={16} /></button>
                          <button
                            type="button"
                            className="action-btn view"
                            title={u.estado === 'ACTIVO' ? 'Bloquear' : 'Activar'}
                            disabled={u.id === yo?.id}
                            onClick={() => cambiarEstado(u)}
                          >
                            {u.estado === 'ACTIVO' ? <Lock size={16} /> : <Unlock size={16} />}
                          </button>
                          <button type="button" className="action-btn delete" title="Eliminar" disabled={u.id === yo?.id} onClick={() => eliminar(u)}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtrados.length} unidad="cuentas" />
          </div>
        </>
      )}

      {tab === 'actividad' && (
        <>
          <PanelFiltros
            titulo="Filtros de actividad"
            total={`${actividadFiltrada.length} eventos`}
            hayFiltros={Boolean(filtrosActividad.search || hayRango(filtrosActividad.rango))}
            onLimpiar={() => { setFiltrosActividad({ search: '', rango: RANGO_VACIO }); setPageActividad(0); }}
          >
            <CampoBusqueda valor={filtrosActividad.search} placeholder="Quién, acción o cuenta..." onChange={v => { setFiltrosActividad({ ...filtrosActividad, search: v }); setPageActividad(0); }} />
            <FiltroFechas valor={filtrosActividad.rango} onChange={rango => { setFiltrosActividad({ ...filtrosActividad, rango }); setPageActividad(0); }} />
          </PanelFiltros>
          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>Cuenta</th><th>Detalle</th><th>IP</th></tr>
                </thead>
                <tbody>
                  {paginaActividad.filas.length === 0 && <FilaVacia columnas={6} texto="Sin actividad registrada para los filtros elegidos." />}
                  {paginaActividad.filas.map(e => (
                    <tr key={e.id}>
                      <td className="col-fecha"><FechaCelda valor={e.creado_en} /></td>
                      <td>{e.actor}</td>
                      <td><span className="chip">{(e.accion || '').replace(/_/g, ' ')}</span></td>
                      <td>{e.objetivo || '—'}</td>
                      <td className="col-texto-largo">{e.detalle || '—'}</td>
                      <td className="nowrap text-muted">{e.ip || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={paginaActividad.pagina} totalPaginas={paginaActividad.totalPaginas} onCambiar={setPageActividad} total={actividadFiltrada.length} unidad="eventos" />
          </div>
        </>
      )}

      {form && (
        <FormModal
          titulo={form.id ? `Editar usuario · ${form.username}` : 'Nuevo usuario'}
          subtitulo={form.rol === 'ADMIN' ? 'Un administrador puede todo, incluido administrar cuentas.' : 'Marque lo que esta cuenta puede hacer en cada módulo.'}
          onCerrar={cerrar}
          onSubmit={guardar}
          guardando={guardando}
          error={errorForm}
          ancho={860}
          textoGuardar={form.id ? 'Guardar cambios' : 'Crear usuario'}
        >
          <div className="form-seccion"><UserCog size={16} /> Datos de la cuenta</div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Usuario (para iniciar sesión)</label>
              <input
                className="form-control"
                required
                maxLength={50}
                pattern="\S+"
                title="Sin espacios"
                autoComplete="off"
                value={form.username}
                disabled={!!form.id}
                onChange={e => setForm({ ...form, username: e.target.value })}
              />
              {form.id && <span className="form-ayuda">El nombre de usuario no se puede cambiar.</span>}
            </div>
            <div className="form-group">
              <label className="form-label">Nombre completo</label>
              <input className="form-control" required maxLength={150} value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">{form.id ? 'Nueva contraseña' : 'Contraseña'}</label>
              <input
                type="password"
                className="form-control"
                required={!form.id}
                minLength={8}
                autoComplete="new-password"
                value={form.password}
                onChange={e => setForm({ ...form, password: e.target.value })}
              />
              <span className="form-ayuda">{form.id ? 'Déjela vacía para mantener la actual.' : 'Mínimo 8 caracteres.'}</span>
            </div>
            <div className="form-group">
              <label className="form-label">Confirmar contraseña</label>
              <input
                type="password"
                className="form-control"
                required={!form.id || !!form.password}
                minLength={8}
                autoComplete="new-password"
                value={form.confirmar}
                onChange={e => setForm({ ...form, confirmar: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Rol</label>
              <select
                className="form-control"
                required
                value={form.rol}
                disabled={form.id === yo?.id}
                onChange={e => setForm({ ...form, rol: e.target.value })}
              >
                <option value="ESTANDAR">Estándar (permisos específicos)</option>
                <option value="ADMIN">Administrador</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Estado</label>
              <select
                className="form-control"
                required
                value={form.estado}
                disabled={form.id === yo?.id}
                onChange={e => setForm({ ...form, estado: e.target.value })}
              >
                <option value="ACTIVO">Activo</option>
                <option value="BLOQUEADO">Bloqueado</option>
              </select>
            </div>
          </div>

          {form.rol !== 'ADMIN' && (
            <>
              <div className="form-seccion"><ShieldCheck size={16} /> Permisos específicos</div>
              <div className="plantillas-permisos">
                <span className="text-muted" style={{ fontSize: '0.82rem' }}>Plantillas:</span>
                {PLANTILLAS.map(p => (
                  <button key={p.nombre} type="button" className="btn btn-secondary btn-sm" onClick={() => setForm({ ...form, permisos: p.permisos(catalogo.modulos) })}>
                    {p.nombre}
                  </button>
                ))}
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setForm({ ...form, permisos: {} })}>Quitar todo</button>
              </div>
              <MatrizPermisos modulos={catalogo.modulos} valor={form.permisos} onChange={permisos => setForm({ ...form, permisos })} />
              <p className="form-ayuda" style={{ marginTop: 8 }}>
                «Eliminar / Anular» incluye anular atenciones (devuelve al almacén lo recetado) e inspecciones (devuelve lo repuesto).
                Marcar crear, editar o eliminar marca también «Ver».
              </p>
            </>
          )}
        </FormModal>
      )}
    </div>
  );
};

export default Usuarios;
