import { useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';

/** Dashboard de cada listado: las cifras clave de la pantalla.

Se calcula sobre lo que el usuario esta mirando (despues de la busqueda y del
filtro de fecha), asi que responde a los filtros. Se puede ocultar y la
preferencia queda guardada por pantalla. */

const claveGuardada = (id) => `medglobal_resumen_${id}`;

export function formatoNumero(valor) {
  return Number(valor || 0).toLocaleString('es-PE');
}

export function formatoSoles(valor) {
  return `S/ ${Number(valor || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ResumenLista({ id, titulo = 'Dashboard', items = [], children = null }) {
  const [abierto, setAbierto] = useState(() => localStorage.getItem(claveGuardada(id)) !== 'oculto');

  const alternar = () => {
    const siguiente = !abierto;
    setAbierto(siguiente);
    localStorage.setItem(claveGuardada(id), siguiente ? 'visible' : 'oculto');
  };

  return (
    <section className={`resumen-lista ${abierto ? '' : 'resumen-lista--cerrado'}`} aria-label={titulo}>
      <button type="button" className="resumen-lista-cabecera" onClick={alternar} aria-expanded={abierto}>
        <span className="resumen-lista-titulo">
          <BarChart3 size={16} /> {titulo}
        </span>
        <span className="resumen-lista-alternar">
          {abierto ? <>Ocultar <ChevronUp size={15} /></> : <>Mostrar <ChevronDown size={15} /></>}
        </span>
      </button>
      {abierto && (
        <div className="resumen-lista-cuerpo">
          <div className="resumen-kpis">
            {items.filter(Boolean).map(item => (
              <Kpi key={item.etiqueta} {...item} />
            ))}
          </div>
          {children && <div className="resumen-extra">{children}</div>}
        </div>
      )}
    </section>
  );
}

export function Kpi({ etiqueta, valor, icono: Icono, tono = 'primario', detalle, onClick }) {
  const contenido = (
    <>
      {Icono && <span className="kpi-icono"><Icono size={20} /></span>}
      <span className="kpi-texto">
        <span className="kpi-etiqueta">{etiqueta}</span>
        <span className="kpi-valor">{valor}</span>
        {detalle && <span className="kpi-detalle">{detalle}</span>}
      </span>
    </>
  );
  if (onClick) {
    return <button type="button" className={`kpi kpi--${tono} kpi--accion`} onClick={onClick}>{contenido}</button>;
  }
  return <div className={`kpi kpi--${tono}`}>{contenido}</div>;
}

/** Ranking corto con barras: los 5 diagnosticos, obras o productos con mas registros. */
export function TopLista({ titulo, datos = [], vacio = 'Sin datos en el periodo', formato = formatoNumero, limite = 5 }) {
  const lista = datos.slice(0, limite);
  const maximo = Math.max(1, ...lista.map(d => d.valor || 0));
  return (
    <div className="top-lista">
      <h4>{titulo}</h4>
      {lista.length === 0 ? (
        <p className="text-muted top-lista-vacio">{vacio}</p>
      ) : (
        <ol>
          {lista.map(d => (
            <li key={d.nombre}>
              <div className="top-lista-fila">
                <span className="top-lista-nombre" title={d.nombre}>{d.nombre}</span>
                <span className="top-lista-valor">{formato(d.valor)}</span>
              </div>
              <div className="top-lista-barra"><span style={{ width: `${Math.max(4, (d.valor / maximo) * 100)}%` }} /></div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Cuenta ocurrencias por clave y devuelve [{nombre, valor}] de mayor a menor. */
export function contarPor(lista, obtenerClave, obtenerValor = () => 1) {
  const conteo = new Map();
  lista.forEach(item => {
    const clave = obtenerClave(item);
    if (!clave) return;
    conteo.set(clave, (conteo.get(clave) || 0) + (Number(obtenerValor(item)) || 0));
  });
  return [...conteo.entries()]
    .map(([nombre, valor]) => ({ nombre, valor }))
    .sort((a, b) => b.valor - a.valor || a.nombre.localeCompare(b.nombre, 'es'));
}
