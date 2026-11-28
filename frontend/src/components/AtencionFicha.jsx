import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { fechaLocalTexto } from '../fecha';

const folio = (a) => (a.folio ? `#${a.folio.toString().padStart(4, '0')}` : '—');

const leerJson = (valor) => {
  if (!valor) return {};
  if (typeof valor === 'object') return valor;
  try { return JSON.parse(valor); } catch { return {}; }
};

const medico = (a) => (a.personal_salud ? `Dr(a). ${a.personal_salud.apellidos}` : 'Médico Responsable');

/** Ficha de atencion y receta, listas para imprimir.

Va como hija directa de `.atenciones-page`: la hoja de impresion oculta todo
lo demas de la pagina y deja solo este modal. */
export default function AtencionFicha({ atencion: a, onCerrar }) {
  const [modo, setModo] = useState('ficha');

  useEffect(() => {
    const limpiar = () => document.body.classList.remove('printing-atencion', 'printing-ficha', 'printing-receta');
    const alPresionar = (e) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('afterprint', limpiar);
    window.addEventListener('keydown', alPresionar);
    return () => {
      window.removeEventListener('afterprint', limpiar);
      window.removeEventListener('keydown', alPresionar);
      limpiar();
    };
  }, [onCerrar]);

  const imprimir = (cual) => {
    setModo(cual);
    document.body.classList.remove('printing-ficha', 'printing-receta');
    document.body.classList.add('printing-atencion', cual === 'ficha' ? 'printing-ficha' : 'printing-receta');
    setTimeout(() => window.print(), 150);
  };

  const funciones = leerJson(a.funciones_biologicas);
  const signos = leerJson(a.signos_vitales);
  const recuadro = { marginTop: 5, whiteSpace: 'pre-wrap', background: '#f9f9f9', padding: 10, border: '1px solid #eee', borderRadius: 4 };

  return (
    <div className="modal-overlay atencion-print-modal" style={{ padding: '20px 0' }}>
      <div className="modal-content" style={{ maxWidth: 820, maxHeight: '92vh', overflowY: 'auto' }}>
        <div className="modal-header hide-on-print" style={{ position: 'sticky', top: 0, zIndex: 10, background: '#172033' }}>
          <h3>Ficha de atención {folio(a)}</h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => imprimir('receta')}><Printer size={15} /> Imprimir receta</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => imprimir('ficha')}><Printer size={15} /> Imprimir ficha</button>
            <button type="button" className="close-btn" aria-label="Cerrar" onClick={onCerrar}><X size={22} /></button>
          </div>
        </div>

        <div className={`modal-body ${modo === 'ficha' ? 'ficha-print-mode' : 'receta-print-mode'}`} style={{ padding: 0 }}>
          {/* FICHA */}
          <div className="ficha-content" style={{ padding: 30, background: 'white', color: 'black' }}>
            <div style={{ textAlign: 'center', marginBottom: 30, borderBottom: '2px solid #333', paddingBottom: 15 }}>
              <img src="/logo.png" alt="MEDGLOBAL" style={{ maxHeight: 60, marginBottom: 10 }} />
              <h2 style={{ fontSize: 18, margin: 0, fontWeight: 'normal', color: '#555' }}>FICHA DE ATENCIÓN / TÓPICO OCUPACIONAL</h2>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 15, marginBottom: 25, fontSize: 14 }}>
              <div><strong>N° de Ficha:</strong> {folio(a)}</div>
              <div><strong>Fecha:</strong> {fechaLocalTexto(a.fecha)}</div>
              <div><strong>Hora de Atención:</strong> {a.hora_ingreso || '--'}</div>
            </div>

            <h4 style={{ borderBottom: '1px solid #ccc', paddingBottom: 5, marginTop: 20, color: '#333' }}>I. DATOS DEL PACIENTE</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 14 }}>
              <div><strong>Paciente:</strong> {a.trabajador ? `${a.trabajador.nombre} ${a.trabajador.apellidos}` : '--'}</div>
              <div><strong>DNI:</strong> {a.trabajador?.dni || '--'}</div>
              <div><strong>Edad:</strong> {a.edad || '--'}</div>
              <div><strong>Residencia:</strong> {a.residencia || '--'}</div>
              <div><strong>Empresa:</strong> {a.empresa ? a.empresa.nombre : '--'}</div>
              <div><strong>Obra:</strong> {a.sede_atencion || a.trabajador?.obra || '--'}</div>
              <div><strong>Área / Cargo:</strong> {a.cargo || '--'}</div>
            </div>

            <h4 style={{ borderBottom: '1px solid #ccc', paddingBottom: 5, marginTop: 25, color: '#333' }}>II. EVALUACIÓN MÉDICA</h4>
            <div style={{ fontSize: 14, marginBottom: 10 }}>
              <strong>Anamnesis / Motivo de Consulta:</strong>
              <p style={recuadro}>{a.descripcion}</p>
            </div>
            <div style={{ fontSize: 14, marginBottom: 10 }}>
              <strong>Funciones Biológicas:</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5, ...recuadro }}>
                <div>Apetito: {funciones.apetito || '--'}</div>
                <div>Sed: {funciones.sed || '--'}</div>
                <div>Sueño: {funciones.sueno || '--'}</div>
                <div>E. Ánimo: {funciones.estado_animo || '--'}</div>
                <div>Orina: {funciones.orina || '--'}</div>
                <div>Deposiciones: {funciones.deposiciones || '--'}</div>
              </div>
            </div>
            <div style={{ fontSize: 14, marginBottom: 10 }}>
              <strong>Signos Vitales:</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5, ...recuadro }}>
                <div>P. Arterial: {signos.presion_arterial || '--'}</div>
                <div>F. Cardiaca: {signos.frec_cardiaca || '--'}</div>
                <div>F. Respiratoria: {signos.frec_respiratoria || '--'}</div>
                <div>Temperatura: {signos.temperatura || '--'}</div>
                <div>SPO2: {signos.spo2 || '--'}</div>
                <div>Peso: {signos.peso || '--'}</div>
                <div>Talla: {signos.talla || '--'}</div>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 15, fontSize: 14, marginBottom: 10 }}>
              <div><strong>Examen Físico:</strong><p style={{ ...recuadro, minHeight: 40 }}>{a.examen_fisico || '--'}</p></div>
              <div><strong>Exámenes Auxiliares:</strong><p style={{ ...recuadro, minHeight: 40 }}>{a.examenes_auxiliares || '--'}</p></div>
            </div>

            <h4 style={{ borderBottom: '1px solid #ccc', paddingBottom: 5, marginTop: 25, color: '#333' }}>III. DIAGNÓSTICO</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10, fontSize: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><strong>Sistema:</strong> {a.sistema?.nombre || '--'}</div>
                <div><strong>Contingencia:</strong> {a.clasificacion?.nombre || '--'}</div>
              </div>
              <div style={{ marginTop: 10, padding: 10, background: '#f0f4f8', border: '1px solid #dce4ec', borderRadius: 4 }}>
                {a.codigo_diagnostico && <div style={{ marginBottom: 5 }}><strong>Diag. Anterior:</strong> {a.codigo_diagnostico} - {a.diagnostico}</div>}
                {a.diagnostico_1 && <div style={{ marginBottom: 5 }}><strong>Diag. Principal:</strong> {a.diagnostico_1}</div>}
                {a.diagnostico_2 && <div style={{ marginBottom: 5 }}><strong>Diag. Secundario 1:</strong> {a.diagnostico_2}</div>}
                {a.diagnostico_3 && <div style={{ marginBottom: 5 }}><strong>Diag. Secundario 2:</strong> {a.diagnostico_3}</div>}
              </div>
              <div><strong>Detalles / Tratamiento:</strong><p style={recuadro}>{a.tratamiento || '--'}</p></div>
            </div>

            <h4 style={{ borderBottom: '1px solid #ccc', paddingBottom: 5, marginTop: 25, color: '#333' }}>IV. RECETA Y DESTINO</h4>
            <div style={{ fontSize: 14, marginBottom: 15 }}>
              <strong>Medicamentos Recetados / Entregados:</strong>
              {a.medicamentos?.length ? (
                <ul style={{ marginTop: 5, paddingLeft: 20 }}>
                  {a.medicamentos.map((m, i) => (
                    <li key={i}>{m.medicamento?.nombre} {m.medicamento?.presentacion} - <strong>{m.cantidad} unid.</strong></li>
                  ))}
                </ul>
              ) : <p style={{ marginTop: 5 }}>No se recetaron medicamentos.</p>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 14 }}>
              <div><strong>Destino:</strong> {a.destino || '--'}</div>
              <div><strong>Observaciones:</strong> {a.observaciones || '--'}</div>
            </div>

            <div style={{ marginTop: 60, display: 'flex', justifyContent: 'space-around', textAlign: 'center' }}>
              <div>
                <div style={{ borderBottom: '1px solid black', width: 200, marginBottom: 5 }} />
                <div style={{ fontSize: 12 }}>Firma del Paciente</div>
              </div>
              <div>
                <div style={{ borderBottom: '1px solid black', width: 200, marginBottom: 5 }} />
                <div style={{ fontSize: 12 }}>
                  {medico(a)}<br />
                  {a.personal_salud?.cmp ? `CMP: ${a.personal_salud.cmp}` : ''}
                </div>
              </div>
            </div>
          </div>

          {/* RECETA */}
          <div className="receta-content print-only" style={{ padding: 30, background: 'white', color: 'black' }}>
            <div style={{ textAlign: 'center', marginBottom: 30, borderBottom: '2px solid #333', paddingBottom: 15 }}>
              <img src="/logo.png" alt="MEDGLOBAL" style={{ maxHeight: 60, marginBottom: 10 }} />
              <h2 style={{ fontSize: 18, margin: 0, fontWeight: 'normal', color: '#555' }}>RECETA MÉDICA OCUPACIONAL</h2>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 15, marginBottom: 25, fontSize: 14 }}>
              <div><strong>N° de Atención:</strong> {folio(a)}</div>
              <div><strong>Fecha y Hora:</strong> {fechaLocalTexto(a.fecha)} {a.hora_ingreso || ''}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 14, marginBottom: 30 }}>
              <div style={{ gridColumn: 'span 2' }}><strong>Apellidos y Nombres:</strong> {a.trabajador ? `${a.trabajador.nombre} ${a.trabajador.apellidos}` : '--'}</div>
              <div><strong>Empresa:</strong> {a.empresa ? a.empresa.nombre : '--'}</div>
              <div><strong>Cargo:</strong> {a.cargo || '--'}</div>
            </div>
            <h4 style={{ borderBottom: '1px solid #ccc', paddingBottom: 5, color: '#333' }}>MEDICAMENTOS INDICADOS</h4>
            <div style={{ fontSize: 14, marginBottom: 40, minHeight: 200 }}>
              {a.medicamentos?.length ? (
                <ul style={{ marginTop: 15, paddingLeft: 20, lineHeight: 2 }}>
                  {a.medicamentos.map((m, i) => (
                    <li key={i}>
                      <strong>{m.medicamento?.nombre} {m.medicamento?.presentacion}</strong>
                      <span style={{ marginLeft: 20 }}>Cantidad: {m.cantidad} unid.</span>
                    </li>
                  ))}
                </ul>
              ) : <p style={{ marginTop: 15 }}>No se recetaron medicamentos.</p>}
            </div>
            <div style={{ marginTop: 80, display: 'flex', justifyContent: 'space-around', textAlign: 'center' }}>
              <div>
                <div style={{ borderBottom: '1px solid black', width: 200, marginBottom: 5 }} />
                <div style={{ fontSize: 12 }}>Firma del Usuario</div>
              </div>
              <div>
                <div style={{ borderBottom: '1px solid black', width: 200, marginBottom: 5 }} />
                <div style={{ fontSize: 12 }}>
                  {medico(a)}<br />
                  {a.personal_salud?.cmp ? `CMP: ${a.personal_salud.cmp}` : ''}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Hoja de impresion de la ficha y la receta (se monta una vez en la pagina). */
