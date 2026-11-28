import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Select from 'react-select';
import {
  Plus, Trash2, Edit2, X, Package, Layers, Eye, ClipboardCheck, CheckCircle2, XCircle, AlertTriangle,
  CalendarClock, Ban,
} from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, hayRango, RANGO_VACIO, fechaLocalTexto, ymdDeFecha, ymdLocalDe, localYmdHoraAIso } from '../fecha';
import { usePermisos } from '../sesion';
import { EVENTO_INSPECCIONES } from '../components/Layout';
import FormModal, { camposVacios } from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { EtiquetaEstado, FechaCelda, FilaVacia } from '../components/Celdas';
import FiltrosAvanzadosBotiquin from '../components/FiltrosAvanzadosBotiquin';
import {
  UBICACIONES, EQUIPOS, selectStyles, selectPortalProps, emptyTipo, labelMedicamento, estadoBadgeStyle,
  resumenVehiculo, sortBotiquinesByCodigoDesc, listarNombresTipoEquipo, inspeccionadoEsteMes,
} from './botiquinShared';

const FILTROS_SERVIDOR = { search: '', tipo_equipo: '', area: '', ubicacion: '', empresa_id: '', equipo: '', estado: '' };
const CAMPOS_FECHA = [
  { valor: 'fecha_creacion', etiqueta: 'Fecha de creación' },
  { valor: 'ultima_inspeccion', etiqueta: 'Última inspección' },
];

const BOTIQUIN_VACIO = {
  id: null, codigo: '', fecha_creacion: '', tipo_botiquin_id: '', tipo_equipo: '', area: '', empresa_id: '',
  ubicacion: '', vehiculo: '', sinVehiculo: false, equipo: EQUIPOS[0], estado: 'ACTIVO',
};

const etiquetaVehiculo = (b) => b.vehiculo || resumenVehiculo({ marca: b.marca, modelo: b.modelo, serie: b.serie, placa: b.placa }) || '';

const avisarInspecciones = () => window.dispatchEvent(new Event(EVENTO_INSPECCIONES));

function DetalleCampo({ etiqueta, children, ancho = false }) {
  return (
    <div style={{ gridColumn: ancho ? '1 / -1' : undefined, minWidth: 0 }}>
      <div className="kpi-etiqueta" style={{ minHeight: 0, marginBottom: 4 }}>{etiqueta}</div>
      <div style={{ fontSize: '0.95rem', fontWeight: 500, color: '#e2e8f0', wordBreak: 'break-word' }}>{children || '—'}</div>
    </div>
  );
}

