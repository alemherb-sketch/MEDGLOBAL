import { useCallback, useEffect, useMemo, useState } from 'react';
import Select from 'react-select';
import AsyncSelect from 'react-select/async';
import {
  Plus, Trash2, Edit2, Eye, Stethoscope, Users, CalendarCheck, Pill, Ambulance, Info,
} from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import {
  enRango, fechaLocalYmd, hayRango, localYmdHoraAIso, RANGO_VACIO, rangoDePeriodo, ymdDeFecha,
} from '../fecha';
import { usePermisos } from '../sesion';
import FormModal from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { FechaCelda, FilaVacia } from '../components/Celdas';
import AtencionFicha, { EstilosImpresionAtencion } from '../components/AtencionFicha';
import { selectPortalProps, selectStyles } from './botiquinShared';

const DESTINOS = [
  'Alta a su puesto',
  'Observación en tópico',
  'Descanso en habitación',
  'Referencia Centro de Salud',
  'Referencia clínica SCTR',
];

const FUNCIONES = [
  ['apetito', 'Apetito'], ['sed', 'Sed'], ['sueno', 'Sueño'],
  ['estado_animo', 'Estado de ánimo'], ['orina', 'Orina'], ['deposiciones', 'Deposiciones'],
];
const SIGNOS = [
  ['presion_arterial', 'Presión arterial', 'Ej. 120/80'], ['frec_cardiaca', 'Frec. cardiaca', 'lpm'],
  ['frec_respiratoria', 'Frec. respiratoria', 'rpm'], ['temperatura', 'Temperatura', '°C'],
  ['spo2', 'SpO2', '%'], ['peso', 'Peso', 'kg'], ['talla', 'Talla', 'm'],
];

const FUNCIONES_VACIAS = Object.fromEntries(FUNCIONES.map(([k]) => [k, '']));
const SIGNOS_VACIOS = Object.fromEntries(SIGNOS.map(([k]) => [k, '']));

// El formulario CIE-10 guarda en diagnostico_1/2/3. `diagnostico` es el
// campo legado de fichas anteriores; si solo se mira ese, la lista sale
// "No registrado" aunque el CIE-10 sí esté.
const textoDiagnostico = (a) => (a?.diagnostico_1 || a?.diagnostico || '').trim();

const leerJson = (valor, vacio) => {
  if (!valor) return { ...vacio };
  if (typeof valor === 'object') return { ...vacio, ...valor };
  try { return { ...vacio, ...JSON.parse(valor) }; } catch { return { ...vacio }; }
};

const horaActual = () => new Date().toTimeString().substring(0, 5);

const formVacio = () => ({
  id: null, folio: null, dia: ymdDeFecha(new Date()), hora_ingreso: horaActual(),
  trabajador_id: '', sistema_id: '', clasificacion_id: '', personal_salud_id: '', cita_id: '',
  edad: '', residencia: '', empresa_id: '', cargo: '', descripcion: '',
  funciones_biologicas: { ...FUNCIONES_VACIAS }, signos_vitales: { ...SIGNOS_VACIOS },
  examen_fisico: '', examenes_auxiliares: '', codigo_diagnostico: '', diagnostico: '',
  diagnostico_1: '', diagnostico_2: '', diagnostico_3: '',
  destino: '', sede_atencion: '', observaciones: '', tratamiento: '', medicamentos: [], recetaOriginal: {},
});

const FILTROS_VACIOS = { search: '', empresa_id: '', sistema_id: '', destino: '', personal_salud_id: '', rango: RANGO_VACIO };

const edadDesde = (fechaNacimiento) => {
  if (!fechaNacimiento) return '';
  const [y, m, d] = String(fechaNacimiento).split('-').map(Number);
  if (!y || !m || !d) return '';
  const hoy = new Date();
  let edad = hoy.getFullYear() - y;
  if (hoy.getMonth() + 1 < m || (hoy.getMonth() + 1 === m && hoy.getDate() < d)) edad -= 1;
  return edad >= 0 && edad < 120 ? String(edad) : '';
};

const opcionDiagnostico = (texto) => (texto ? { label: texto, value: texto } : null);

