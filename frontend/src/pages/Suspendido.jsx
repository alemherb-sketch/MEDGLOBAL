import { MENSAJE_SUSPENSION_KEY } from '../api';

/** Aviso del proveedor cuando suspendio el servicio desde el panel de ERPGEST.
 *
 * El API responde 503 con motivo "suspendido" a cualquier peticion (api.js
 * guarda el mensaje y trae hasta aca). No hay nada que hacer en esta pantalla
 * mas que leer el aviso; "Volver a intentar" sirve cuando ya se reactivo. */
export default function Suspendido() {
  const mensaje =
    sessionStorage.getItem(MENSAJE_SUSPENSION_KEY) || 'El servicio está suspendido temporalmente.';
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f1f5f9', padding: 24 }}>
      <div
        style={{
          maxWidth: 460, background: '#fff', borderRadius: 16, padding: 32, textAlign: 'center',
          boxShadow: '0 10px 30px rgba(15,23,42,.08)', color: '#0f172a',
        }}
      >
        <div style={{ fontSize: '2.2rem' }} aria-hidden="true">⏸</div>
        <h1 style={{ fontSize: '1.3rem', margin: '.6rem 0' }}>Servicio suspendido</h1>
        <p style={{ color: '#475569', lineHeight: 1.5, margin: '0 0 1.2rem' }}>{mensaje}</p>
        <button
          type="button"
          onClick={() => { window.location.hash = '#/login'; }}
          style={{ padding: '.55rem 1.1rem', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
        >
          Volver a intentar
        </button>
      </div>
    </div>
  );
}
