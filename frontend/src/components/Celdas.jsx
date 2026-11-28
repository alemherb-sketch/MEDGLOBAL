import { fechaLocalHora, fechaLocalTexto } from '../fecha';

/** Fecha arriba y hora abajo: en dos lineas la columna ocupa la mitad del
 *  ancho que «28/11/2026 18:25» en una sola, y la tabla cabe sin recortes. */
export function FechaCelda({ valor, sinHora = false, vacio = '—' }) {
  if (!valor) return <span className="text-muted">{vacio}</span>;
  return (
    <>
      <span>{fechaLocalTexto(valor)}</span>
      {!sinHora && <span className="celda-secundaria">{fechaLocalHora(valor)}</span>}
    </>
  );
}

/** 'AAAA-MM-DD' (sin hora, p. ej. vencimiento o ingreso) → 'DD/MM/AAAA' sin pasar por Date. */
export function fechaSimple(ymd) {
  const [anio, mes, dia] = String(ymd || '').split('-');
  return anio && mes && dia ? `${dia.slice(0, 2)}/${mes}/${anio}` : (ymd || '—');
}

const TONOS_ESTADO = {
  ACTIVO: 'exito',
  INACTIVO: 'peligro',
  BLOQUEADO: 'peligro',
  CESADO: 'peligro',
  VACACIONES: 'alerta',
  DESCANSO_MEDICO: 'alerta',
};

export function EtiquetaEstado({ estado, tono }) {
  const valor = estado || 'ACTIVO';
  const clase = tono || TONOS_ESTADO[valor] || 'info';
  return <span className={`etiqueta-estado etiqueta-estado--${clase}`}>{valor.replace(/_/g, ' ')}</span>;
}

export function FilaVacia({ columnas, texto = 'No hay registros para los filtros elegidos.', cargando = false }) {
  return (
    <tr>
      <td colSpan={columnas} className="vacio">{cargando ? 'Cargando…' : texto}</td>
    </tr>
  );
}
