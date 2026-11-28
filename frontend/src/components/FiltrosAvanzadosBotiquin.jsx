import Select from 'react-select';
import { EQUIPOS, UBICACIONES, selectPortalProps, selectStyles } from '../pages/botiquinShared';
import { CampoBusqueda, PanelFiltros } from './Filtros';

/** Filtros avanzados de Botiquín, compartidos con Inspección.

`extras` agrega campos al final de la misma grilla (botiquín, fechas...). */
export default function FiltrosAvanzadosBotiquin({
  filters,
  onChange,
  empresaOptions = [],
  tipoEquipoNombres = [],
  onEmpresaChange,
  extras = null,
  title = 'Filtros',
  headerRight = null,
  searchPlaceholder = 'Código, tipo, empresa...',
  total = null,
  onLimpiar = null,
  hayFiltros = false,
}) {
  const setCampo = (campo, valor) => onChange({ ...filters, [campo]: valor });

  return (
    <PanelFiltros titulo={title} derecha={headerRight} total={total} onLimpiar={onLimpiar} hayFiltros={hayFiltros}>
      <CampoBusqueda valor={filters.search || ''} placeholder={searchPlaceholder} onChange={v => setCampo('search', v)} />
      <div className="form-group filtro-campo">
        <label className="form-label">Tipo de equipo</label>
        <select className="form-control" value={filters.tipo_equipo || ''} onChange={e => setCampo('tipo_equipo', e.target.value)}>
          <option value="">Todos</option>
          {tipoEquipoNombres.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Ubicación</label>
        <select className="form-control" value={filters.ubicacion || ''} onChange={e => setCampo('ubicacion', e.target.value)}>
          <option value="">Todas</option>
          {UBICACIONES.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Área</label>
        <input className="form-control" placeholder="Filtrar por área..." value={filters.area || ''} onChange={e => setCampo('area', e.target.value)} />
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Empresa</label>
        <Select
          styles={selectStyles}
          {...selectPortalProps}
          options={empresaOptions}
          isClearable
          placeholder="Todas..."
          value={empresaOptions.find(o => o.value === filters.empresa_id) || null}
          onChange={opt => {
            const empresa_id = opt ? opt.value : '';
            if (onEmpresaChange) onEmpresaChange(empresa_id);
            else setCampo('empresa_id', empresa_id);
          }}
          noOptionsMessage={() => 'Sin resultados'}
        />
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Equipo</label>
        <select className="form-control" value={filters.equipo || ''} onChange={e => setCampo('equipo', e.target.value)}>
          <option value="">Todos</option>
          {EQUIPOS.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Estado</label>
        <select className="form-control" value={filters.estado || ''} onChange={e => setCampo('estado', e.target.value)}>
          <option value="">Todos</option>
          <option value="ACTIVO">Activo</option>
          <option value="INACTIVO">Inactivo</option>
        </select>
      </div>
      {extras}
    </PanelFiltros>
  );
}
