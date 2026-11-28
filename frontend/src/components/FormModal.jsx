import { useEffect, useRef } from 'react';
import { AlertCircle, Save, X } from 'lucide-react';

/** Ventana de formulario comun a todas las pantallas.

Lo que antes resolvia cada formulario por su cuenta (o no resolvia):
  - Escape cierra, salvo mientras se guarda.
  - El boton Guardar se deshabilita mientras la peticion esta en curso: un
    doble clic ya no crea dos registros.
  - El error del servidor se muestra dentro del formulario, sin alert(), y sin
    perder lo que el usuario ya escribio.
  - El foco va al primer campo al abrir.
  - Los campos obligatorios (required) llevan asterisco por CSS y el navegador
    no deja enviar el formulario con uno vacio.
*/
export default function FormModal({
  titulo,
  subtitulo = null,
  onCerrar,
  onSubmit,
  guardando = false,
  error = '',
  ancho = 640,
  textoGuardar = 'Guardar',
  soloLectura = false,
  accionesExtra = null,
  children,
}) {
  const cuerpo = useRef(null);

  useEffect(() => {
    const alPresionar = (e) => {
      if (e.key === 'Escape' && !guardando) onCerrar();
    };
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, [guardando, onCerrar]);

  useEffect(() => {
    const primero = cuerpo.current?.querySelector(
      'input:not([type=hidden]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])'
    );
    primero?.focus();
  }, []);

  useEffect(() => {
    if (error) cuerpo.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [error]);

  const enviar = (e) => {
    e.preventDefault();
    if (!guardando && !soloLectura) onSubmit(e);
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="modal-content form-modal" style={{ maxWidth: ancho }}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h3>{titulo}</h3>
            {subtitulo && <p className="modal-subtitulo">{subtitulo}</p>}
          </div>
          <button className="close-btn" type="button" aria-label="Cerrar" onClick={onCerrar} disabled={guardando}>
            <X size={22} />
          </button>
        </div>
        <form onSubmit={enviar} className="form-modal-form">
          <div className="modal-body" ref={cuerpo}>
            {error && (
              <div className="alerta-error" role="alert">
                <AlertCircle size={18} />
                <span>{error}</span>
              </div>
            )}
            {children}
            {!soloLectura && <p className="nota-obligatorios">Los campos marcados con <span>*</span> son obligatorios.</p>}
          </div>
          <div className="modal-footer">
            {accionesExtra}
            <button type="button" className="btn btn-secondary" onClick={onCerrar} disabled={guardando}>
              <X size={16} /> {soloLectura ? 'Cerrar' : 'Cancelar'}
            </button>
            {!soloLectura && (
              <button type="submit" className="btn btn-primary" disabled={guardando}>
                <Save size={16} /> {guardando ? 'Guardando…' : textoGuardar}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

/** Quita espacios al inicio y al final de cada texto antes de enviar: un
 *  «  ACME » no debe valer distinto de «ACME» ni pasar como campo lleno. */
export function limpiarTextos(datos) {
  const limpio = {};
  Object.entries(datos).forEach(([clave, valor]) => {
    limpio[clave] = typeof valor === 'string' ? valor.trim() : valor;
  });
  return limpio;
}

/** Valida que ningun campo de texto quede solo con espacios (el `required` del
 *  navegador los acepta). Devuelve el mensaje o ''. */
export function camposVacios(datos, etiquetas) {
  const faltan = Object.entries(etiquetas)
    .filter(([clave]) => {
      const valor = datos[clave];
      return valor === null || valor === undefined || (typeof valor === 'string' && !valor.trim());
    })
    .map(([, etiqueta]) => etiqueta);
  return faltan.length ? `Complete los campos obligatorios: ${faltan.join(', ')}.` : '';
}