const Atenciones = () => {
  const permisos = usePermisos('atenciones');
  const [atenciones, setAtenciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [trabajadores, setTrabajadores] = useState([]);
  const [sistemas, setSistemas] = useState([]);
  const [contingencias, setContingencias] = useState([]);
  const [personalSalud, setPersonalSalud] = useState([]);
  const [medicamentos, setMedicamentos] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [obras, setObras] = useState([]);

  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [ver, setVer] = useState(null);

  const cargarAtenciones = useCallback(() => {
    setCargando(true);
    apiJson('/atenciones/')
      .then(d => setAtenciones(d || []))
      .catch(() => setAtenciones([]))
      .finally(() => setCargando(false));
  }, []);

  const cargarMedicamentos = useCallback(() => {
    apiJson('/medicamentos/').then(d => setMedicamentos(d || [])).catch(() => setMedicamentos([]));
  }, []);

  useEffect(() => {
    cargarAtenciones();
    cargarMedicamentos();
    apiJson('/trabajadores/?limit=100000').then(d => setTrabajadores(d || [])).catch(() => setTrabajadores([]));
    apiJson('/sistemas/').then(d => setSistemas(d || [])).catch(() => setSistemas([]));
    apiJson('/clasificaciones/').then(d => setContingencias(d || [])).catch(() => setContingencias([]));
    apiJson('/personal_salud/').then(d => setPersonalSalud(d || [])).catch(() => setPersonalSalud([]));
    apiJson('/empresas/').then(d => setEmpresas(d || [])).catch(() => setEmpresas([]));
    apiJson('/obras/').then(d => setObras(Array.isArray(d) ? d : [])).catch(() => setObras([]));
  }, [cargarAtenciones, cargarMedicamentos]);

  const cambiarFiltros = (cambios) => { setFiltros(prev => ({ ...prev, ...cambios })); setPage(0); };

  // --- Listado --------------------------------------------------------------
  const filtradas = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    return atenciones.filter(a => {
      if (q) {
        const texto = [
          a.folio, a.trabajador && `${a.trabajador.nombre} ${a.trabajador.apellidos} ${a.trabajador.dni}`,
          a.sistema?.nombre, a.clasificacion?.nombre, a.descripcion, textoDiagnostico(a), a.diagnostico_2, a.diagnostico_3,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!texto.includes(q)) return false;
      }
      if (filtros.empresa_id && String(a.empresa_id || a.empresa?.id || '') !== filtros.empresa_id) return false;
      if (filtros.sistema_id && String(a.sistema_id || '') !== filtros.sistema_id) return false;
      if (filtros.destino && (a.destino || '') !== filtros.destino) return false;
      if (filtros.personal_salud_id && String(a.personal_salud_id || '') !== filtros.personal_salud_id) return false;
      return enRango(a.fecha, filtros.rango);
    });
  }, [atenciones, filtros]);

  const resumen = useMemo(() => {
    const hoy = rangoDePeriodo('hoy');
    const conReceta = filtradas.filter(a => (a.medicamentos || []).length);
    return {
      total: filtradas.length,
      pacientes: new Set(filtradas.map(a => a.trabajador_id).filter(Boolean)).size,
      hoy: filtradas.filter(a => enRango(a.fecha, hoy)).length,
      conReceta: conReceta.length,
      unidades: conReceta.reduce((s, a) => s + a.medicamentos.reduce((t, m) => t + (m.cantidad || 0), 0), 0),
      referidos: filtradas.filter(a => /referencia/i.test(a.destino || '')).length,
      diagnosticos: contarPor(filtradas, a => textoDiagnostico(a)),
      sistemas: contarPor(filtradas, a => a.sistema?.nombre),
    };
  }, [filtradas]);

  const pagina = paginar(filtradas, page);

  // --- Formulario -------------------------------------------------------------
  const trabajadorOptions = useMemo(() => trabajadores.map(t => ({
    value: String(t.id),
    label: `${t.dni || '—'} — ${`${t.nombre || ''} ${t.apellidos || ''}`.trim() || 'Sin nombre'}`,
  })), [trabajadores]);
  const medicamentoOptions = useMemo(() => medicamentos.map(m => ({
    value: String(m.id),
    label: `${m.nombre} - ${m.presentacion || ''} (stock: ${m.stock_actual})`,
    isDisabled: (m.stock_actual || 0) <= 0,
  })), [medicamentos]);
  const stockPorId = useMemo(() => Object.fromEntries(medicamentos.map(m => [String(m.id), m.stock_actual || 0])), [medicamentos]);

  const abrir = (a = null) => {
    setError('');
    if (!a) { setForm(formVacio()); return; }
    const receta = (a.medicamentos || []).map(m => ({ medicamento_id: String(m.medicamento_id), cantidad: m.cantidad }));
    const original = {};
    receta.forEach(m => { original[m.medicamento_id] = (original[m.medicamento_id] || 0) + (m.cantidad || 0); });
    setForm({
      ...formVacio(),
      id: a.id,
      folio: a.folio ?? null,
      dia: fechaLocalYmd(a.fecha),
      hora_ingreso: a.hora_ingreso || horaActual(),
      trabajador_id: String(a.trabajador_id || a.trabajador?.id || ''),
      sistema_id: String(a.sistema_id || a.sistema?.id || ''),
      clasificacion_id: String(a.clasificacion_id || a.clasificacion?.id || ''),
      personal_salud_id: String(a.personal_salud_id || a.personal_salud?.id || ''),
      cita_id: a.cita_id || '',
      edad: a.edad || '',
      residencia: a.residencia || '',
      empresa_id: String(a.empresa_id || a.empresa?.id || ''),
      cargo: a.cargo || '',
      descripcion: a.descripcion || '',
      funciones_biologicas: leerJson(a.funciones_biologicas, FUNCIONES_VACIAS),
      signos_vitales: leerJson(a.signos_vitales, SIGNOS_VACIOS),
      examen_fisico: a.examen_fisico || '',
      examenes_auxiliares: a.examenes_auxiliares || '',
      codigo_diagnostico: a.codigo_diagnostico || '',
      diagnostico: a.diagnostico || '',
      diagnostico_1: a.diagnostico_1 || a.diagnostico || '',
      diagnostico_2: a.diagnostico_2 || '',
      diagnostico_3: a.diagnostico_3 || '',
      destino: a.destino || '',
      sede_atencion: a.sede_atencion || a.trabajador?.obra || '',
      observaciones: a.observaciones || '',
      tratamiento: a.tratamiento || '',
      medicamentos: receta,
      recetaOriginal: original,
    });
  };

  const set = (campo) => (e) => setForm(prev => ({ ...prev, [campo]: e.target.value }));

  const elegirTrabajador = (opcion) => {
    const t = trabajadores.find(x => String(x.id) === (opcion?.value || ''));
    // Edad, cargo, empresa y obra salen de la planilla: llenarlos a mano era
    // repetir datos que el sistema ya tiene.
    setForm(prev => ({
      ...prev,
      trabajador_id: opcion ? opcion.value : '',
      cargo: t?.cargo || prev.cargo,
      empresa_id: t?.empresa_id ? String(t.empresa_id) : prev.empresa_id,
      sede_atencion: t?.obra || prev.sede_atencion,
      edad: edadDesde(t?.fecha_nacimiento) || prev.edad,
    }));
  };

  const cargarDiagnosticos = (texto, responder) => {
    if (!texto || texto.length < 2) { responder([]); return; }
    apiJson(`/diagnosticos/?search=${encodeURIComponent(texto)}&limit=50`)
      .then(d => responder((d.items || []).map(x => opcionDiagnostico(`${x.codigo} - ${x.descripcion}`))))
      .catch(() => responder([]));
  };

  /** Lo que se puede dispensar de un medicamento en esta ficha: el stock de hoy
   *  mas lo que la misma ficha ya habia descontado (al editar vuelve a estar libre). */
  const disponible = (medicamentoId) => (stockPorId[medicamentoId] || 0) + (form?.recetaOriginal?.[medicamentoId] || 0);
  const pedidoDe = (medicamentoId) => form.medicamentos
    .filter(m => m.medicamento_id === medicamentoId)
    .reduce((s, m) => s + (parseInt(m.cantidad, 10) || 0), 0);

  const guardar = async () => {
    const f = form;
    const obligatorios = {
      dia: 'Fecha', hora_ingreso: 'Hora', trabajador_id: 'Paciente', edad: 'Edad', personal_salud_id: 'Personal de salud',
      residencia: 'Residencia', empresa_id: 'Empresa', sede_atencion: 'Obra', cargo: 'Cargo', descripcion: 'Anamnesis',
      examen_fisico: 'Examen físico', examenes_auxiliares: 'Exámenes auxiliares', sistema_id: 'Sistema clínico',
      clasificacion_id: 'Contingencia', diagnostico_1: 'Diagnóstico principal', tratamiento: 'Tratamiento',
      destino: 'Destino', observaciones: 'Observaciones',
    };
    const faltan = Object.entries(obligatorios).filter(([k]) => !String(f[k] ?? '').trim()).map(([, e]) => e);
    FUNCIONES.forEach(([k, e]) => { if (!f.funciones_biologicas[k]) faltan.push(e); });
    SIGNOS.forEach(([k, e]) => { if (!String(f.signos_vitales[k] || '').trim()) faltan.push(e); });
    if (faltan.length) { setError(`Complete los campos obligatorios: ${faltan.join(', ')}.`); return; }

    const receta = f.medicamentos.filter(m => m.medicamento_id);
    if (receta.length !== f.medicamentos.length) { setError('Elija el medicamento de cada renglón de la receta o quite los renglones vacíos.'); return; }
    const sinStock = [...new Set(receta.map(m => m.medicamento_id))].filter(id => pedidoDe(id) > disponible(id));
    if (sinStock.length) {
      const nombres = sinStock.map(id => `${medicamentos.find(m => String(m.id) === id)?.nombre || id} (disponible ${disponible(id)})`);
      setError(`Stock insuficiente: ${nombres.join('; ')}.`);
      return;
    }

    const datos = {
      fecha: localYmdHoraAIso(f.dia, f.hora_ingreso),
      hora_ingreso: f.hora_ingreso,
      trabajador_id: f.trabajador_id,
      sistema_id: f.sistema_id,
      clasificacion_id: f.clasificacion_id,
      personal_salud_id: f.personal_salud_id,
      edad: String(f.edad).trim(),
      residencia: f.residencia.trim(),
      empresa_id: f.empresa_id,
      cargo: f.cargo.trim(),
      descripcion: f.descripcion.trim(),
      funciones_biologicas: JSON.stringify(f.funciones_biologicas),
      signos_vitales: JSON.stringify(f.signos_vitales),
      examen_fisico: f.examen_fisico.trim(),
      examenes_auxiliares: f.examenes_auxiliares.trim(),
      codigo_diagnostico: f.codigo_diagnostico,
      diagnostico_1: f.diagnostico_1,
      diagnostico_2: f.diagnostico_2,
      diagnostico_3: f.diagnostico_3,
      diagnostico: f.diagnostico_1,
      tratamiento: f.tratamiento.trim(),
      destino: f.destino,
      sede_atencion: f.sede_atencion,
      observaciones: f.observaciones.trim(),
      medicamentos: receta.map(m => ({ medicamento_id: m.medicamento_id, cantidad: parseInt(m.cantidad, 10) || 1 })),
    };
    if (f.cita_id) datos.cita_id = f.cita_id;

    setGuardando(true);
    setError('');
    try {
      await apiJson(f.id ? `/atenciones/${f.id}` : '/atenciones/', { method: f.id ? 'PUT' : 'POST', body: JSON.stringify(datos) });
      setForm(null);
      cargarAtenciones();
      cargarMedicamentos();
    } catch (err) {
      setError(err.message || 'No se pudo guardar la atención.');
    } finally {
      setGuardando(false);
    }
  };

  const anular = async (a) => {
    const unidades = (a.medicamentos || []).reduce((s, m) => s + (m.cantidad || 0), 0);
    const aviso = unidades ? ` Las ${unidades} unidades recetadas se devolverán al almacén.` : '';
    if (!window.confirm(`¿Anular la atención ${a.folio ? `N.º ${a.folio}` : ''}?${aviso}`)) return;
    const res = await apiFetch(`/atenciones/${a.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargarAtenciones();
    cargarMedicamentos();
  };

  const hayFiltros = Boolean(filtros.search || filtros.empresa_id || filtros.sistema_id || filtros.destino || filtros.personal_salud_id || hayRango(filtros.rango));
  const destinos = form && form.destino && !DESTINOS.includes(form.destino) ? [...DESTINOS, form.destino] : DESTINOS;
  const personalActivo = personalSalud.filter(p => (p.estado || 'ACTIVO') === 'ACTIVO' || String(p.id) === form?.personal_salud_id);

  return (
    <div className="atenciones-page">
      <div className="page-header">
        <div>
          <h1>Atenciones / Tópico</h1>
          <p>Fichas de atención. Lo recetado se descuenta del almacén al guardar y se devuelve al anular.</p>
        </div>
        <div className="page-header-acciones">
          {permisos.crear && (
            <button type="button" className="btn btn-primary" onClick={() => abrir()}>
              <Plus size={18} /> Registrar atención
            </button>
          )}
        </div>
      </div>

      <ResumenLista
        id="atenciones"
        titulo="Dashboard de atenciones"
        items={[
          { etiqueta: 'Atenciones', valor: formatoNumero(resumen.total), icono: Stethoscope },
          { etiqueta: 'Pacientes atendidos', valor: formatoNumero(resumen.pacientes), icono: Users, tono: 'violeta' },
          { etiqueta: 'Hoy', valor: formatoNumero(resumen.hoy), icono: CalendarCheck, tono: 'exito', onClick: () => cambiarFiltros({ rango: rangoDePeriodo('hoy') }) },
          { etiqueta: 'Con receta', valor: formatoNumero(resumen.conReceta), icono: Pill, tono: 'alerta', detalle: `${formatoNumero(resumen.unidades)} unidades dispensadas` },
          { etiqueta: 'Referidos', valor: formatoNumero(resumen.referidos), icono: Ambulance, tono: resumen.referidos ? 'peligro' : 'neutro', detalle: 'Centro de salud o clínica SCTR' },
        ]}
      >
        <TopLista titulo="Diagnósticos más frecuentes" datos={resumen.diagnosticos} />
        <TopLista titulo="Sistemas más afectados" datos={resumen.sistemas} />
      </ResumenLista>

      <PanelFiltros
        total={`${formatoNumero(filtradas.length)} de ${formatoNumero(atenciones.length)}`}
        hayFiltros={hayFiltros}
        onLimpiar={() => { setFiltros(FILTROS_VACIOS); setPage(0); }}
      >
        <CampoBusqueda valor={filtros.search} placeholder="N.º, paciente, DNI, diagnóstico..." onChange={search => cambiarFiltros({ search })} />
        <div className="form-group filtro-campo">
          <label className="form-label">Empresa</label>
          <select className="form-control" value={filtros.empresa_id} onChange={e => cambiarFiltros({ empresa_id: e.target.value })}>
            <option value="">Todas</option>
            {empresas.map(e => <option key={e.id} value={String(e.id)}>{e.nombre}</option>)}
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Sistema</label>
          <select className="form-control" value={filtros.sistema_id} onChange={e => cambiarFiltros({ sistema_id: e.target.value })}>
            <option value="">Todos</option>
            {sistemas.map(s => <option key={s.id} value={String(s.id)}>{s.nombre}</option>)}
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Destino</label>
          <select className="form-control" value={filtros.destino} onChange={e => cambiarFiltros({ destino: e.target.value })}>
            <option value="">Todos</option>
            {DESTINOS.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="form-group filtro-campo">
          <label className="form-label">Personal de salud</label>
          <select className="form-control" value={filtros.personal_salud_id} onChange={e => cambiarFiltros({ personal_salud_id: e.target.value })}>
            <option value="">Todos</option>
            {personalSalud.map(p => <option key={p.id} value={String(p.id)}>{p.nombre} {p.apellidos}</option>)}
          </select>
        </div>
        <FiltroFechas etiqueta="Fecha de atención" valor={filtros.rango} onChange={rango => cambiarFiltros({ rango })} />
      </PanelFiltros>

      <div className="glass-panel panel-tabla">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>N.º</th>
                <th>Fecha</th>
                <th>Paciente</th>
                <th>Diagnóstico / sistema</th>
                <th>Destino / receta</th>
                <th>Atendió</th>
                <th className="col-acciones">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(cargando || pagina.filas.length === 0) && <FilaVacia columnas={7} cargando={cargando} texto="No se encontraron atenciones." />}
              {pagina.filas.map(a => {
                const receta = a.medicamentos || [];
                return (
                  <tr key={a.id}>
                    <td className="col-codigo">{a.folio ? `#${a.folio.toString().padStart(4, '0')}` : '—'}</td>
                    <td className="col-fecha">
                      <FechaCelda valor={a.fecha} sinHora />
                      <span className="celda-secundaria">{a.hora_ingreso || ''}</span>
                    </td>
                    <td className="col-texto">
                      {a.trabajador ? `${a.trabajador.nombre} ${a.trabajador.apellidos}` : 'N/A'}
                      <span className="celda-secundaria">{[a.trabajador?.dni, a.empresa?.nombre].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td className="col-texto-largo">
                      {textoDiagnostico(a) || <span className="text-muted">No registrado</span>}
                      <span className="celda-secundaria">{a.sistema ? a.sistema.nombre : 'Sin sistema'}{a.clasificacion ? ` › ${a.clasificacion.nombre}` : ''}</span>
                    </td>
                    <td className="col-texto">
                      {a.destino || <span className="text-muted">—</span>}
                      <span className="celda-secundaria">{receta.length ? `Receta: ${receta.length} ítem(s)` : 'Sin receta'}</span>
                    </td>
                    <td className="col-texto">{a.personal_salud ? `${a.personal_salud.nombre || ''} ${a.personal_salud.apellidos || ''}`.trim() : <span className="text-muted">N/A</span>}</td>
                    <td className="col-acciones">
                      <div className="acciones-fila">
                        <button type="button" className="action-btn view" title="Ver / imprimir ficha" onClick={() => setVer(a)}><Eye size={16} /></button>
                        {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(a)}><Edit2 size={16} /></button>}
                        {permisos.eliminar && <button type="button" className="action-btn delete" title="Anular (devuelve lo recetado al almacén)" onClick={() => anular(a)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Paginacion pagina={pagina.pagina} totalPaginas={pagina.totalPaginas} onCambiar={setPage} total={filtradas.length} unidad="atenciones" />
      </div>

      {form && (
        <FormModal
          titulo={form.id ? `Editar atención ${form.folio ? `#${String(form.folio).padStart(4, '0')}` : ''}` : 'Registrar nueva atención'}
          subtitulo={form.id ? null : 'El N.º de ficha se asigna al guardar.'}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          ancho={900}
          textoGuardar="Guardar ficha de atención"
        >
          <div className="form-seccion">1. Datos del paciente e ingreso</div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Fecha</label>
              <input required type="date" max={ymdDeFecha(new Date())} className="form-control" value={form.dia} onChange={set('dia')} />
            </div>
            <div className="form-group">
              <label className="form-label">Hora</label>
              <input required type="time" className="form-control" value={form.hora_ingreso} onChange={set('hora_ingreso')} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Paciente (trabajador)</label>
              <Select {...selectPortalProps} styles={selectStyles} required options={trabajadorOptions} isClearable
                      placeholder="Buscar por DNI, nombre o apellidos..." noOptionsMessage={() => 'Sin resultados'}
                      value={trabajadorOptions.find(o => o.value === form.trabajador_id) || null} onChange={elegirTrabajador} />
            </div>
            <div className="form-group">
              <label className="form-label">Edad</label>
              <input required type="number" min="14" max="99" className="form-control" value={form.edad} onChange={set('edad')} />
            </div>
            <div className="form-group">
              <label className="form-label">Personal de salud</label>
              <select required className="form-control" value={form.personal_salud_id} onChange={set('personal_salud_id')}>
                <option value="">Seleccione...</option>
                {personalActivo.map(p => <option key={p.id} value={String(p.id)}>{p.especialidad}: {p.nombre} {p.apellidos}</option>)}
              </select>
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Residencia</label>
              <input required maxLength={200} className="form-control" placeholder="Ej. Lima, Miraflores..." value={form.residencia} onChange={set('residencia')} />
            </div>
            <div className="form-group">
              <label className="form-label">Empresa</label>
              <select required className="form-control" value={form.empresa_id} onChange={set('empresa_id')}>
                <option value="">Seleccione empresa...</option>
                {empresas.map(e => <option key={e.id} value={String(e.id)}>{e.nombre}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Obra</label>
              <select required className="form-control" value={form.sede_atencion} onChange={set('sede_atencion')}>
                <option value="">Seleccione obra...</option>
                {obras.map(o => <option key={o.id} value={o.nombre}>{o.nombre}</option>)}
                {form.sede_atencion && !obras.some(o => o.nombre === form.sede_atencion) && <option value={form.sede_atencion}>{form.sede_atencion}</option>}
              </select>
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Cargo</label>
              <input required maxLength={100} className="form-control" value={form.cargo} onChange={set('cargo')} />
            </div>
          </div>

          <div className="form-seccion">2. Evaluación médica</div>
          <div className="form-group">
            <label className="form-label">Descripción del malestar / anamnesis</label>
            <textarea required rows={3} className="form-control" value={form.descripcion} onChange={set('descripcion')} />
          </div>
          <label className="form-label requerido">A. Funciones biológicas</label>
          <div className="form-grid form-grid--3" style={{ background: 'rgba(255,255,255,0.02)', padding: '12px 12px 0', borderRadius: 10, border: '1px solid var(--border-color)', marginBottom: 16 }}>
            {FUNCIONES.map(([clave, etiqueta]) => (
              <div className="form-group" key={clave}>
                <label className="form-label">{etiqueta}</label>
                <select required className="form-control" value={form.funciones_biologicas[clave]}
                        onChange={e => setForm(prev => ({ ...prev, funciones_biologicas: { ...prev.funciones_biologicas, [clave]: e.target.value } }))}>
                  <option value="">Seleccione...</option>
                  <option value="Normal">Normal</option>
                  <option value="Aumentado">Aumentado</option>
                  <option value="Disminuido">Disminuido</option>
                </select>
              </div>
            ))}
          </div>
          <label className="form-label requerido">B. Signos vitales</label>
          <div className="form-grid form-grid--4" style={{ background: 'rgba(255,255,255,0.02)', padding: '12px 12px 0', borderRadius: 10, border: '1px solid var(--border-color)', marginBottom: 16 }}>
            {SIGNOS.map(([clave, etiqueta, ayuda]) => (
              <div className="form-group" key={clave}>
                <label className="form-label">{etiqueta}</label>
                <input required className="form-control" placeholder={ayuda} maxLength={20} value={form.signos_vitales[clave]}
                       onChange={e => setForm(prev => ({ ...prev, signos_vitales: { ...prev.signos_vitales, [clave]: e.target.value } }))} />
              </div>
            ))}
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Examen físico</label>
              <textarea required rows={3} className="form-control" value={form.examen_fisico} onChange={set('examen_fisico')} />
            </div>
            <div className="form-group">
              <label className="form-label">Exámenes auxiliares</label>
              <textarea required rows={3} className="form-control" placeholder="Si no se realizaron, indíquelo" value={form.examenes_auxiliares} onChange={set('examenes_auxiliares')} />
            </div>
          </div>

          <div className="form-seccion">3. Diagnóstico</div>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Sistema clínico</label>
              <select required className="form-control" value={form.sistema_id} onChange={set('sistema_id')}>
                <option value="">Seleccione un sistema...</option>
                {sistemas.map(s => <option key={s.id} value={String(s.id)}>{s.nombre}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Contingencia</label>
              <select required className="form-control" value={form.clasificacion_id} onChange={set('clasificacion_id')}>
                <option value="">Seleccione una contingencia...</option>
                {contingencias.map(c => <option key={c.id} value={String(c.id)}>{c.nombre}</option>)}
              </select>
            </div>
            {[['diagnostico_1', 'Diagnóstico principal', true], ['diagnostico_2', 'Diagnóstico secundario 1', false], ['diagnostico_3', 'Diagnóstico secundario 2', false]].map(([campo, etiqueta, obligatorio]) => (
              <div className="form-group span-todo" key={campo}>
                <label className={`form-label ${obligatorio ? 'requerido' : ''}`}>{etiqueta}{!obligatorio && <span className="text-muted" style={{ fontWeight: 400 }}> (solo si corresponde)</span>}</label>
                <AsyncSelect
                  {...selectPortalProps}
                  cacheOptions
                  loadOptions={cargarDiagnosticos}
                  defaultOptions={false}
                  styles={selectStyles}
                  required={obligatorio}
                  value={opcionDiagnostico(form[campo])}
                  onChange={opt => setForm(prev => ({ ...prev, [campo]: opt ? opt.value : '' }))}
                  isClearable
                  placeholder="Escriba el código o la descripción para buscar..."
                  noOptionsMessage={() => 'Escriba para buscar (mín. 2 letras)'}
                  loadingMessage={() => 'Buscando...'}
                />
              </div>
            ))}
            <div className="form-group span-todo">
              <label className="form-label">Detalles / tratamiento</label>
              <textarea required rows={3} className="form-control" value={form.tratamiento} onChange={set('tratamiento')} />
            </div>
          </div>

          <div className="form-seccion">4. Receta y destino</div>
          <div className="alerta-info" style={{ marginBottom: 12 }}>
            <Info size={16} />
            <span>Lo recetado se descuenta del almacén al guardar la ficha. Al editarla se mueve solo la diferencia y al anularla se devuelve.</span>
          </div>
          {form.medicamentos.length === 0 ? (
            <p className="text-muted" style={{ fontSize: '0.9rem', marginBottom: 10 }}>No se han recetado medicamentos.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
              {form.medicamentos.map((m, indice) => {
                const libre = m.medicamento_id ? disponible(m.medicamento_id) : null;
                const excede = m.medicamento_id && pedidoDe(m.medicamento_id) > libre;
                return (
                  <div key={indice} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap', padding: 10, borderRadius: 10, border: '1px solid var(--border-color)', background: 'rgba(255,255,255,0.02)' }}>
                    <div style={{ flex: '1 1 320px', minWidth: 240 }}>
                      <Select
                        {...selectPortalProps}
                        styles={selectStyles}
                        required
                        options={medicamentoOptions}
                        placeholder="Buscar medicamento..."
                        noOptionsMessage={() => 'Sin resultados'}
                        value={medicamentoOptions.find(o => o.value === m.medicamento_id) || (m.medicamento_id ? { value: m.medicamento_id, label: 'Medicamento seleccionado' } : null)}
                        onChange={opt => setForm(prev => ({ ...prev, medicamentos: prev.medicamentos.map((x, i) => (i === indice ? { ...x, medicamento_id: opt ? opt.value : '' } : x)) }))}
                      />
                      {libre != null && (
                        <span className={`stock-aviso ${excede ? 'text-danger' : 'text-muted'}`}>
                          {excede ? `Stock insuficiente: disponible ${libre}` : `Disponible: ${libre}`}
                        </span>
                      )}
                    </div>
                    <div style={{ width: 110 }}>
                      <input required type="number" min="1" step="1" className="form-control" aria-label="Cantidad"
                             style={excede ? { borderColor: 'var(--danger-color)' } : undefined}
                             value={m.cantidad}
                             onChange={e => setForm(prev => ({ ...prev, medicamentos: prev.medicamentos.map((x, i) => (i === indice ? { ...x, cantidad: e.target.value } : x)) }))} />
                    </div>
                    <button type="button" className="action-btn delete" title="Quitar" style={{ width: 40, height: 40 }}
                            onClick={() => setForm(prev => ({ ...prev, medicamentos: prev.medicamentos.filter((_, i) => i !== indice) }))}>
                      <Trash2 size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom: 16 }}
                  onClick={() => setForm(prev => ({ ...prev, medicamentos: [...prev.medicamentos, { medicamento_id: '', cantidad: 1 }] }))}>
            <Plus size={15} /> Añadir medicamento
          </button>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Destino</label>
              <select required className="form-control" value={form.destino} onChange={set('destino')}>
                <option value="">Seleccione...</option>
                {destinos.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Observaciones adicionales</label>
              <input required maxLength={500} className="form-control" value={form.observaciones} onChange={set('observaciones')} />
            </div>
          </div>
        </FormModal>
      )}

      {ver && <AtencionFicha atencion={ver} onCerrar={() => setVer(null)} />}
      <EstilosImpresionAtencion />
    </div>
  );
};

export default Atenciones;