const Botiquin = () => {
  const navigate = useNavigate();
  const permisos = usePermisos('botiquines');
  const permisosInspeccion = usePermisos('inspecciones');
  const [tab, setTab] = useState('botiquines');
  const [botiquines, setBotiquines] = useState([]);
  const [tipos, setTipos] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [medicamentos, setMedicamentos] = useState([]);
  const [cargando, setCargando] = useState(true);

  const [filtros, setFiltros] = useState(FILTROS_SERVIDOR);
  const [rango, setRango] = useState(RANGO_VACIO);
  const [campoFecha, setCampoFecha] = useState('fecha_creacion');
  const [mensual, setMensual] = useState('');
  const [page, setPage] = useState(0);

  const [tipoFiltros, setTipoFiltros] = useState({ search: '', rango: RANGO_VACIO });

  const [formBotiquin, setFormBotiquin] = useState(null);
  const [formTipo, setFormTipo] = useState(null);
  const [insumoSel, setInsumoSel] = useState(null);
  const [insumoCantidad, setInsumoCantidad] = useState(1);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [ver, setVer] = useState(null);

  const cargarTipos = useCallback(() => {
    apiJson('/tipos_botiquin/').then(data => setTipos(data || [])).catch(() => setTipos([]));
  }, []);

  // Los filtros avanzados se resuelven en el servidor, igual que antes.
  const cargarBotiquines = useCallback(() => {
    setCargando(true);
    const params = new URLSearchParams();
    Object.entries(filtros).forEach(([k, v]) => { if (v) params.append(k, v); });
    const q = params.toString();
    apiJson(`/botiquines/${q ? `?${q}` : ''}`)
      .then(data => setBotiquines(sortBotiquinesByCodigoDesc(data || [])))
      .catch(() => setBotiquines([]))
      .finally(() => setCargando(false));
  }, [filtros]);

  useEffect(() => {
    apiJson('/empresas/').then(data => setEmpresas(data || [])).catch(() => setEmpresas([]));
    apiJson('/medicamentos/').then(data => setMedicamentos(data || [])).catch(() => setMedicamentos([]));
    cargarTipos();
  }, [cargarTipos]);

  useEffect(() => { cargarBotiquines(); }, [cargarBotiquines]);

  const empresaOptions = useMemo(
    () => empresas.map(e => ({ value: String(e.id), label: `${e.nombre}${e.ruc ? ` (${e.ruc})` : ''}` })),
    [empresas]
  );
  const tipoOptions = useMemo(
    () => tipos.map(t => ({ value: String(t.id), label: `${t.codigo ? `${t.codigo} · ` : ''}${t.nombre} (${(t.insumos || []).length} insumos)` })),
    [tipos]
  );
  const tipoEquipoNombres = useMemo(() => listarNombresTipoEquipo({ tipos }), [tipos]);
  const insumoOptions = useMemo(() => [...medicamentos]
    .sort((a, b) => ((a.tipo || '').toUpperCase() === 'INSUMO' ? 0 : 1) - ((b.tipo || '').toUpperCase() === 'INSUMO' ? 0 : 1)
      || (a.nombre || '').localeCompare(b.nombre || ''))
    .map(m => ({ value: String(m.id), label: labelMedicamento(m) })), [medicamentos]);

  const filtrados = useMemo(() => botiquines.filter(b => {
    if (mensual === 'pendiente' && ((b.estado || 'ACTIVO') !== 'ACTIVO' || inspeccionadoEsteMes(b))) return false;
    if (mensual === 'al_dia' && !inspeccionadoEsteMes(b)) return false;
    return enRango(b[campoFecha], rango);
  }), [botiquines, mensual, campoFecha, rango]);

  const resumen = useMemo(() => {
    const activos = filtrados.filter(b => (b.estado || 'ACTIVO') === 'ACTIVO');
    return {
      total: filtrados.length,
      activos: activos.length,
      inactivos: filtrados.length - activos.length,
      alDia: activos.filter(inspeccionadoEsteMes).length,
      pendientes: activos.filter(b => !inspeccionadoEsteMes(b)).length,
      nunca: activos.filter(b => !b.ultima_inspeccion).length,
      porTipo: contarPor(filtrados, b => b.tipo_botiquin?.nombre || b.tipo_equipo),
      porEmpresa: contarPor(filtrados, b => b.empresa?.nombre),
    };
  }, [filtrados]);

  const tiposFiltrados = useMemo(() => {
    const q = tipoFiltros.search.trim().toLowerCase();
    return tipos.filter(t => (!q || `${t.codigo || ''} ${t.nombre}`.toLowerCase().includes(q)) && enRango(t.created_at, tipoFiltros.rango));
  }, [tipos, tipoFiltros]);

  const usoPorTipo = useMemo(() => {
    const conteo = {};
    botiquines.forEach(b => { if (b.tipo_botiquin_id) conteo[b.tipo_botiquin_id] = (conteo[b.tipo_botiquin_id] || 0) + 1; });
    return conteo;
  }, [botiquines]);

  const pagina = paginar(filtrados, page);

  // --- Tipos ----------------------------------------------------------------
  const abrirTipo = (t = null) => {
    setError('');
    setInsumoSel(null);
    setInsumoCantidad(1);
    setFormTipo(t ? {
      id: t.id, codigo: t.codigo || '', nombre: t.nombre || '',
      insumos: (t.insumos || []).map(i => ({
        medicamento_id: String(i.medicamento_id), cantidad: i.cantidad || 1,
        label: i.medicamento ? labelMedicamento(i.medicamento) : String(i.medicamento_id),
      })),
    } : { ...emptyTipo, insumos: [] });
  };

  const agregarInsumo = () => {
    if (!insumoSel) return;
    const cantidad = Math.max(1, parseInt(insumoCantidad, 10) || 1);
    setFormTipo(prev => {
      const existe = prev.insumos.find(i => i.medicamento_id === insumoSel.value);
      return {
        ...prev,
        insumos: existe
          ? prev.insumos.map(i => (i.medicamento_id === insumoSel.value ? { ...i, cantidad: i.cantidad + cantidad } : i))
          : [...prev.insumos, { medicamento_id: insumoSel.value, cantidad, label: insumoSel.label }],
      };
    });
    setInsumoSel(null);
    setInsumoCantidad(1);
  };

  const guardarTipo = async () => {
    if (!formTipo.nombre.trim()) { setError('Ingrese el nombre del tipo de botiquín.'); return; }
    if (!formTipo.insumos.length) { setError('Agregue al menos un insumo: es la lista que se revisa en cada inspección.'); return; }
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(formTipo.id ? `/tipos_botiquin/${formTipo.id}` : '/tipos_botiquin/', {
        method: formTipo.id ? 'PUT' : 'POST',
        body: JSON.stringify({
          codigo: formTipo.codigo.trim() || null,
          nombre: formTipo.nombre.trim(),
          insumos: formTipo.insumos.map(i => ({ medicamento_id: i.medicamento_id, cantidad: i.cantidad })),
        }),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      setFormTipo(null);
      cargarTipos();
      cargarBotiquines();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const eliminarTipo = async (t) => {
    if (!window.confirm(`¿Eliminar el tipo de botiquín «${t.nombre}»?`)) return;
    const res = await apiFetch(`/tipos_botiquin/${t.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargarTipos();
  };

  // --- Botiquines -------------------------------------------------------------
  const abrirBotiquin = (b = null) => {
    setError('');
    if (!b) {
      setFormBotiquin({ ...BOTIQUIN_VACIO, fecha_creacion: ymdDeFecha(new Date()) });
      return;
    }
    const vehiculo = etiquetaVehiculo(b);
    setFormBotiquin({
      id: b.id,
      codigo: b.codigo || '',
      fecha_creacion: ymdLocalDe(b.fecha_creacion || b.created_at) || ymdDeFecha(new Date()),
      tipo_botiquin_id: b.tipo_botiquin_id ? String(b.tipo_botiquin_id) : '',
      tipo_equipo: b.tipo_equipo || b.tipo_botiquin?.nombre || '',
      area: b.area || '',
      empresa_id: b.empresa_id ? String(b.empresa_id) : '',
      ubicacion: b.ubicacion || '',
      vehiculo,
      sinVehiculo: !vehiculo,
      equipo: b.equipo || EQUIPOS[0],
      estado: b.estado || 'ACTIVO',
    });
  };

  const guardarBotiquin = async () => {
    const f = formBotiquin;
    const faltan = camposVacios(f, {
      fecha_creacion: 'Fecha de creación', empresa_id: 'Empresa', ubicacion: 'Ubicación',
      tipo_botiquin_id: 'Tipo de botiquín', tipo_equipo: 'Tipo de equipo', area: 'Área', equipo: 'Equipo',
      ...(f.sinVehiculo ? {} : { vehiculo: 'Vehículo' }),
    });
    if (faltan) { setError(faltan); return; }
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(f.id ? `/botiquines/${f.id}` : '/botiquines/', {
        method: f.id ? 'PUT' : 'POST',
        body: JSON.stringify({
          codigo: f.codigo.trim() || null,
          tipo_botiquin_id: f.tipo_botiquin_id,
          tipo_equipo: f.tipo_equipo,
          area: f.area.trim(),
          empresa_id: f.empresa_id,
          ubicacion: f.ubicacion,
          mapa_url: null, marca: null, modelo: null, serie: null, placa: null,
          vehiculo: f.sinVehiculo ? null : f.vehiculo.trim(),
          equipo: f.equipo,
          estado: f.estado,
          // Mediodia local: la fecha no se corre de dia al pasar a UTC.
          fecha_creacion: localYmdHoraAIso(f.fecha_creacion, '12:00'),
        }),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      setFormBotiquin(null);
      cargarBotiquines();
      avisarInspecciones();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const eliminarBotiquin = async (b) => {
    if (!window.confirm(`¿Eliminar el botiquín ${b.codigo || ''}?`)) return;
    const res = await apiFetch(`/botiquines/${b.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargarBotiquines();
    avisarInspecciones();
  };

  const hayFiltros = Boolean(Object.values(filtros).some(Boolean) || hayRango(rango) || mensual);
  const limpiar = () => { setFiltros(FILTROS_SERVIDOR); setRango(RANGO_VACIO); setMensual(''); setPage(0); };
  const conAcciones = true;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Botiquines</h1>
          <p>Botiquín · tipos (lista de insumos) y equipos registrados. Cada botiquín activo se inspecciona una vez al mes.</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => abrirTipo()}><Layers size={18} /> Nuevo tipo</button>
              <button type="button" className="btn btn-primary" onClick={() => abrirBotiquin()}><Plus size={18} /> Nuevo botiquín</button>
            </>
          )}
        </div>
      </div>

      <div className="pestanas">
        {[{ id: 'botiquines', label: 'Botiquines', icon: Package }, { id: 'tipos', label: 'Tipos de botiquín', icon: Layers }].map(t => (
          <button key={t.id} type="button" className={`btn ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(t.id)}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'botiquines' && (
        <>
          <ResumenLista
            id="botiquines"
            titulo="Dashboard de botiquines"
            items={[
              { etiqueta: 'Botiquines', valor: formatoNumero(resumen.total), icono: Package },
              { etiqueta: 'Activos', valor: formatoNumero(resumen.activos), icono: CheckCircle2, tono: 'exito' },
              { etiqueta: 'Inactivos', valor: formatoNumero(resumen.inactivos), icono: XCircle, tono: 'neutro' },
              {
                etiqueta: 'Inspeccionados este mes', valor: formatoNumero(resumen.alDia), icono: ClipboardCheck, tono: 'exito',
                onClick: () => { setMensual('al_dia'); setPage(0); },
              },
              {
                etiqueta: 'Pendientes este mes', valor: formatoNumero(resumen.pendientes), icono: CalendarClock,
                tono: resumen.pendientes ? 'alerta' : 'exito', detalle: 'Activos sin inspección del mes',
                onClick: () => { setMensual('pendiente'); setPage(0); },
              },
              { etiqueta: 'Nunca inspeccionados', valor: formatoNumero(resumen.nunca), icono: AlertTriangle, tono: resumen.nunca ? 'peligro' : 'exito' },
            ]}
          >
            <TopLista titulo="Botiquines por tipo" datos={resumen.porTipo} />
            <TopLista titulo="Botiquines por empresa" datos={resumen.porEmpresa} />
          </ResumenLista>

          <FiltrosAvanzadosBotiquin
            filters={filtros}
            onChange={f => { setFiltros(f); setPage(0); }}
            empresaOptions={empresaOptions}
            tipoEquipoNombres={tipoEquipoNombres}
            total={`${formatoNumero(filtrados.length)} botiquines`}
            hayFiltros={hayFiltros}
            onLimpiar={limpiar}
            extras={(
              <>
                <div className="form-group filtro-campo">
                  <label className="form-label">Inspección del mes</label>
                  <select className="form-control" value={mensual} onChange={e => { setMensual(e.target.value); setPage(0); }}>
                    <option value="">Todos</option>
                    <option value="pendiente">Pendientes</option>
                    <option value="al_dia">Al día</option>
                  </select>
                </div>
                <FiltroFechas
                  valor={rango}
                  onChange={r => { setRango(r); setPage(0); }}
                  campos={CAMPOS_FECHA}
                  campo={campoFecha}
                  onCampoChange={setCampoFecha}
                />
              </>
            )}
          />

          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Empresa</th>
                    <th>Vehículo</th>
                    <th>Ubicación / área</th>
                    <th>Estado</th>
                    <th>Última inspección</th>
                    {conAcciones && <th className="col-acciones">Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {(cargando || pagina.filas.length === 0) && (
                    <FilaVacia columnas={7} cargando={cargando} texto="Sin botiquines para los filtros elegidos." />
                  )}
                  {pagina.filas.map(b => {
                    const activo = (b.estado || 'ACTIVO') === 'ACTIVO';
                    const alDia = inspeccionadoEsteMes(b);
                    return (
                      <tr key={b.id}>
                        <td className="col-codigo">
                          {b.codigo || '—'}
                          <span className="celda-secundaria" style={{ fontWeight: 400 }}>{b.tipo_botiquin?.nombre || b.tipo_equipo}</span>
                        </td>
                        <td className="col-texto">{b.empresa?.nombre || <span className="text-muted">—</span>}</td>
                        <td className="col-texto">{etiquetaVehiculo(b) || <span className="text-muted">No aplica</span>}</td>
                        <td>
                          {b.ubicacion || '—'}
                          <span className="celda-secundaria">{b.area || '—'}</span>
                        </td>
                        <td><EtiquetaEstado estado={b.estado} /></td>
                        <td className="col-fecha">
                          <FechaCelda valor={b.ultima_inspeccion} vacio="Nunca" />
                          {activo && (
                            <span className={`etiqueta-estado ${alDia ? 'etiqueta-estado--exito' : 'etiqueta-estado--alerta'}`} style={{ marginTop: 4 }}>
                              {alDia ? 'Al día' : 'Pendiente'}
                            </span>
                          )}
                        </td>
                        <td className="col-acciones">
                          <div className="acciones-fila">
                            {permisosInspeccion.crear && activo && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                title="Registrar inspección"
                                onClick={() => navigate(`/inspeccion?botiquin_id=${encodeURIComponent(b.id)}`)}
                              >
                                <ClipboardCheck size={14} /> Inspeccionar
                              </button>
                            )}
                            <button type="button" className="action-btn view" title="Ver" onClick={() => setVer(b)}><Eye size={16} /></button>
                            {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrirBotiquin(b)}><Edit2 size={16} /></button>}
                            {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminarBotiquin(b)}><Trash2 size={16} /></button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtrados.length} unidad="botiquines" />
          </div>
        </>
      )}

      {tab === 'tipos' && (
        <>
          <ResumenLista
            id="tipos-botiquin"
            titulo="Dashboard de tipos de botiquín"
            items={[
              { etiqueta: 'Tipos', valor: formatoNumero(tiposFiltrados.length), icono: Layers },
              {
                etiqueta: 'Insumos por tipo (promedio)', icono: Package, tono: 'violeta',
                valor: tiposFiltrados.length
                  ? (tiposFiltrados.reduce((s, t) => s + (t.insumos || []).length, 0) / tiposFiltrados.length).toFixed(1)
                  : '0',
              },
              {
                etiqueta: 'Sin insumos', icono: Ban, valor: formatoNumero(tiposFiltrados.filter(t => !(t.insumos || []).length).length),
                tono: tiposFiltrados.some(t => !(t.insumos || []).length) ? 'alerta' : 'exito',
              },
              {
                etiqueta: 'Sin uso', icono: XCircle, tono: 'neutro', detalle: 'Ningún botiquín los usa',
                valor: formatoNumero(tiposFiltrados.filter(t => !usoPorTipo[t.id]).length),
              },
            ]}
          />
          <PanelFiltros
            total={`${tiposFiltrados.length} tipos`}
            hayFiltros={Boolean(tipoFiltros.search || hayRango(tipoFiltros.rango))}
            onLimpiar={() => setTipoFiltros({ search: '', rango: RANGO_VACIO })}
          >
            <CampoBusqueda valor={tipoFiltros.search} placeholder="Código o nombre..." onChange={search => setTipoFiltros({ ...tipoFiltros, search })} />
            <FiltroFechas etiqueta="Fecha de registro" valor={tipoFiltros.rango} onChange={r => setTipoFiltros({ ...tipoFiltros, rango: r })} />
          </PanelFiltros>
          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nombre</th>
                    <th>Insumos</th>
                    <th className="col-num">Botiquines</th>
                    <th>Registro</th>
                    {(permisos.editar || permisos.eliminar) && <th className="col-acciones">Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {tiposFiltrados.length === 0 && <FilaVacia columnas={6} texto="Sin tipos de botiquín. Cree uno para usarlo al registrar botiquines." />}
                  {tiposFiltrados.map(t => (
                    <tr key={t.id}>
                      <td className="col-codigo">{t.codigo || '—'}</td>
                      <td className="col-texto">{t.nombre}</td>
                      <td className="col-texto-largo">
                        {(t.insumos || []).length
                          ? <div className="chips">{t.insumos.map(i => <span key={i.id || i.medicamento_id} className="chip">{i.medicamento?.nombre || i.medicamento_id} ×{i.cantidad}</span>)}</div>
                          : <span className="text-muted">Sin insumos</span>}
                      </td>
                      <td className="col-num">{usoPorTipo[t.id] || 0}</td>
                      <td className="col-fecha"><FechaCelda valor={t.created_at} sinHora /></td>
                      {(permisos.editar || permisos.eliminar) && (
                        <td className="col-acciones">
                          <div className="acciones-fila">
                            {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrirTipo(t)}><Edit2 size={16} /></button>}
                            {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminarTipo(t)}><Trash2 size={16} /></button>}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {ver && (
        <div className="modal-overlay" onClick={() => setVer(null)}>
          <div className="modal-content form-modal" style={{ maxWidth: 720 }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ minWidth: 0 }}>
                <h3>Detalle del botiquín</h3>
                <p className="modal-subtitulo">{ver.codigo || 'Sin código'}{ver.tipo_botiquin?.nombre ? ` · ${ver.tipo_botiquin.nombre}` : ''}</p>
              </div>
              <button className="close-btn" type="button" aria-label="Cerrar" onClick={() => setVer(null)}><X size={22} /></button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18, gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1.15rem', fontWeight: 700 }}>{ver.codigo || '—'}</span>
                <span style={{ ...estadoBadgeStyle((ver.estado || 'ACTIVO') === 'ACTIVO') }}>{ver.estado || 'ACTIVO'}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '16px', marginBottom: 20 }}>
                <DetalleCampo etiqueta="Fecha de creación">{ver.fecha_creacion ? fechaLocalTexto(ver.fecha_creacion) : '—'}</DetalleCampo>
                <DetalleCampo etiqueta="Tipo de botiquín">{ver.tipo_botiquin?.nombre}</DetalleCampo>
                <DetalleCampo etiqueta="Tipo de equipo">{ver.tipo_equipo}</DetalleCampo>
                <DetalleCampo etiqueta="Empresa">{ver.empresa?.nombre}</DetalleCampo>
                <DetalleCampo etiqueta="Ubicación">{ver.ubicacion}</DetalleCampo>
                <DetalleCampo etiqueta="Área">{ver.area}</DetalleCampo>
                <DetalleCampo etiqueta="Vehículo">{etiquetaVehiculo(ver) || 'No aplica'}</DetalleCampo>
                <DetalleCampo etiqueta="Equipo">{ver.equipo}</DetalleCampo>
                <DetalleCampo etiqueta="Última inspección">{ver.ultima_inspeccion ? fechaLocalTexto(ver.ultima_inspeccion) : 'Nunca'}</DetalleCampo>
              </div>
              <div className="form-seccion">Insumos del tipo ({(ver.tipo_botiquin?.insumos || []).length})</div>
              <div className="table-container" style={{ border: '1px solid var(--border-color)', borderRadius: 12 }}>
                <table className="table">
                  <thead><tr><th>Código</th><th>Insumo / medicamento</th><th className="col-num">Cantidad</th></tr></thead>
                  <tbody>
                    {(ver.tipo_botiquin?.insumos || []).length === 0 && <FilaVacia columnas={3} texto="Sin insumos definidos en el tipo de botiquín." />}
                    {(ver.tipo_botiquin?.insumos || []).map(i => (
                      <tr key={i.id || i.medicamento_id}>
                        <td className="col-codigo">{i.medicamento?.codigo || '—'}</td>
                        <td>
                          {i.medicamento?.nombre || i.medicamento_id}
                          <span className="celda-secundaria">{[i.medicamento?.presentacion, i.medicamento?.tipo].filter(Boolean).join(' · ')}</span>
                        </td>
                        <td className="col-num" style={{ fontWeight: 700 }}>{i.cantidad || 1}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setVer(null)}><X size={16} /> Cerrar</button>
              {permisos.editar && (
                <button type="button" className="btn btn-primary" onClick={() => { const b = ver; setVer(null); abrirBotiquin(b); }}>
                  <Edit2 size={16} /> Editar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {formTipo && (
        <FormModal
          titulo={formTipo.id ? 'Editar tipo de botiquín' : 'Nuevo tipo de botiquín'}
          subtitulo="La lista de insumos es la que se revisa en cada inspección de los botiquines de este tipo."
          onCerrar={() => !guardando && setFormTipo(null)}
          onSubmit={guardarTipo}
          guardando={guardando}
          error={error}
          ancho={700}
        >
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Código</label>
              <input className="form-control" maxLength={50} value={formTipo.codigo} placeholder="Automático (TB-0001)"
                     onChange={e => setFormTipo({ ...formTipo, codigo: e.target.value })} />
              <span className="form-ayuda">Si lo deja vacío se asigna el siguiente correlativo.</span>
            </div>
            <div className="form-group">
              <label className="form-label">Nombre</label>
              <input required maxLength={150} className="form-control" value={formTipo.nombre} placeholder="Ej. Botiquín de vehículo estándar"
                     onChange={e => setFormTipo({ ...formTipo, nombre: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label requerido">Insumos</label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'stretch' }}>
              <div style={{ flex: '1 1 260px', minWidth: 220 }}>
                <Select styles={selectStyles} {...selectPortalProps} options={insumoOptions} value={insumoSel} onChange={setInsumoSel}
                        placeholder="Buscar medicamento o insumo..." noOptionsMessage={() => 'Sin resultados'} />
              </div>
              <input type="number" min={1} className="form-control" style={{ width: 90 }} value={insumoCantidad}
                     onChange={e => setInsumoCantidad(e.target.value)} aria-label="Cantidad" />
              <button type="button" className="btn btn-primary btn-sm" onClick={agregarInsumo} disabled={!insumoSel}><Plus size={16} /> Agregar</button>
            </div>
            {formTipo.insumos.length > 0 ? (
              <div className="table-container" style={{ marginTop: 12, border: '1px solid var(--border-color)', borderRadius: 12 }}>
                <table className="table">
                  <thead><tr><th>Insumo</th><th className="col-num">Cantidad</th><th className="col-acciones" /></tr></thead>
                  <tbody>
                    {formTipo.insumos.map(i => (
                      <tr key={i.medicamento_id}>
                        <td>{i.label}</td>
                        <td className="col-num">
                          <input type="number" min={1} className="form-control" style={{ width: 80, padding: '6px 8px', textAlign: 'right' }}
                                 value={i.cantidad}
                                 onChange={e => setFormTipo(prev => ({
                                   ...prev,
                                   insumos: prev.insumos.map(x => (x.medicamento_id === i.medicamento_id ? { ...x, cantidad: Math.max(1, parseInt(e.target.value, 10) || 1) } : x)),
                                 }))} />
                        </td>
                        <td className="col-acciones">
                          <button type="button" className="action-btn delete" title="Quitar"
                                  onClick={() => setFormTipo(prev => ({ ...prev, insumos: prev.insumos.filter(x => x.medicamento_id !== i.medicamento_id) }))}>
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="form-ayuda" style={{ marginTop: 10 }}>Añada los medicamentos e insumos que componen este tipo.</p>
            )}
          </div>
        </FormModal>
      )}

      {formBotiquin && (
        <FormModal
          titulo={formBotiquin.id ? 'Editar botiquín' : 'Nuevo botiquín'}
          onCerrar={() => !guardando && setFormBotiquin(null)}
          onSubmit={guardarBotiquin}
          guardando={guardando}
          error={error}
          ancho={720}
        >
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Código</label>
              <input className="form-control" maxLength={50} value={formBotiquin.codigo} placeholder="Automático (BOT-0001)"
                     onChange={e => setFormBotiquin({ ...formBotiquin, codigo: e.target.value })} />
              <span className="form-ayuda">Si lo deja vacío se asigna el siguiente correlativo.</span>
            </div>
            <div className="form-group">
              <label className="form-label">Fecha de creación</label>
              <input required type="date" max={ymdDeFecha(new Date())} className="form-control" value={formBotiquin.fecha_creacion}
                     onChange={e => setFormBotiquin({ ...formBotiquin, fecha_creacion: e.target.value })} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Empresa</label>
              <Select styles={selectStyles} {...selectPortalProps} required options={empresaOptions} isClearable
                      placeholder="Buscar y seleccionar empresa..."
                      value={empresaOptions.find(o => o.value === formBotiquin.empresa_id) || null}
                      onChange={opt => setFormBotiquin({ ...formBotiquin, empresa_id: opt ? opt.value : '' })}
                      noOptionsMessage={() => 'Sin resultados'} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Tipo de botiquín</label>
              <Select styles={selectStyles} {...selectPortalProps} required options={tipoOptions}
                      placeholder="Buscar tipo de botiquín..."
                      value={tipoOptions.find(o => o.value === formBotiquin.tipo_botiquin_id) || null}
                      onChange={opt => {
                        const tipo = tipos.find(t => String(t.id) === (opt ? opt.value : ''));
                        setFormBotiquin({
                          ...formBotiquin,
                          tipo_botiquin_id: opt ? opt.value : '',
                          tipo_equipo: tipo?.nombre || formBotiquin.tipo_equipo,
                        });
                      }}
                      noOptionsMessage={() => 'Sin tipos. Créelo en la pestaña Tipos de botiquín'} />
            </div>
            <div className="form-group">
              <label className="form-label">Tipo de equipo de emergencia</label>
              <select required className="form-control" value={formBotiquin.tipo_equipo}
                      onChange={e => setFormBotiquin({ ...formBotiquin, tipo_equipo: e.target.value })}>
                <option value="">Seleccione...</option>
                {listarNombresTipoEquipo({ tipos, extras: formBotiquin.id ? [formBotiquin.tipo_equipo] : [] }).map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Equipo</label>
              <select required className="form-control" value={formBotiquin.equipo}
                      onChange={e => setFormBotiquin({ ...formBotiquin, equipo: e.target.value })}>
                {EQUIPOS.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Ubicación</label>
              <select required className="form-control" value={formBotiquin.ubicacion}
                      onChange={e => setFormBotiquin({ ...formBotiquin, ubicacion: e.target.value })}>
                <option value="">Seleccione...</option>
                {UBICACIONES.map(o => <option key={o} value={o}>{o}</option>)}
                {formBotiquin.ubicacion && !UBICACIONES.includes(formBotiquin.ubicacion) && <option value={formBotiquin.ubicacion}>{formBotiquin.ubicacion}</option>}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Área</label>
              <input required maxLength={150} className="form-control" value={formBotiquin.area} placeholder="Digite el área"
                     onChange={e => setFormBotiquin({ ...formBotiquin, area: e.target.value })} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Vehículo</label>
              <input required={!formBotiquin.sinVehiculo} disabled={formBotiquin.sinVehiculo} maxLength={200} className="form-control"
                     value={formBotiquin.sinVehiculo ? '' : formBotiquin.vehiculo}
                     placeholder={formBotiquin.sinVehiculo ? 'No aplica: botiquín fijo de área' : 'Ej. Toyota Hilux · Serie … · Placa …'}
                     onChange={e => setFormBotiquin({ ...formBotiquin, vehiculo: e.target.value })} />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: '0.86rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <input type="checkbox" checked={formBotiquin.sinVehiculo}
                       onChange={e => setFormBotiquin({ ...formBotiquin, sinVehiculo: e.target.checked })} />
                No está en un vehículo (botiquín fijo)
              </label>
            </div>
            <div className="form-group">
              <label className="form-label">Estado</label>
              <select required className="form-control" value={formBotiquin.estado}
                      onChange={e => setFormBotiquin({ ...formBotiquin, estado: e.target.value })}>
                <option value="ACTIVO">Activo</option>
                <option value="INACTIVO">Inactivo</option>
              </select>
              <span className="form-ayuda">Solo los activos deben inspeccionarse cada mes.</span>
            </div>
          </div>
        </FormModal>
      )}
    </div>
  );
};

export default Botiquin;
