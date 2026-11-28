import { CalendarRange, Filter, RotateCcw, Search } from 'lucide-react';
import { PERIODOS, periodoDeRango, rangoDePeriodo, RANGO_VACIO } from '../fecha';

/** Piezas comunes de la barra de filtros de todos los listados.

Antes cada pantalla armaba la suya: unas con un solo dia, otras sin fecha, y
con anchos distintos. Ahora todas usan la misma grilla, el mismo buscador y el
mismo filtro de fecha (periodo rapido + desde/hasta). */

export function PanelFiltros({ titulo = 'Filtros', children, derecha = null, onLimpiar, hayFiltros = false, total = null }) {
  return (
    <div className="glass-panel panel-filtros mb-4">
      <div className="panel-filtros-cabecera">
        <div className="panel-filtros-titulo">
          <Filter size={16} />
          <strong>{titulo}</strong>
          {total != null && <span className="panel-filtros-total">{total}</span>}
        </div>
        <div className="panel-filtros-acciones">
          {onLimpiar && hayFiltros && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onLimpiar}>
              <RotateCcw size={14} /> Limpiar filtros
            </button>
          )}
          {derecha}
        </div>
      </div>
      <div className="filtros-grid">{children}</div>
    </div>
  );
}

export function CampoBusqueda({ valor, onChange, placeholder = 'Buscar...', etiqueta = 'Buscar', ancho = 2 }) {
  return (
    <div className="form-group filtro-campo" style={{ gridColumn: `span ${ancho}` }}>
      <label className="form-label">{etiqueta}</label>
      <div className="input-con-icono">
        <Search size={16} />
        <input
          className="form-control"
          placeholder={placeholder}
          value={valor}
          onChange={e => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

/** Periodo rapido + desde/hasta. `valor` = { desde, hasta } en 'AAAA-MM-DD' local.

`campos` (opcional) agrega un selector de QUE fecha se filtra cuando el listado
tiene mas de una con sentido (p. ej. vencimiento o registro en el catalogo). */
export function FiltroFechas({ valor = RANGO_VACIO, onChange, etiqueta = 'Fecha', campos = null, campo, onCampoChange }) {
  const periodo = periodoDeRango(valor);
  const cambiarPeriodo = (p) => {
    if (p === 'personalizado') return;
    onChange(rangoDePeriodo(p));
  };
  return (
    <>
      {campos && campos.length > 1 && (
        <div className="form-group filtro-campo">
          <label className="form-label">Filtrar por</label>
          <select className="form-control" value={campo} onChange={e => onCampoChange(e.target.value)}>
            {campos.map(c => <option key={c.valor} value={c.valor}>{c.etiqueta}</option>)}
          </select>
        </div>
      )}
      <div className="form-group filtro-campo">
        <label className="form-label">
          <CalendarRange size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          {campos && campos.length > 1 ? 'Periodo' : etiqueta}
        </label>
        <select className="form-control" value={periodo} onChange={e => cambiarPeriodo(e.target.value)}>
          {PERIODOS.map(p => (
            <option key={p.valor} value={p.valor} disabled={p.valor === 'personalizado'}>{p.etiqueta}</option>
          ))}
        </select>
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Desde</label>
        <input
          type="date"
          className="form-control"
          value={valor.desde || ''}
          max={valor.hasta || undefined}
          onChange={e => onChange({ ...valor, desde: e.target.value })}
        />
      </div>
      <div className="form-group filtro-campo">
        <label className="form-label">Hasta</label>
        <input
          type="date"
          className="form-control"
          value={valor.hasta || ''}
          min={valor.desde || undefined}
          onChange={e => onChange({ ...valor, hasta: e.target.value })}
        />
      </div>
    </>
  );
}

/** Pie de tabla con paginas. Igual en todos los listados (20 filas por pagina). */
export function Paginacion({ pagina, totalPaginas, onCambiar, total, unidad = 'registros' }) {
  if (totalPaginas <= 1) {
    return total != null ? <div className="paginacion"><span>{total} {unidad}</span></div> : null;
  }
  return (
    <div className="paginacion">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCambiar(Math.max(0, pagina - 1))} disabled={pagina === 0}>
        Anterior
      </button>
      <span>Página {pagina + 1} de {totalPaginas}{total != null ? ` · ${total} ${unidad}` : ''}</span>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCambiar(Math.min(totalPaginas - 1, pagina + 1))} disabled={pagina >= totalPaginas - 1}>
        Siguiente
      </button>
    </div>
  );
}

/** Corta una lista en paginas sin quedar en una pagina que ya no existe al filtrar. */
export function paginar(lista, pagina, tamano = 20) {
  const totalPaginas = Math.max(1, Math.ceil(lista.length / tamano));
  const segura = Math.min(pagina, totalPaginas - 1);
  return { filas: lista.slice(segura * tamano, (segura + 1) * tamano), pagina: segura, totalPaginas };
}