export function EstilosImpresionAtencion() {
  return (
    <style>{`
      @media screen {
        .print-only { display: none !important; }
      }
      @media print {
        @page { size: portrait; margin: 12mm; }
        body.printing-atencion { background: #fff !important; }
        body.printing-atencion .sidebar,
        body.printing-atencion .atenciones-page > *:not(.atencion-print-modal) { display: none !important; }
        body.printing-atencion .app-layout,
        body.printing-atencion .main-content,
        body.printing-atencion .atenciones-page {
          display: block !important; margin: 0 !important; padding: 0 !important; width: 100% !important; max-width: none !important;
        }
        body.printing-atencion .atencion-print-modal {
          position: static !important; inset: auto !important; display: block !important; background: none !important;
          padding: 0 !important; margin: 0 !important; overflow: visible !important; width: 100% !important;
          height: auto !important; min-height: 0 !important; box-shadow: none !important;
        }
        body.printing-atencion .atencion-print-modal .modal-content {
          position: static !important; max-height: none !important; overflow: visible !important; box-shadow: none !important;
          border: none !important; width: 100% !important; max-width: 100% !important; margin: 0 !important;
          padding: 0 !important; border-radius: 0 !important; background: #fff !important;
        }
        body.printing-atencion .modal-body { overflow: visible !important; padding: 0 !important; }
        body.printing-atencion .hide-on-print { display: none !important; }
        body.printing-atencion .ficha-content,
        body.printing-atencion .receta-content { position: static !important; width: 100% !important; }
        body.printing-atencion.printing-ficha .receta-content { display: none !important; }
        body.printing-atencion.printing-receta .ficha-content { display: none !important; }
        body.printing-atencion.printing-receta .receta-content { display: block !important; }
        body.printing-atencion .ficha-content h4,
        body.printing-atencion .receta-content h4 { page-break-after: avoid; break-after: avoid-page; }
      }
    `}</style>
  );
}
