import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Edit2, Activity, Layers, HardHat, CalendarPlus } from 'lucide-react';
import { apiFetch, apiJson, mensajeDeError } from '../api';
import { enRango, fechaLocalTexto, hayRango, rangoDePeriodo, RANGO_VACIO } from '../fecha';
import { usePermisos } from '../sesion';
import FormModal from '../components/FormModal';
import ResumenLista, { formatoNumero } from '../components/ResumenLista';
import { CampoBusqueda, FiltroFechas, PanelFiltros } from '../components/Filtros';

/** Los tres catalogos que usan los formularios de Atenciones y Planilla. */
const CATALOGOS = [
  {
    tipo: 'sistema', ruta: '/sistemas/', titulo: 'Sistemas clínicos', singular: 'el sistema clínico', nuevo: 'Nuevo sistema clínico',
    placeholder: 'Ej. Respiratorio', icono: Activity,
  },
  {
    tipo: 'clasificacion', ruta: '/clasificaciones/', titulo: 'Contingencias', singular: 'la contingencia', nuevo: 'Nueva contingencia',
    placeholder: 'Ej. Accidente de trabajo', icono: Layers,
  },
  {
    tipo: 'obra', ruta: '/obras/', titulo: 'Obras', singular: 'la obra', nuevo: 'Nueva obra', placeholder: 'Ej. Mina Norte', icono: HardHat,
  },
];

const FILTROS_VACIOS = { search: '', rango: RANGO_VACIO };

const Sistemas = () => {
  const permisos = usePermisos('sistemas');
  const [datos, setDatos] = useState({ sistema: [], clasificacion: [], obra: [] });
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [form, setForm] = useState(null); // { tipo, id, nombre }
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    Promise.all(CATALOGOS.map(c => apiJson(c.ruta).catch(() => [])))
      .then(([sistema, clasificacion, obra]) => setDatos({
        sistema: sistema || [], clasificacion: clasificacion || [], obra: obra || [],
      }));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const filtrados = useMemo(() => {
    const q = filtros.search.trim().toLowerCase();
    const filtrar = (lista) => lista
      .filter(x => (!q || (x.nombre || '').toLowerCase().includes(q)) && enRango(x.created_at, filtros.rango))
      .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '', 'es'));
    return {
      sistema: filtrar(datos.sistema),
      clasificacion: filtrar(datos.clasificacion),
      obra: filtrar(datos.obra),
    };
  }, [datos, filtros]);

  const nuevosDelMes = useMemo(() => {
    const mes = rangoDePeriodo('mes');
    return [...datos.sistema, ...datos.clasificacion, ...datos.obra].filter(x => enRango(x.created_at, mes)).length;
  }, [datos]);

  const abrir = (tipo, item = null) => {
    setError('');
    setForm({ tipo, id: item?.id || null, nombre: item?.nombre || '' });
  };

  const guardar = async () => {
    const catalogo = CATALOGOS.find(c => c.tipo === form.tipo);
    const nombre = form.nombre.trim();
    if (!nombre) { setError('Ingrese el nombre.'); return; }
    setGuardando(true);
    setError('');
    try {
      const res = await apiFetch(form.id ? `${catalogo.ruta}${form.id}` : catalogo.ruta, {
        method: form.id ? 'PUT' : 'POST',
        body: JSON.stringify({ nombre }),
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

  const eliminar = async (catalogo, item) => {
    if (!window.confirm(`¿Eliminar ${catalogo.singular} «${item.nombre}»?`)) return;
    const res = await apiFetch(`${catalogo.ruta}${item.id}`, { method: 'DELETE' });
    if (!res.ok) { alert(await mensajeDeError(res)); return; }
    cargar();
  };

  const catalogoForm = form && CATALOGOS.find(c => c.tipo === form.tipo);
  const hayFiltros = Boolean(filtros.search || hayRango(filtros.rango));
  const total = filtrados.sistema.length + filtrados.clasificacion.length + filtrados.obra.length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Sistemas Clínicos, Contingencias y Obras</h1>
          <p>Catálogos que usan las atenciones y la planilla</p>
        </div>
      </div>

      <ResumenLista
        id="sistemas"
        titulo="Dashboard de catálogos"
        items={[
          { etiqueta: 'Sistemas clínicos', valor: formatoNumero(filtrados.sistema.length), icono: Activity },
          { etiqueta: 'Contingencias', valor: formatoNumero(filtrados.clasificacion.length), icono: Layers, tono: 'violeta' },
          { etiqueta: 'Obras', valor: formatoNumero(filtrados.obra.length), icono: HardHat, tono: 'alerta' },
          { etiqueta: 'Nuevos este mes', valor: formatoNumero(nuevosDelMes), icono: CalendarPlus, tono: 'exito' },
        ]}
      />

      <PanelFiltros total={`${total} registros`} hayFiltros={hayFiltros} onLimpiar={() => setFiltros(FILTROS_VACIOS)}>
        <CampoBusqueda valor={filtros.search} placeholder="Buscar en los tres catálogos..." onChange={search => setFiltros({ ...filtros, search })} />
        <FiltroFechas etiqueta="Fecha de registro" valor={filtros.rango} onChange={rango => setFiltros({ ...filtros, rango })} />
      </PanelFiltros>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        {CATALOGOS.map(catalogo => {
          const lista = filtrados[catalogo.tipo];
          const Icono = catalogo.icono;
          return (
            <div key={catalogo.tipo} className="glass-panel panel-tabla">
              <div className="flex justify-between items-center" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-color)' }}>
                <h2 style={{ fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icono size={18} /> {catalogo.titulo}
                  <span className="panel-filtros-total">{lista.length}</span>
                </h2>
                {permisos.crear && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => abrir(catalogo.tipo)}>
                    <Plus size={15} /> Nuevo
                  </button>
                )}
              </div>
              <div className="table-container">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      {(permisos.editar || permisos.eliminar) && <th className="col-acciones">Acciones</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {lista.length === 0 && (
                      <tr><td colSpan={2} className="vacio">Sin registros</td></tr>
                    )}
                    {lista.map(item => (
                      <tr key={item.id}>
                        <td style={{ fontWeight: 500 }}>
                          {item.nombre}
                          <span className="celda-secundaria" style={{ fontWeight: 400 }}>
                            {item.created_at ? `Registrado el ${fechaLocalTexto(item.created_at)}` : 'Sin fecha de registro'}
                          </span>
                        </td>
                        {(permisos.editar || permisos.eliminar) && (
                          <td className="col-acciones">
                            <div className="acciones-fila">
                              {permisos.editar && <button type="button" className="action-btn edit" title="Editar" onClick={() => abrir(catalogo.tipo, item)}><Edit2 size={15} /></button>}
                              {permisos.eliminar && <button type="button" className="action-btn delete" title="Eliminar" onClick={() => eliminar(catalogo, item)}><Trash2 size={15} /></button>}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      {form && catalogoForm && (
        <FormModal
          titulo={form.id ? `Editar ${catalogoForm.singular.split(' ').slice(1).join(' ')}` : catalogoForm.nuevo}
          onCerrar={() => !guardando && setForm(null)}
          onSubmit={guardar}
          guardando={guardando}
          error={error}
          ancho={480}
        >
          <div className="form-group">
            <label className="form-label">Nombre</label>
            <input
              required
              maxLength={150}
              className="form-control"
              placeholder={catalogoForm.placeholder}
              value={form.nombre}
              onChange={e => setForm({ ...form, nombre: e.target.value })}
            />
          </div>
        </FormModal>
      )}
    </div>
  );
};

export default Sistemas;
