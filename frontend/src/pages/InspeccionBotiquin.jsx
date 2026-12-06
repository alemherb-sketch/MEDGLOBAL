import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Select from 'react-select';
import * as XLSX from 'xlsx';
import {
  Trash2, X, ClipboardCheck, Download, Printer, History, Eye, Edit2, FileText, ImagePlus, Package,
  CalendarClock, CheckCircle2, AlertTriangle, Percent, Hourglass, ListChecks, PackagePlus, Camera, Info,
  Receipt, Coins,
} from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import {
  enRango, hayRango, parseFechaUtc, rangoAIso, RANGO_VACIO, rangoDePeriodo, textoRango, ymdDeFecha,
} from '../fecha';
import { usePermisos } from '../sesion';
import { EVENTO_INSPECCIONES } from '../components/Layout';
import FormModal from '../components/FormModal';
import ResumenLista, { contarPor, formatoNumero, formatoSoles, TopLista } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros, Paginacion, paginar } from '../components/Filtros';
import { FechaCelda, FilaVacia, fechaSimple } from '../components/Celdas';
import FiltrosAvanzadosBotiquin from '../components/FiltrosAvanzadosBotiquin';
import {
  UBICACIONES, selectStyles, selectPortalProps, labelMedicamento, resumenVehiculo, sortBotiquinesByCodigoDesc,
  listarNombresTipoEquipo, inspeccionadoEsteMes,
} from './botiquinShared';
import { assetUrl, etiquetaBotiquinCorta, imprimirInspeccion, imprimirReporteGeneral, listarImagenes } from './inspeccionImpresion';

const ESTADOS_INSUMO = [
  { value: 'CONFORME', label: 'Conforme' },
  { value: 'VENCIDO', label: 'Vencido' },
  { value: 'FALTANTE', label: 'Faltante' },
  { value: 'DETERIORADO', label: 'Deteriorado' },
];
// Los tres primeros son estados de inspecciones anteriores: se conservan para
// que sus PDFs e historial sigan leyéndose, pero ya no se ofrecen al registrar.
const ESTADO_LABEL = { BUENO: 'Bueno', REGULAR: 'Regular', MALO: 'Malo', ...Object.fromEntries(ESTADOS_INSUMO.map(e => [e.value, e.label])) };
const ESTADO_EQUIVALENTE = { BUENO: 'CONFORME', REGULAR: 'DETERIORADO', MALO: 'DETERIORADO' };
const normalizarEstado = (estado) => {
  const valor = (estado || '').toUpperCase();
  if (ESTADOS_INSUMO.some(e => e.value === valor)) return valor;
  return ESTADO_EQUIVALENTE[valor] || 'CONFORME';
};
const esNoConforme = (estado) => normalizarEstado(estado) !== 'CONFORME';

const FILTROS_BOTIQUIN = { search: '', tipo_equipo: '', area: '', ubicacion: '', empresa_id: '', equipo: '', estado: '', botiquin_id: '' };
const CAMPOS_FECHA_BOT = [
  { valor: 'ultima_inspeccion', etiqueta: 'Última inspección' },
  { valor: 'fecha_creacion', etiqueta: 'Fecha de creación' },
];

const etiquetaBotiquin = (b) => (
  `${b.codigo ? `${b.codigo} · ` : ''}${b.tipo_botiquin?.nombre || b.tipo_equipo}${b.vehiculo ? ` · ${b.vehiculo}` : ''}${b.ubicacion ? ` · ${b.ubicacion}` : ''}`
);

const mesActual = () => ymdDeFecha(new Date()).slice(0, 7);
const rangoDeMes = (mes) => {
  const [y, m] = mes.split('-').map(Number);
  return { desde: ymdDeFecha(new Date(y, m - 1, 1)), hasta: ymdDeFecha(new Date(y, m, 0)) };
};
const nombreMes = (mes) => {
  const [y, m] = mes.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' });
};

/** Valor de un <input type="datetime-local"> (hora local) para una fecha de la API. */
const aDatetimeLocal = (valor) => {
  const f = parseFechaUtc(valor) || new Date();
  const dos = (n) => String(n).padStart(2, '0');
  return `${ymdDeFecha(f)}T${dos(f.getHours())}:${dos(f.getMinutes())}`;
};

const avisarInspecciones = () => window.dispatchEvent(new Event(EVENTO_INSPECCIONES));

const mapInsumos = (lista) => (lista || []).map(p => {
  const repuesta = Number(p.cantidad_repuesta || 0);
  return {
    medicamento_id: String(p.medicamento_id),
    label: p.medicamento ? labelMedicamento(p.medicamento) : (p.label || String(p.medicamento_id)),
    cantidad: p.cantidad || 1,
    estado: normalizarEstado(p.estado),
    cantidad_repuesta: repuesta,
    // Lo que ya salio del almacen con esta inspeccion: al editar, ese stock
    // vuelve a estar disponible para este mismo renglon.
    repuesta_original: repuesta,
    // Reposicion hecha con el boton anterior: se descontaba aparte y no quedo
    // la cantidad en la inspeccion.
    legado: (p.reposicion || '').toUpperCase() === 'SI' && !repuesta,
  };
});

const formVacio = (botiquinId = '') => ({
  id: null, codigo: null, botiquin_id: botiquinId ? String(botiquinId) : '', responsable_id: '',
  fecha: aDatetimeLocal(new Date()), observaciones: '', imagenes: [], insumos: [], mode: 'create',
});

