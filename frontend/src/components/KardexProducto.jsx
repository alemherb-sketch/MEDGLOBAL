import { useEffect, useState } from 'react';
import { X, TrendingUp, TrendingDown } from 'lucide-react';
import { apiJson } from '../api';
import { FechaCelda, FilaVacia } from './Celdas';

/** Detalle de un movimiento: de donde vino (atencion, inspeccion, manual), lote y quien lo hizo. */
export function DetalleMovimiento({ k }) {
  const nada = !k.observacion && !k.lote && !k.fecha_vencimiento && !k.usuario;
  if (nada) return <span className="text-muted">—</span>;
  return (
    <>
      {k.observacion && <span>{k.observacion}</span>}
      {(k.lote || k.fecha_vencimiento) && (
        <span className="celda-secundaria">
          {[k.lote && `Lote ${k.lote}`, k.fecha_vencimiento && `Vence ${k.fecha_vencimiento}`].filter(Boolean).join(' · ')}
        </span>
      )}
      {k.usuario && <span className="celda-secundaria">Por: {k.usuario}</span>}
    </>
  );
}

export function TipoMovimiento({ tipo }) {
  const ingreso = tipo === 'INGRESO';
  return (
    <span className={`etiqueta-estado ${ingreso ? 'etiqueta-estado--exito' : 'etiqueta-estado--peligro'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {ingreso ? <TrendingUp size={13} /> : <TrendingDown size={13} />} {ingreso ? 'Ingreso' : 'Salida'}
    </span>
  );
}

/** Historial completo de un producto (se abre desde el Catalogo y desde Almacen). */
export default function KardexProducto({ medicamento, onCerrar }) {
  const [movimientos, setMovimientos] = useState(null);

  useEffect(() => {
    apiJson(`/kardex/${medicamento.id}`).then(setMovimientos).catch(() => setMovimientos([]));
  }, [medicamento.id]);

  useEffect(() => {
    const alPresionar = (e) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, [onCerrar]);

  const lista = movimientos || [];
  const ingresos = lista.filter(k => k.tipo_movimiento === 'INGRESO').reduce((s, k) => s + (k.cantidad || 0), 0);
  const salidas = lista.filter(k => k.tipo_movimiento === 'SALIDA').reduce((s, k) => s + (k.cantidad || 0), 0);

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal-content form-modal" style={{ maxWidth: 860 }}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h3>Kardex físico – valorizado</h3>
            <p className="modal-subtitulo">{medicamento.codigo} · {medicamento.nombre} ({medicamento.presentacion})</p>
          </div>
          <button className="close-btn" type="button" aria-label="Cerrar" onClick={onCerrar}><X size={22} /></button>
        </div>
        <div className="modal-body">
          <div className="resumen-kpis" style={{ marginBottom: 16 }}>
            <div className="kpi"><span className="kpi-texto"><span className="kpi-etiqueta">Stock actual</span><span className="kpi-valor">{medicamento.stock_actual}</span></span></div>
            <div className="kpi kpi--exito"><span className="kpi-texto"><span className="kpi-etiqueta">Ingresos</span><span className="kpi-valor">+{ingresos}</span></span></div>
            <div className="kpi kpi--peligro"><span className="kpi-texto"><span className="kpi-etiqueta">Salidas</span><span className="kpi-valor">-{salidas}</span></span></div>
            <div className="kpi kpi--neutro"><span className="kpi-texto"><span className="kpi-etiqueta">Movimientos</span><span className="kpi-valor">{lista.length}</span></span></div>
          </div>
          <div className="table-container" style={{ border: '1px solid var(--border-color)', borderRadius: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Movimiento</th>
                  <th>Detalle</th>
                  <th className="col-num">Cantidad</th>
                  <th className="col-num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {(movimientos === null || lista.length === 0) && (
                  <FilaVacia columnas={5} cargando={movimientos === null} texto="No hay movimientos registrados para este producto." />
                )}
                {lista.map(k => (
                  <tr key={k.id}>
                    <td className="col-fecha"><FechaCelda valor={k.fecha} /></td>
                    <td><TipoMovimiento tipo={k.tipo_movimiento} /></td>
                    <td className="col-texto-largo"><DetalleMovimiento k={k} /></td>
                    <td className="col-num" style={{ fontWeight: 700, color: k.tipo_movimiento === 'INGRESO' ? '#34d399' : '#f87171' }}>
                      {k.tipo_movimiento === 'INGRESO' ? '+' : '-'}{k.cantidad}
                    </td>
                    <td className="col-num" style={{ fontWeight: 700 }}>{k.saldo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onCerrar}><X size={16} /> Cerrar</button>
        </div>
      </div>
    </div>
  );
}