const InspeccionBotiquin = () => {
  const permisos = usePermisos('inspecciones');
  const [searchParams, setSearchParams] = useSearchParams();
  const autoAbierto = useRef(false);
  const [tab, setTab] = useState('mensual');

  const [empresas, setEmpresas] = useState([]);
  const [personal, setPersonal] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [tipos, setTipos] = useState([]);
  const [medicamentos, setMedicamentos] = useState([]);

  // Control mensual
  const [mes, setMes] = useState(mesActual);
  const [filtroMes, setFiltroMes] = useState({ search: '', empresa_id: '', estado: 'PENDIENTE' });
  const [datosMes, setDatosMes] = useState(null);
  const [resumenMesActual, setResumenMesActual] = useState(null);
  const [pageMes, setPageMes] = useState(0);

  // Botiquines
  const [botiquines, setBotiquines] = useState([]);
  const [botFiltros, setBotFiltros] = useState(FILTROS_BOTIQUIN);
  const [botRango, setBotRango] = useState(RANGO_VACIO);
  const [botCampoFecha, setBotCampoFecha] = useState('ultima_inspeccion');
  const [pageBot, setPageBot] = useState(0);

  // Historial
  const [inspecciones, setInspecciones] = useState([]);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const [histFiltros, setHistFiltros] = useState(FILTROS_BOTIQUIN);
  const [histRango, setHistRango] = useState(() => rangoDePeriodo('mes'));
  const [pageHist, setPageHist] = useState(0);

  // Consumo de insumos
  const [repFiltros, setRepFiltros] = useState({
    empresa_id: '', botiquin_id: '', ubicaciones: [], tipos_equipo: [], productos: [], rango: rangoDePeriodo('mes'),
  });
  const [reporte, setReporte] = useState({ rango_fechas: [], insumos: [], totales: { sub_total: 0, igv: 0, total: 0 } });
  const [cargandoReporte, setCargandoReporte] = useState(false);

  // Formulario
  const [form, setForm] = useState(null);
  const [pendientes, setPendientes] = useState([]); // imagenes por subir { key, file, preview }
  const [cargandoInsumos, setCargandoInsumos] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  // --- Carga ----------------------------------------------------------------
  const cargarCatalogos = useCallback(() => {
    apiJson('/empresas/').then(d => setEmpresas(d || [])).catch(() => setEmpresas([]));
    apiJson('/personal_salud/').then(d => setPersonal(d || [])).catch(() => setPersonal([]));
    apiJson('/botiquines/').then(d => setCatalogo(sortBotiquinesByCodigoDesc(d || []))).catch(() => setCatalogo([]));
    apiJson('/tipos_botiquin/').then(d => setTipos(d || [])).catch(() => setTipos([]));
    apiJson('/medicamentos/').then(d => setMedicamentos(d || [])).catch(() => setMedicamentos([]));
  }, []);

  const consultarMes = useCallback((mesConsulta, empresaId = '') => {
    const { desde, hasta } = rangoAIso(rangoDeMes(mesConsulta));
    const params = new URLSearchParams({ desde, hasta });
    if (empresaId) params.set('empresa_id', empresaId);
    return apiJson(`/botiquin_inspecciones/pendientes?${params.toString()}`);
  }, []);

  const cargarMes = useCallback(() => {
    consultarMes(mes, filtroMes.empresa_id).then(setDatosMes).catch(() => setDatosMes(null));
  }, [consultarMes, mes, filtroMes.empresa_id]);

  const cargarResumenActual = useCallback(() => {
    consultarMes(mesActual()).then(setResumenMesActual).catch(() => setResumenMesActual(null));
  }, [consultarMes]);

  const cargarBotiquines = useCallback(() => {
    const params = new URLSearchParams();
    Object.entries(botFiltros).forEach(([k, v]) => { if (v) params.append(k, v); });
    const q = params.toString();
    apiJson(`/botiquines/${q ? `?${q}` : ''}`)
      .then(d => setBotiquines(sortBotiquinesByCodigoDesc(d || [])))
      .catch(() => setBotiquines([]));
  }, [botFiltros]);

  const cargarHistorial = useCallback(() => {
    setCargandoHistorial(true);
    const params = new URLSearchParams();
    Object.entries(histFiltros).forEach(([k, v]) => { if (v) params.append(k, v); });
    const q = params.toString();
    apiJson(`/botiquin_inspecciones/${q ? `?${q}` : ''}`)
      .then(d => setInspecciones(d || []))
      .catch(() => setInspecciones([]))
      .finally(() => setCargandoHistorial(false));
  }, [histFiltros]);

  useEffect(() => { cargarCatalogos(); cargarResumenActual(); }, [cargarCatalogos, cargarResumenActual]);
  useEffect(() => { if (tab === 'mensual') cargarMes(); }, [tab, cargarMes]);
  useEffect(() => { if (tab === 'botiquines') cargarBotiquines(); }, [tab, cargarBotiquines]);
  useEffect(() => { if (tab === 'historial') cargarHistorial(); }, [tab, cargarHistorial]);

  const recargarTodo = () => {
    cargarCatalogos();
    cargarResumenActual();
    if (tab === 'mensual') cargarMes();
    if (tab === 'botiquines') cargarBotiquines();
    cargarHistorial();
    avisarInspecciones();
  };

  // --- Opciones -------------------------------------------------------------
  const empresaOptions = useMemo(
    () => empresas.map(e => ({ value: String(e.id), label: `${e.nombre}${e.ruc ? ` (${e.ruc})` : ''}` })),
    [empresas]
  );
  const personalOptions = useMemo(() => personal
    .filter(p => (p.estado || 'ACTIVO') === 'ACTIVO' || String(p.id) === form?.responsable_id)
    .map(p => ({ value: String(p.id), label: `${p.nombre || ''} ${p.apellidos || ''}`.trim() + (p.especialidad ? ` — ${p.especialidad}` : '') })),
  [personal, form?.responsable_id]);
  const botiquinOptions = useMemo(
    () => catalogo
      .filter(b => (b.estado || 'ACTIVO') === 'ACTIVO' || String(b.id) === form?.botiquin_id)
      .map(b => ({ value: String(b.id), label: etiquetaBotiquin(b) })),
    [catalogo, form?.botiquin_id]
  );
  const opcionesBotiquinDe = useCallback((empresaId) => catalogo
    .filter(b => !empresaId || String(b.empresa_id || '') === String(empresaId))
    .map(b => ({ value: String(b.id), label: etiquetaBotiquin(b) })), [catalogo]);
  const tipoEquipoNombres = useMemo(() => listarNombresTipoEquipo({ tipos }), [tipos]);
  const tipoEquipoOptions = useMemo(() => tipoEquipoNombres.map(t => ({ value: t, label: t })), [tipoEquipoNombres]);
  const ubicacionOptions = useMemo(() => UBICACIONES.map(u => ({ value: u, label: u })), []);
  const productoOptions = useMemo(() => [...medicamentos]
    .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'))
    .map(m => ({ value: String(m.id), label: labelMedicamento(m) })), [medicamentos]);
  const stockPorId = useMemo(() => Object.fromEntries(medicamentos.map(m => [String(m.id), m.stock_actual || 0])), [medicamentos]);

  // --- Control mensual ------------------------------------------------------
  const itemsMes = useMemo(() => {
    const q = filtroMes.search.trim().toLowerCase();
    return (datosMes?.items || []).filter(i => {
      if (filtroMes.estado && i.estado !== filtroMes.estado) return false;
      return !q || `${i.codigo || ''} ${i.tipo || ''} ${i.empresa || ''} ${i.area || ''} ${i.ubicacion || ''} ${i.vehiculo || ''}`.toLowerCase().includes(q);
    });
  }, [datosMes, filtroMes]);
  const paginaMes = paginar(itemsMes, pageMes);
  const masDe60 = (datosMes?.items || []).filter(i => i.estado === 'PENDIENTE' && i.dias_sin_inspeccion != null && i.dias_sin_inspeccion > 60).length;

  // --- Botiquines -------------------------------------------------------------
  const botiquinesFiltrados = useMemo(
    () => botiquines.filter(b => enRango(b[botCampoFecha], botRango)),
    [botiquines, botCampoFecha, botRango]
  );
  const paginaBot = paginar(botiquinesFiltrados, pageBot);

  // --- Historial ------------------------------------------------------------
  const historialFiltrado = useMemo(() => inspecciones.filter(i => enRango(i.fecha, histRango)), [inspecciones, histRango]);
  const resumenHist = useMemo(() => {
    let revisados = 0;
    let noConformes = 0;
    let repuestas = 0;
    const porInsumoNoConforme = [];
    historialFiltrado.forEach(ins => (ins.insumos || []).forEach(i => {
      revisados += 1;
      repuestas += i.cantidad_repuesta || 0;
      if (esNoConforme(i.estado)) {
        noConformes += 1;
        porInsumoNoConforme.push(i);
      }
    }));
    return {
      total: historialFiltrado.length,
      botiquines: new Set(historialFiltrado.map(i => i.botiquin_id)).size,
      revisados,
      noConformes,
      repuestas,
      conEvidencia: historialFiltrado.filter(i => listarImagenes(i.imagenes).length).length,
      topNoConformes: contarPor(porInsumoNoConforme, i => i.medicamento?.nombre),
      porResponsable: contarPor(historialFiltrado, i => (i.responsable ? `${i.responsable.nombre || ''} ${i.responsable.apellidos || ''}`.trim() : '')),
    };
  }, [historialFiltrado]);
  const paginaHist = paginar(historialFiltrado, pageHist);

  // --- Reporte de consumo ---------------------------------------------------
  const buscarReporte = useCallback(async () => {
    setCargandoReporte(true);
    try {
      const params = new URLSearchParams();
      if (repFiltros.empresa_id) params.append('empresa_id', repFiltros.empresa_id);
      if (repFiltros.botiquin_id) params.append('botiquin_id', repFiltros.botiquin_id);
      if (repFiltros.ubicaciones.length) params.append('ubicacion', repFiltros.ubicaciones.join(','));
      if (repFiltros.tipos_equipo.length) params.append('tipo_equipo', repFiltros.tipos_equipo.join(','));
      if (repFiltros.productos.length) params.append('medicamento_id', repFiltros.productos.join(','));
      if (repFiltros.rango.desde) params.append('fecha_inicio', repFiltros.rango.desde);
      if (repFiltros.rango.hasta) params.append('fecha_fin', repFiltros.rango.hasta);
      // El servidor guarda UTC: los dias del reporte son los de esta PC.
      params.append('desfase_utc', String(-new Date().getTimezoneOffset()));
      setReporte(await apiJson(`/reportes/consumo-insumos-botiquin?${params.toString()}`));
    } catch {
      setReporte({ rango_fechas: [], insumos: [], totales: { sub_total: 0, igv: 0, total: 0 } });
    } finally {
      setCargandoReporte(false);
    }
  }, [repFiltros]);

  useEffect(() => { if (tab === 'reporte') buscarReporte(); }, [tab, buscarReporte]);

  const filasReporte = useMemo(() => {
    const insumos = [...(reporte.insumos || [])].sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
    const filas = [];
    (reporte.rango_fechas || []).forEach(fecha => insumos.forEach(ins => {
      const cantidad = ins.consumos?.[fecha] || 0;
      if (!cantidad) return;
      const precio = Number(ins.precio_und || 0);
      // Con un solo botiquin la cantidad ya esta en su columna.
      const detalle = ins.botiquines?.[fecha] || [];
      const botiquines = detalle.map(b => (detalle.length > 1 ? `${b.botiquin} (${b.cantidad})` : b.botiquin)).join(', ');
      filas.push({ clave: `${fecha}|${ins.id}`, fecha, codigo: ins.codigo, nombre: ins.nombre, presentacion: ins.presentacion, botiquines, cantidad, precio, total: Math.round(cantidad * precio * 100) / 100 });
    }));
    return filas;
  }, [reporte]);

  const exportarExcel = () => {
    if (!filasReporte.length) return;
    const empresa = empresas.find(e => String(e.id) === repFiltros.empresa_id);
    const aoa = [
      ['Reporte de Consumo de Insumos de Botiquín'],
      ['Empresa: ' + (empresa ? empresa.nombre : 'Todas')],
      ['Fechas: ' + textoRango(repFiltros.rango)],
      ['Ubicación: ' + (repFiltros.ubicaciones.length ? repFiltros.ubicaciones.join(', ') : 'Todas')],
      ['Tipo equipo: ' + (repFiltros.tipos_equipo.length ? repFiltros.tipos_equipo.join(', ') : 'Todos')],
      [],
      ['Fecha', 'Código', 'Insumo', 'Presentación', 'Botiquín', 'Cantidad', 'P. Unit.', 'Total (S/.)'],
      ...filasReporte.map(f => [fechaSimple(f.fecha), f.codigo, f.nombre, f.presentacion, f.botiquines, f.cantidad, f.precio, f.total]),
      [],
      ['', '', '', '', '', '', 'SUB TOTAL', reporte.totales.sub_total],
      ['', '', '', '', '', '', 'IGV (18%)', reporte.totales.igv],
      ['', '', '', '', '', '', 'TOTAL GENERAL', reporte.totales.total],
    ];
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(aoa), 'Consumo Botiquín');
    XLSX.writeFile(libro, 'Reporte_Consumo_Insumos_Botiquin.xlsx');
  };

  // --- Formulario -------------------------------------------------------------
  const cargarInsumos = async (botiquinId) => {
    if (!botiquinId) {
      setForm(prev => ({ ...prev, botiquin_id: '', insumos: [] }));
      return;
    }
    setCargandoInsumos(true);
    try {
      const insumos = await apiJson(`/botiquines/${botiquinId}/insumos`);
      setForm(prev => ({ ...prev, botiquin_id: String(botiquinId), insumos: mapInsumos(insumos).map(i => ({ ...i, cantidad_repuesta: 0, repuesta_original: 0, legado: false })) }));
    } catch {
      const bot = catalogo.find(b => String(b.id) === String(botiquinId));
      setForm(prev => ({ ...prev, botiquin_id: String(botiquinId), insumos: mapInsumos(bot?.tipo_botiquin?.insumos) }));
    } finally {
      setCargandoInsumos(false);
    }
  };

  const abrirNueva = (botiquinId = '') => {
    setError('');
    setPendientes([]);
    setForm(formVacio(botiquinId));
    if (botiquinId) cargarInsumos(botiquinId);
  };

  const abrirExistente = (ins, mode) => {
    setError('');
    setPendientes([]);
    setForm({
      id: ins.id,
      codigo: ins.codigo || null,
      botiquin_id: String(ins.botiquin_id || ''),
      responsable_id: ins.responsable_id ? String(ins.responsable_id) : '',
      fecha: aDatetimeLocal(ins.fecha),
      observaciones: ins.observaciones || '',
      imagenes: Array.isArray(ins.imagenes) ? [...ins.imagenes] : [],
      insumos: mapInsumos(ins.insumos),
      mode,
      original: ins,
    });
  };

  // Desde Botiquín → Inspeccionar: /inspeccion?botiquin_id=...
  useEffect(() => {
    const bid = searchParams.get('botiquin_id');
    if (!bid || autoAbierto.current) return;
    autoAbierto.current = true;
    if (permisos.crear) abrirNueva(bid);
    const siguiente = new URLSearchParams(searchParams);
    siguiente.delete('botiquin_id');
    setSearchParams(siguiente, { replace: true });
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  const ultimaDe = async (botiquinId) => {
    try {
      const lista = await apiJson(`/botiquin_inspecciones/?botiquin_id=${encodeURIComponent(botiquinId)}`);
      if (!lista?.length) { alert('Este botiquín no tiene inspecciones registradas.'); return null; }
      return lista[0];
    } catch (err) {
      alert('No se pudo obtener la inspección: ' + err.message);
      return null;
    }
  };

  const eliminar = async (ins) => {
    const repuesto = (ins.insumos || []).reduce((s, i) => s + (i.cantidad_repuesta || 0), 0);
    const aviso = repuesto ? ` Se devolverán al almacén las ${repuesto} unidades repuestas con ella.` : '';
    if (!window.confirm(`¿Eliminar la inspección ${ins.codigo || ''}?${aviso}`)) return;
    const res = await apiFetch(`/botiquin_inspecciones/${ins.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    recargarTodo();
  };

  const actualizarInsumo = (medicamentoId, cambios) => setForm(prev => ({
    ...prev,
    insumos: prev.insumos.map(i => (i.medicamento_id === medicamentoId ? { ...i, ...cambios } : i)),
  }));

  const disponibleDe = (i) => (stockPorId[i.medicamento_id] || 0) + (i.repuesta_original || 0);

  const elegirImagenes = (e) => {
    const archivos = Array.from(e.target.files || []).filter(f => f.type.startsWith('image/'));
    setPendientes(prev => [...prev, ...archivos.map(file => ({
      key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
      file,
      preview: URL.createObjectURL(file),
    }))]);
    e.target.value = '';
  };

  const quitarPendiente = (key) => setPendientes(prev => {
    const item = prev.find(p => p.key === key);
    if (item?.preview) URL.revokeObjectURL(item.preview);
    return prev.filter(p => p.key !== key);
  });

  const subirImagenes = async () => {
    const urls = [];
    for (const item of pendientes) {
      const datos = new FormData();
      datos.append('file', item.file);
      const res = await apiFetch('/botiquin_inspecciones/upload-imagen', { method: 'POST', body: datos });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      const respuesta = await res.json();
      if (respuesta?.url) urls.push(respuesta.url);
    }
    return urls;
  };

  const guardar = async () => {
    if (!form.botiquin_id) { setError('Seleccione el botiquín.'); return; }
    if (!form.responsable_id) { setError('Seleccione el responsable de la inspección.'); return; }
    if (!form.fecha) { setError('Indique la fecha de la inspección.'); return; }
    if (!form.observaciones.trim()) { setError('Escriba las observaciones de la inspección.'); return; }
    const excedidos = form.insumos.filter(i => Number(i.cantidad_repuesta || 0) > disponibleDe(i));
    if (excedidos.length) {
      setError(`No hay stock suficiente para reponer: ${excedidos.map(i => `${i.label} (disponible ${disponibleDe(i)})`).join('; ')}.`);
      return;
    }
    setGuardando(true);
    setError('');
    try {
      const nuevas = await subirImagenes();
      const payload = {
        botiquin_id: form.botiquin_id,
        responsable_id: form.responsable_id,
        fecha: new Date(form.fecha).toISOString(),
        observaciones: form.observaciones.trim(),
        imagenes: [...(form.imagenes || []), ...nuevas],
        insumos: form.insumos.map(i => {
          const repuesta = Math.max(0, parseInt(i.cantidad_repuesta, 10) || 0);
          return {
            medicamento_id: i.medicamento_id,
            cantidad: i.cantidad,
            estado: i.estado || 'CONFORME',
            reposicion: repuesta > 0 || i.legado ? 'SI' : 'NO',
            cantidad_repuesta: repuesta,
          };
        }),
      };
      const editar = form.mode === 'edit' && form.id;
      const res = await apiFetch(editar ? `/botiquin_inspecciones/${form.id}` : '/botiquin_inspecciones/', {
        method: editar ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(await mensajeDeError(res));
      pendientes.forEach(p => p.preview && URL.revokeObjectURL(p.preview));
      setPendientes([]);
      setForm(null);
      if (!editar) setTab('historial');
      recargarTodo();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const soloLectura = form?.mode === 'view';
  const totalReponer = form ? form.insumos.reduce((s, i) => s + (parseInt(i.cantidad_repuesta, 10) || 0), 0) : 0;

  // --- Vista ----------------------------------------------------------------
  const resumenBanner = resumenMesActual;
  const pestanas = [
    { id: 'mensual', label: 'Control mensual', icon: CalendarClock },
    { id: 'botiquines', label: 'Botiquines', icon: Package },
    { id: 'historial', label: 'Historial', icon: History },
    { id: 'reporte', label: 'Consumo de insumos', icon: Download },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Inspección de botiquines</h1>
          <p>Botiquín · regla: cada botiquín activo se inspecciona una vez al mes. Las reposiciones se descuentan del almacén.</p>
        </div>
        <div className="page-header-acciones">
          {tab === 'historial' && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!historialFiltrado.length}
              onClick={() => imprimirReporteGeneral(historialFiltrado, {
                periodo: textoRango(histRango),
                empresa: empresas.find(e => String(e.id) === histFiltros.empresa_id)?.nombre || 'Todas las empresas',
                busqueda: histFiltros.search,
              })}
            >
              <Printer size={18} /> Reporte general
            </button>
          )}
          {permisos.crear && (
            <button type="button" className="btn btn-primary" onClick={() => abrirNueva()}>
              <ClipboardCheck size={18} /> Registrar inspección
            </button>
          )}
        </div>
      </div>

      {resumenBanner && resumenBanner.total > 0 && (
        <div className={`alerta-mensual ${resumenBanner.pendientes ? '' : 'alerta-mensual--ok'}`} role="status">
          <span className="alerta-mensual-icono">{resumenBanner.pendientes ? <AlertTriangle size={28} /> : <CheckCircle2 size={28} />}</span>
          <div className="alerta-mensual-texto">
            <strong>
              {resumenBanner.pendientes
                ? `Faltan inspeccionar ${resumenBanner.pendientes} de ${resumenBanner.total} botiquines activos en ${nombreMes(mesActual())}`
                : `Todos los botiquines activos ya fueron inspeccionados en ${nombreMes(mesActual())}`}
            </strong>
            <span>
              {resumenBanner.inspeccionados} inspeccionados · cumplimiento {resumenBanner.cumplimiento}%
              {resumenBanner.nunca_inspeccionados ? ` · ${resumenBanner.nunca_inspeccionados} nunca inspeccionados` : ''}
            </span>
          </div>
          <div className="barra-progreso" aria-label={`Cumplimiento ${resumenBanner.cumplimiento}%`}>
            <span style={{ width: `${resumenBanner.cumplimiento}%` }} />
          </div>
          {resumenBanner.pendientes > 0 && tab !== 'mensual' && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setMes(mesActual()); setFiltroMes(f => ({ ...f, estado: 'PENDIENTE' })); setTab('mensual'); }}>
              Ver pendientes
            </button>
          )}
        </div>
      )}

      <div className="pestanas">
        {pestanas.map(t => (
          <button key={t.id} type="button" className={`btn ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(t.id)}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </div>

      {/* ── Control mensual ─────────────────────────────────────────────── */}
      {tab === 'mensual' && (
        <>
          <ResumenLista
            id="inspeccion-mensual"
            titulo={`Dashboard de cumplimiento · ${nombreMes(mes)}`}
            items={datosMes ? [
              { etiqueta: 'Botiquines activos', valor: formatoNumero(datosMes.total), icono: Package },
              {
                etiqueta: 'Inspeccionados', valor: formatoNumero(datosMes.inspeccionados), icono: CheckCircle2, tono: 'exito',
                onClick: () => setFiltroMes(f => ({ ...f, estado: 'INSPECCIONADO' })),
              },
              {
                etiqueta: 'Pendientes', valor: formatoNumero(datosMes.pendientes), icono: CalendarClock,
                tono: datosMes.pendientes ? 'alerta' : 'exito', detalle: 'Sin inspección en el mes',
                onClick: () => setFiltroMes(f => ({ ...f, estado: 'PENDIENTE' })),
              },
              { etiqueta: 'Cumplimiento', valor: `${datosMes.cumplimiento}%`, icono: Percent, tono: datosMes.cumplimiento >= 100 ? 'exito' : datosMes.cumplimiento >= 70 ? 'alerta' : 'peligro' },
              { etiqueta: 'Nunca inspeccionados', valor: formatoNumero(datosMes.nunca_inspeccionados), icono: AlertTriangle, tono: datosMes.nunca_inspeccionados ? 'peligro' : 'exito' },
              { etiqueta: 'Más de 60 días sin revisar', valor: formatoNumero(masDe60), icono: Hourglass, tono: masDe60 ? 'peligro' : 'exito' },
            ] : []}
          >
            <TopLista
              titulo="Pendientes por empresa"
              datos={contarPor((datosMes?.items || []).filter(i => i.estado === 'PENDIENTE'), i => i.empresa || 'Sin empresa')}
              vacio="Sin pendientes en el mes"
            />
          </ResumenLista>

          <PanelFiltros
            titulo="Filtros del control mensual"
            total={`${formatoNumero(itemsMes.length)} botiquines`}
            hayFiltros={Boolean(filtroMes.search || filtroMes.empresa_id || filtroMes.estado !== 'PENDIENTE' || mes !== mesActual())}
            onLimpiar={() => { setMes(mesActual()); setFiltroMes({ search: '', empresa_id: '', estado: 'PENDIENTE' }); setPageMes(0); }}
          >
            <div className="form-group filtro-campo">
              <label className="form-label">Mes</label>
              <input type="month" className="form-control" value={mes} max={mesActual()}
                     onChange={e => { if (e.target.value) { setMes(e.target.value); setPageMes(0); } }} />
            </div>
            <div className="form-group filtro-campo">
              <label className="form-label">Situación</label>
              <select className="form-control" value={filtroMes.estado} onChange={e => { setFiltroMes({ ...filtroMes, estado: e.target.value }); setPageMes(0); }}>
                <option value="PENDIENTE">Pendientes</option>
                <option value="INSPECCIONADO">Inspeccionados</option>
                <option value="">Todos</option>
              </select>
            </div>
            <div className="form-group filtro-campo">
              <label className="form-label">Empresa</label>
              <Select styles={selectStyles} {...selectPortalProps} options={empresaOptions} isClearable placeholder="Todas..."
                      value={empresaOptions.find(o => o.value === filtroMes.empresa_id) || null}
                      onChange={opt => { setFiltroMes({ ...filtroMes, empresa_id: opt ? opt.value : '' }); setPageMes(0); }}
                      noOptionsMessage={() => 'Sin resultados'} />
            </div>
            <CampoBusqueda valor={filtroMes.search} placeholder="Código, tipo, área, vehículo..." onChange={v => { setFiltroMes({ ...filtroMes, search: v }); setPageMes(0); }} />
          </PanelFiltros>

          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Empresa</th>
                    <th>Ubicación / área</th>
                    <th>Vehículo</th>
                    <th>Última inspección</th>
                    <th>Situación del mes</th>
                    <th className="col-acciones">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {(!datosMes || paginaMes.filas.length === 0) && (
                    <FilaVacia columnas={7} cargando={!datosMes} texto={filtroMes.estado === 'PENDIENTE' ? '¡Sin pendientes! Todos los botiquines del filtro están inspeccionados.' : 'Sin botiquines para los filtros elegidos.'} />
                  )}
                  {paginaMes.filas.map(i => (
                    <tr key={i.id}>
                      <td className="col-codigo">{i.codigo || '—'}<span className="celda-secundaria" style={{ fontWeight: 400 }}>{i.tipo}</span></td>
                      <td className="col-texto">{i.empresa || <span className="text-muted">—</span>}</td>
                      <td>{i.ubicacion || '—'}<span className="celda-secundaria">{i.area || '—'}</span></td>
                      <td className="col-texto">{i.vehiculo || <span className="text-muted">No aplica</span>}</td>
                      <td className="col-fecha">
                        <FechaCelda valor={i.ultima_inspeccion} sinHora vacio="Nunca" />
                        {i.dias_sin_inspeccion != null && (
                          <span className={`celda-secundaria ${i.dias_sin_inspeccion > 60 ? 'text-danger' : i.dias_sin_inspeccion > 30 ? 'text-warning' : ''}`}>
                            hace {i.dias_sin_inspeccion} día{i.dias_sin_inspeccion === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`etiqueta-estado ${i.estado === 'INSPECCIONADO' ? 'etiqueta-estado--exito' : 'etiqueta-estado--alerta'}`}>
                          {i.estado === 'INSPECCIONADO' ? `Inspeccionado${i.inspecciones_en_periodo > 1 ? ` ×${i.inspecciones_en_periodo}` : ''}` : 'Pendiente'}
                        </span>
                      </td>
                      <td className="col-acciones">
                        <div className="acciones-fila">
                          {permisos.crear && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => abrirNueva(i.id)}>
                              <ClipboardCheck size={14} /> Inspeccionar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={paginaMes.pagina} totalPaginas={paginaMes.totalPaginas} onCambiar={setPageMes} total={itemsMes.length} unidad="botiquines" />
          </div>
        </>
      )}

      {/* ── Botiquines ──────────────────────────────────────────────────── */}
      {tab === 'botiquines' && (
        <>
          <ResumenLista
            id="inspeccion-botiquines"
            titulo="Dashboard de botiquines"
            items={[
              { etiqueta: 'Botiquines', valor: formatoNumero(botiquinesFiltrados.length), icono: Package },
              { etiqueta: 'Al día este mes', valor: formatoNumero(botiquinesFiltrados.filter(inspeccionadoEsteMes).length), icono: CheckCircle2, tono: 'exito' },
              {
                etiqueta: 'Pendientes este mes', icono: CalendarClock, tono: 'alerta',
                valor: formatoNumero(botiquinesFiltrados.filter(b => (b.estado || 'ACTIVO') === 'ACTIVO' && !inspeccionadoEsteMes(b)).length),
              },
              { etiqueta: 'Nunca inspeccionados', valor: formatoNumero(botiquinesFiltrados.filter(b => !b.ultima_inspeccion).length), icono: AlertTriangle, tono: 'peligro' },
            ]}
          />
          <FiltrosAvanzadosBotiquin
            filters={botFiltros}
            onChange={f => { setBotFiltros(f); setPageBot(0); }}
            empresaOptions={empresaOptions}
            tipoEquipoNombres={tipoEquipoNombres}
            total={`${formatoNumero(botiquinesFiltrados.length)} botiquines`}
            hayFiltros={Boolean(Object.values(botFiltros).some(Boolean) || hayRango(botRango))}
            onLimpiar={() => { setBotFiltros(FILTROS_BOTIQUIN); setBotRango(RANGO_VACIO); setPageBot(0); }}
            onEmpresaChange={(empresa_id) => {
              const bot = catalogo.find(b => String(b.id) === botFiltros.botiquin_id);
              const botiquin_id = empresa_id && bot && String(bot.empresa_id || '') !== empresa_id ? '' : botFiltros.botiquin_id;
              setBotFiltros({ ...botFiltros, empresa_id, botiquin_id });
            }}
            extras={(
              <>
                <div className="form-group filtro-campo">
                  <label className="form-label">Botiquín</label>
                  <Select styles={selectStyles} {...selectPortalProps} options={opcionesBotiquinDe(botFiltros.empresa_id)} isClearable placeholder="Todos..."
                          value={opcionesBotiquinDe(botFiltros.empresa_id).find(o => o.value === botFiltros.botiquin_id) || null}
                          onChange={opt => setBotFiltros({ ...botFiltros, botiquin_id: opt ? opt.value : '' })}
                          noOptionsMessage={() => 'Sin botiquines'} />
                </div>
                <FiltroFechas valor={botRango} onChange={r => { setBotRango(r); setPageBot(0); }} campos={CAMPOS_FECHA_BOT} campo={botCampoFecha} onCampoChange={setBotCampoFecha} />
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
                    <th>Última inspección</th>
                    <th className="col-acciones">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {paginaBot.filas.length === 0 && <FilaVacia columnas={6} texto="Sin botiquines para los filtros elegidos." />}
                  {paginaBot.filas.map(b => {
                    const tiene = Boolean(b.ultima_inspeccion);
                    const vehiculo = b.vehiculo || resumenVehiculo({ marca: b.marca, modelo: b.modelo, serie: b.serie, placa: b.placa });
                    const conUltima = async (accion) => { const ins = await ultimaDe(b.id); if (ins) accion(ins); };
                    return (
                      <tr key={b.id}>
                        <td className="col-codigo">{b.codigo || '—'}<span className="celda-secundaria" style={{ fontWeight: 400 }}>{b.tipo_botiquin?.nombre || b.tipo_equipo}</span></td>
                        <td className="col-texto">{b.empresa?.nombre || <span className="text-muted">—</span>}</td>
                        <td className="col-texto">{vehiculo || <span className="text-muted">No aplica</span>}</td>
                        <td>{b.ubicacion || '—'}<span className="celda-secundaria">{b.area || '—'}</span></td>
                        <td className="col-fecha">
                          <FechaCelda valor={b.ultima_inspeccion} vacio="Nunca" />
                          {(b.estado || 'ACTIVO') === 'ACTIVO' && (
                            <span className={`etiqueta-estado ${inspeccionadoEsteMes(b) ? 'etiqueta-estado--exito' : 'etiqueta-estado--alerta'}`} style={{ marginTop: 4 }}>
                              {inspeccionadoEsteMes(b) ? 'Al día' : 'Pendiente'}
                            </span>
                          )}
                        </td>
                        <td className="col-acciones">
                          <div className="acciones-fila">
                            {permisos.crear && (
                              <button type="button" className="action-btn action-btn--primary" title="Nueva inspección" onClick={() => abrirNueva(b.id)}
                                      style={{ background: 'linear-gradient(135deg, #0ea5e9 0%, #6366f1 100%)', color: '#fff' }}>
                                <ClipboardCheck size={16} />
                              </button>
                            )}
                            <button type="button" className="action-btn view" disabled={!tiene} title={tiene ? 'Ver última inspección' : 'Sin inspecciones'} onClick={() => conUltima(i => abrirExistente(i, 'view'))}><Eye size={16} /></button>
                            {permisos.editar && <button type="button" className="action-btn edit" disabled={!tiene} title={tiene ? 'Editar última inspección' : 'Sin inspecciones'} onClick={() => conUltima(i => abrirExistente(i, 'edit'))}><Edit2 size={16} /></button>}
                            <button type="button" className="action-btn pdf" disabled={!tiene} title={tiene ? 'PDF de la última inspección' : 'Sin inspecciones'} onClick={() => conUltima(imprimirInspeccion)}><FileText size={16} /></button>
                            {permisos.eliminar && <button type="button" className="action-btn delete" disabled={!tiene} title={tiene ? 'Eliminar última inspección' : 'Sin inspecciones'} onClick={() => conUltima(eliminar)}><Trash2 size={16} /></button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={paginaBot.pagina} totalPaginas={paginaBot.totalPaginas} onCambiar={setPageBot} total={botiquinesFiltrados.length} unidad="botiquines" />
          </div>
        </>
      )}

      {/* ── Historial ───────────────────────────────────────────────────── */}
      {tab === 'historial' && (
        <>
          <ResumenLista
            id="inspeccion-historial"
            titulo="Dashboard de inspecciones"
            items={[
              { etiqueta: 'Inspecciones', valor: formatoNumero(resumenHist.total), icono: ClipboardCheck },
              { etiqueta: 'Botiquines inspeccionados', valor: formatoNumero(resumenHist.botiquines), icono: Package, tono: 'violeta' },
              { etiqueta: 'Insumos revisados', valor: formatoNumero(resumenHist.revisados), icono: ListChecks, tono: 'neutro' },
              { etiqueta: 'No conformes', valor: formatoNumero(resumenHist.noConformes), icono: AlertTriangle, tono: resumenHist.noConformes ? 'peligro' : 'exito', detalle: 'Vencidos, faltantes o deteriorados' },
              { etiqueta: 'Unidades repuestas', valor: formatoNumero(resumenHist.repuestas), icono: PackagePlus, tono: 'alerta', detalle: 'Descontadas del almacén' },
              { etiqueta: 'Con evidencia', valor: formatoNumero(resumenHist.conEvidencia), icono: Camera, tono: 'exito' },
            ]}
          >
            <TopLista titulo="Insumos más observados" datos={resumenHist.topNoConformes} vacio="Sin observaciones en el periodo" />
            <TopLista titulo="Inspecciones por responsable" datos={resumenHist.porResponsable} />
          </ResumenLista>
          <FiltrosAvanzadosBotiquin
            filters={histFiltros}
            onChange={f => { setHistFiltros(f); setPageHist(0); }}
            empresaOptions={empresaOptions}
            tipoEquipoNombres={tipoEquipoNombres}
            searchPlaceholder="INS0001, botiquín, ubicación..."
            total={`${formatoNumero(historialFiltrado.length)} inspecciones`}
            hayFiltros={Boolean(Object.values(histFiltros).some(Boolean) || hayRango(histRango))}
            onLimpiar={() => { setHistFiltros(FILTROS_BOTIQUIN); setHistRango(RANGO_VACIO); setPageHist(0); }}
            onEmpresaChange={(empresa_id) => {
              const bot = catalogo.find(b => String(b.id) === histFiltros.botiquin_id);
              const botiquin_id = empresa_id && bot && String(bot.empresa_id || '') !== empresa_id ? '' : histFiltros.botiquin_id;
              setHistFiltros({ ...histFiltros, empresa_id, botiquin_id });
            }}
            extras={(
              <>
                <div className="form-group filtro-campo">
                  <label className="form-label">Botiquín</label>
                  <Select styles={selectStyles} {...selectPortalProps} options={opcionesBotiquinDe(histFiltros.empresa_id)} isClearable placeholder="Todos..."
                          value={opcionesBotiquinDe(histFiltros.empresa_id).find(o => o.value === histFiltros.botiquin_id) || null}
                          onChange={opt => setHistFiltros({ ...histFiltros, botiquin_id: opt ? opt.value : '' })}
                          noOptionsMessage={() => 'Sin botiquines'} />
                </div>
                <FiltroFechas etiqueta="Fecha de inspección" valor={histRango} onChange={r => { setHistRango(r); setPageHist(0); }} />
              </>
            )}
          />
          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Fecha</th>
                    <th>Botiquín</th>
                    <th>Empresa / área</th>
                    <th>Responsable</th>
                    <th>Resultado</th>
                    <th className="col-acciones">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {(cargandoHistorial || paginaHist.filas.length === 0) && <FilaVacia columnas={7} cargando={cargandoHistorial} texto="Sin inspecciones para los filtros elegidos." />}
                  {paginaHist.filas.map(ins => {
                    const lista = ins.insumos || [];
                    const noConf = lista.filter(i => esNoConforme(i.estado)).length;
                    const repuesto = lista.reduce((s, i) => s + (i.cantidad_repuesta || 0), 0);
                    return (
                      <tr key={ins.id}>
                        <td className="col-codigo">{ins.codigo || '—'}</td>
                        <td className="col-fecha"><FechaCelda valor={ins.fecha} /></td>
                        <td className="col-texto">{etiquetaBotiquinCorta(ins.botiquin)}</td>
                        <td className="col-texto">{ins.botiquin?.empresa?.nombre || '—'}<span className="celda-secundaria">{ins.botiquin?.area || '—'}</span></td>
                        <td className="col-texto">{ins.responsable ? `${ins.responsable.nombre || ''} ${ins.responsable.apellidos || ''}`.trim() : <span className="text-muted">—</span>}</td>
                        <td>
                          <div className="chips" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                            <span className="chip">{lista.length} ítems</span>
                            {noConf > 0 && <span className="etiqueta-estado etiqueta-estado--peligro">{noConf} no conformes</span>}
                            {repuesto > 0 && <span className="etiqueta-estado etiqueta-estado--alerta">{repuesto} repuestos</span>}
                          </div>
                        </td>
                        <td className="col-acciones">
                          <div className="acciones-fila">
                            <button type="button" className="action-btn view" title="Ver" onClick={() => abrirExistente(ins, 'view')}><Eye size={16} /></button>
                            {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrirExistente(ins, 'edit')}><Edit2 size={16} /></button>}
                            <button type="button" className="action-btn pdf" title="PDF / imprimir" onClick={() => imprimirInspeccion(ins)}><FileText size={16} /></button>
                            {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(ins)}><Trash2 size={16} /></button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Paginacion pagina={paginaHist.pagina} totalPaginas={paginaHist.totalPaginas} onCambiar={setPageHist} total={historialFiltrado.length} unidad="inspecciones" />
          </div>
        </>
      )}

      {/* ── Consumo de insumos ──────────────────────────────────────────── */}
      {tab === 'reporte' && (
        <>
          <ResumenLista
            id="inspeccion-consumo"
            titulo="Dashboard de consumo de insumos"
            items={[
              { etiqueta: 'Insumos', valor: formatoNumero((reporte.insumos || []).length), icono: Package },
              { etiqueta: 'Unidades', valor: formatoNumero((reporte.insumos || []).reduce((s, i) => s + (i.sub_total_cantidad || 0), 0)), icono: ListChecks, tono: 'violeta' },
              { etiqueta: 'Sub total', valor: formatoSoles(reporte.totales?.sub_total), icono: Receipt, tono: 'neutro' },
              { etiqueta: 'IGV (18%)', valor: formatoSoles(reporte.totales?.igv), icono: Receipt, tono: 'alerta' },
              { etiqueta: 'Total general', valor: formatoSoles(reporte.totales?.total), icono: Coins, tono: 'exito' },
            ]}
          >
            <TopLista titulo="Mayor gasto (S/)" formato={formatoSoles}
                      datos={(reporte.insumos || []).map(i => ({ nombre: i.nombre, valor: i.total_soles || 0 })).sort((a, b) => b.valor - a.valor)} />
          </ResumenLista>
          <PanelFiltros
            titulo="Filtros del reporte"
            total={cargandoReporte ? 'Calculando…' : `${formatoNumero(filasReporte.length)} filas`}
            derecha={(
              <button type="button" className="btn btn-secondary btn-sm" onClick={exportarExcel} disabled={!filasReporte.length}>
                <Download size={14} /> Exportar Excel
              </button>
            )}
          >
            <div className="form-group filtro-campo">
              <label className="form-label">Empresa</label>
              <Select styles={selectStyles} {...selectPortalProps} options={empresaOptions} isClearable placeholder="Todas..."
                      value={empresaOptions.find(o => o.value === repFiltros.empresa_id) || null}
                      onChange={opt => {
                        const empresa_id = opt ? opt.value : '';
                        const bot = catalogo.find(b => String(b.id) === repFiltros.botiquin_id);
                        const botiquin_id = empresa_id && bot && String(bot.empresa_id || '') !== empresa_id ? '' : repFiltros.botiquin_id;
                        setRepFiltros({ ...repFiltros, empresa_id, botiquin_id });
                      }} />
            </div>
            <div className="form-group filtro-campo">
              <label className="form-label">Botiquín</label>
              <Select styles={selectStyles} {...selectPortalProps} options={opcionesBotiquinDe(repFiltros.empresa_id)} isClearable placeholder="Todos..."
                      value={opcionesBotiquinDe(repFiltros.empresa_id).find(o => o.value === repFiltros.botiquin_id) || null}
                      onChange={opt => setRepFiltros({ ...repFiltros, botiquin_id: opt ? opt.value : '' })} />
            </div>
            <div className="form-group filtro-campo">
              <label className="form-label">Ubicación</label>
              <Select styles={selectStyles} {...selectPortalProps} isMulti closeMenuOnSelect={false} options={ubicacionOptions} placeholder="Todas..."
                      value={ubicacionOptions.filter(o => repFiltros.ubicaciones.includes(o.value))}
                      onChange={opts => setRepFiltros({ ...repFiltros, ubicaciones: (opts || []).map(o => o.value) })} />
            </div>
            <div className="form-group filtro-campo">
              <label className="form-label">Tipo de equipo</label>
              <Select styles={selectStyles} {...selectPortalProps} isMulti closeMenuOnSelect={false} options={tipoEquipoOptions} placeholder="Todos..."
                      value={tipoEquipoOptions.filter(o => repFiltros.tipos_equipo.includes(o.value))}
                      onChange={opts => setRepFiltros({ ...repFiltros, tipos_equipo: (opts || []).map(o => o.value) })} />
            </div>
            <div className="form-group filtro-campo" style={{ gridColumn: 'span 2' }}>
              <label className="form-label">Producto</label>
              <Select styles={selectStyles} {...selectPortalProps} isMulti closeMenuOnSelect={false} options={productoOptions} placeholder="Todos..."
                      value={productoOptions.filter(o => repFiltros.productos.includes(o.value))}
                      onChange={opts => setRepFiltros({ ...repFiltros, productos: (opts || []).map(o => o.value) })}
                      noOptionsMessage={() => 'Sin resultados'} />
            </div>
            <FiltroFechas etiqueta="Fecha de consumo" valor={repFiltros.rango} onChange={rango => setRepFiltros({ ...repFiltros, rango })} />
            <p className="form-ayuda" style={{ gridColumn: '1 / -1' }}>
              Consumo son las unidades que salieron del almacén para reponer botiquines, según el kardex.
              La fecha es la de la inspección; en las reposiciones sin inspección, la de la salida.
            </p>
          </PanelFiltros>
          <div className="glass-panel panel-tabla">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Código</th>
                    <th>Insumo</th>
                    <th>Presentación</th>
                    <th>Botiquín</th>
                    <th className="col-num">Cantidad</th>
                    <th className="col-num">P. unit. (S/)</th>
                    <th className="col-num">Total (S/)</th>
                  </tr>
                </thead>
                <tbody>
                  {(cargandoReporte || filasReporte.length === 0) && <FilaVacia columnas={8} cargando={cargandoReporte} texto="Sin consumo registrado para los filtros elegidos." />}
                  {!cargandoReporte && filasReporte.map(f => (
                    <tr key={f.clave}>
                      <td className="col-fecha">{fechaSimple(f.fecha)}</td>
                      <td className="col-codigo">{f.codigo}</td>
                      <td className="col-texto">{f.nombre}</td>
                      <td>{f.presentacion}</td>
                      <td className="col-texto">{f.botiquines}</td>
                      <td className="col-num">{f.cantidad}</td>
                      <td className="col-num">{f.precio.toFixed(2)}</td>
                      <td className="col-num">{f.total.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
                {filasReporte.length > 0 && !cargandoReporte && (
                  <tfoot>
                    <tr><td colSpan={7} className="col-num" style={{ fontWeight: 600 }}>Subtotal</td><td className="col-num">{Number(reporte.totales?.sub_total || 0).toFixed(2)}</td></tr>
                    <tr><td colSpan={7} className="col-num" style={{ fontWeight: 600 }}>IGV (18%)</td><td className="col-num">{Number(reporte.totales?.igv || 0).toFixed(2)}</td></tr>
                    <tr><td colSpan={7} className="col-num" style={{ fontWeight: 700 }}>Total general</td><td className="col-num" style={{ fontWeight: 700 }}>{Number(reporte.totales?.total || 0).toFixed(2)}</td></tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── Formulario de inspección ───────────────────────────────────── */}
      {form && (
        <FormModal
          titulo={form.mode === 'view'
            ? `Inspección ${form.codigo || ''}`
            : form.mode === 'edit' ? `Editar inspección ${form.codigo || ''}` : 'Registrar inspección'}
          subtitulo={form.mode === 'create' ? 'El ID (INS0001) se asigna al guardar.' : null}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          ancho={1000}
          soloLectura={soloLectura}
          textoGuardar="Guardar inspección"
          accionesExtra={soloLectura && form.original ? (
            <button type="button" className="btn btn-secondary" onClick={() => imprimirInspeccion(form.original)}>
              <FileText size={16} /> PDF
            </button>
          ) : null}
        >
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label">Fecha y hora de la inspección</label>
              <input type="datetime-local" required className="form-control" disabled={soloLectura}
                     max={aDatetimeLocal(new Date())}
                     value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Responsable de la inspección</label>
              <Select styles={selectStyles} {...selectPortalProps} required options={personalOptions} isDisabled={soloLectura}
                      placeholder="Buscar personal de salud..."
                      value={personalOptions.find(o => o.value === form.responsable_id) || null}
                      onChange={opt => setForm({ ...form, responsable_id: opt ? opt.value : '' })}
                      noOptionsMessage={() => 'Sin resultados'} />
            </div>
            <div className="form-group span-todo">
              <label className="form-label">Botiquín</label>
              <Select styles={selectStyles} {...selectPortalProps} required options={botiquinOptions} isDisabled={soloLectura}
                      placeholder="Buscar botiquín..."
                      value={botiquinOptions.find(o => o.value === form.botiquin_id) || null}
                      onChange={opt => {
                        if (form.mode === 'edit' && form.insumos.some(i => i.repuesta_original)) {
                          if (!window.confirm('Cambiar el botiquín recarga la lista de insumos y devuelve al almacén lo repuesto con esta inspección. ¿Continuar?')) return;
                        }
                        cargarInsumos(opt ? opt.value : '');
                      }}
                      noOptionsMessage={() => 'Sin botiquines activos'} />
            </div>
          </div>

          <div className="form-seccion"><ListChecks size={16} /> Insumos {cargandoInsumos && <span className="text-muted" style={{ fontWeight: 400 }}>(cargando del tipo…)</span>}</div>
          {!soloLectura && (
            <div className="alerta-info" style={{ marginBottom: 12 }}>
              <Info size={16} />
              <span>
                Indique el estado de cada insumo. En <strong>Reponer</strong> anote las unidades que salen del almacén hacia el botiquín:
                se descuentan del stock al guardar la inspección (al editarla se mueve solo la diferencia y al eliminarla se devuelven).
              </span>
            </div>
          )}
          {form.insumos.length > 0 ? (
            <div className="table-container" style={{ border: '1px solid var(--border-color)', borderRadius: 12 }}>
              <table className="table tabla-insumos">
                <thead>
                  <tr>
                    <th>Insumo</th>
                    <th className="col-num">Cant. del tipo</th>
                    <th>Estado</th>
                    <th className="col-num">Reponer</th>
                    <th className="col-num">Stock almacén</th>
                  </tr>
                </thead>
                <tbody>
                  {form.insumos.map(i => {
                    const disponible = disponibleDe(i);
                    const reponer = parseInt(i.cantidad_repuesta, 10) || 0;
                    const excede = reponer > disponible;
                    const sugerido = esNoConforme(i.estado) ? Math.min(i.cantidad, disponible) : 0;
                    return (
                      <tr key={i.medicamento_id}>
                        <td className="col-texto-largo">
                          {i.label}
                          {i.legado && <span className="celda-secundaria">Repuesto antes con el botón anterior (sin cantidad registrada)</span>}
                        </td>
                        <td className="col-num">{i.cantidad}</td>
                        <td style={{ minWidth: 150 }}>
                          {soloLectura ? (
                            <span className={`etiqueta-estado ${esNoConforme(i.estado) ? 'etiqueta-estado--peligro' : 'etiqueta-estado--exito'}`}>{ESTADO_LABEL[i.estado] || i.estado}</span>
                          ) : (
                            <select required className="form-control" value={i.estado} onChange={e => actualizarInsumo(i.medicamento_id, { estado: e.target.value })}>
                              {ESTADOS_INSUMO.map(op => <option key={op.value} value={op.value}>{op.label}</option>)}
                            </select>
                          )}
                        </td>
                        <td className="col-num">
                          {soloLectura ? (
                            reponer ? <strong>{reponer}</strong> : <span className="text-muted">—</span>
                          ) : (
                            <>
                              <input type="number" min={0} max={disponible} step={1} className="form-control input-reponer"
                                     style={excede ? { borderColor: 'var(--danger-color)' } : undefined}
                                     value={i.cantidad_repuesta}
                                     onChange={e => actualizarInsumo(i.medicamento_id, { cantidad_repuesta: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                                     aria-label={`Unidades a reponer de ${i.label}`} />
                              {excede && <span className="stock-aviso text-danger">Máximo {disponible}</span>}
                              {!excede && sugerido > 0 && reponer === 0 && (
                                <button type="button" className="btn-enlace stock-aviso text-warning" onClick={() => actualizarInsumo(i.medicamento_id, { cantidad_repuesta: sugerido })}>
                                  Reponer {sugerido}
                                </button>
                              )}
                            </>
                          )}
                        </td>
                        <td className="col-num">
                          <span className={disponible === 0 ? 'text-danger' : disponible <= 10 ? 'text-warning' : ''}>{stockPorId[i.medicamento_id] ?? '—'}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted" style={{ fontSize: '0.9rem' }}>
              {form.botiquin_id ? 'El tipo de este botiquín no tiene insumos definidos.' : 'Seleccione un botiquín para cargar sus insumos.'}
            </p>
          )}
          {!soloLectura && totalReponer > 0 && (
            <p className="form-ayuda" style={{ marginTop: 8 }}>Se descontarán <strong>{totalReponer}</strong> unidades del almacén al guardar.</p>
          )}

          <div className="form-seccion"><ImagePlus size={16} /> Evidencias</div>
          {!soloLectura && (
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', width: 'fit-content' }}>
              <ImagePlus size={16} /> Adjuntar imágenes
              <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={elegirImagenes} />
            </label>
          )}
          <p className="form-ayuda">Opcional. JPG, PNG, WEBP u otras imágenes (máx. 8 MB c/u).</p>
          {((form.imagenes || []).length > 0 || pendientes.length > 0) ? (
            <div className="insp-img-grid">
              {(form.imagenes || []).map(url => (
                <div className="insp-img-thumb" key={url}>
                  <img src={assetUrl(url)} alt="Adjunto" />
                  {!soloLectura && (
                    <button type="button" className="insp-img-remove" title="Quitar" onClick={() => setForm({ ...form, imagenes: form.imagenes.filter(u => u !== url) })}>
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
              {pendientes.map(p => (
                <div className="insp-img-thumb" key={p.key}>
                  <img src={p.preview} alt="Nueva" />
                  <button type="button" className="insp-img-remove" title="Quitar" onClick={() => quitarPendiente(p.key)}><X size={14} /></button>
                </div>
              ))}
            </div>
          ) : soloLectura && <p className="text-muted" style={{ fontSize: '0.9rem' }}>Sin imágenes adjuntas.</p>}

          <div className="form-group" style={{ marginTop: 16 }}>
            <label className="form-label">Observaciones</label>
            <textarea required rows={3} className="form-control" disabled={soloLectura}
                      placeholder="Estado general del botiquín, faltantes, recomendaciones..."
                      value={form.observaciones} onChange={e => setForm({ ...form, observaciones: e.target.value })} />
          </div>
        </FormModal>
      )}
    </div>
  );
};

export default InspeccionBotiquin;
