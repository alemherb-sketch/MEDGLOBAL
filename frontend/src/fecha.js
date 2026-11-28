/** Fechas de atencion.

El backend guarda DateTime UTC sin tzinfo. FastAPI las serializa como
`2026-09-26T04:28:00` (sin Z). `new Date` eso lo toma como hora local: en
Peru (UTC-5) una atencion de las 23:28 de ayer aparece como el dia siguiente
con una hora que todavia no llega.
*/

function tieneZona(texto) {
  return /[zZ]|[+-]\d{2}:?\d{2}$/.test(texto);
}

export function parseFechaUtc(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor;
  }
  const texto = String(valor).trim();
  if (!texto) return null;
  const normalizado = texto.includes('T') ? texto : texto.replace(' ', 'T');
  const conZona = tieneZona(normalizado) ? normalizado : `${normalizado}Z`;
  const fecha = new Date(conZona);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

export function fechaLocalYmd(valor) {
  const fecha = parseFechaUtc(valor) || new Date();
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fechaLocalTexto(valor) {
  const fecha = parseFechaUtc(valor);
  return fecha ? fecha.toLocaleDateString() : '—';
}

export function fechaLocalHora(valor) {
  const fecha = parseFechaUtc(valor);
  // Hora y minutos con dos digitos: cortar toLocaleTimeString() en 5
  // caracteres dejaba «8:02:» cuando la hora tenia un solo digito.
  return fecha ? fecha.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
}

export function localYmdHoraAIso(ymd, hora = '00:00') {
  const [y, m, day] = String(ymd || '').split('-').map(Number);
  const [hh, mm] = String(hora || '00:00').split(':').map(Number);
  return new Date(y, m - 1, day, hh || 0, mm || 0, 0).toISOString();
}

/* ── Filtros de fecha de los listados ──────────────────────────────────────

Un rango es { desde: 'AAAA-MM-DD', hasta: 'AAAA-MM-DD' } en dias LOCALES, con
los dos extremos incluidos y cualquiera de los dos vacio = sin limite. */

const dosDigitos = (n) => String(n).padStart(2, '0');

/** 'AAAA-MM-DD' de un Date en hora local. */
export function ymdDeFecha(fecha) {
  return `${fecha.getFullYear()}-${dosDigitos(fecha.getMonth() + 1)}-${dosDigitos(fecha.getDate())}`;
}

/** Dia local en que cae un valor de la API, o '' si no tiene fecha.

A diferencia de fechaLocalYmd, un valor vacio NO es «hoy». Y una fecha sin hora
('2026-08-05': ingreso, vencimiento) se toma tal cual: pasarla por Date la leeria
como medianoche UTC y en Peru caeria el dia anterior. */
export function ymdLocalDe(valor) {
  if (!valor) return '';
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? '' : ymdDeFecha(valor);
  const texto = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const fecha = parseFechaUtc(texto);
  return fecha ? ymdDeFecha(fecha) : '';
}

export const RANGO_VACIO = { desde: '', hasta: '' };

export const hayRango = (rango) => Boolean(rango?.desde || rango?.hasta);

/** ¿El valor cae dentro del rango? Sin rango, todo entra; sin fecha, con rango, no. */
export function enRango(valor, rango) {
  if (!hayRango(rango)) return true;
  const dia = ymdLocalDe(valor);
  if (!dia) return false;
  if (rango.desde && dia < rango.desde) return false;
  if (rango.hasta && dia > rango.hasta) return false;
  return true;
}

/** El rango como instantes ISO para el API: [inicio del dia `desde`, inicio del
 *  dia siguiente a `hasta`). Asi el servidor compara en UTC sin correr el dia. */
export function rangoAIso(rango) {
  const resultado = {};
  if (rango?.desde) resultado.desde = localYmdHoraAIso(rango.desde, '00:00');
  if (rango?.hasta) {
    const [y, m, d] = rango.hasta.split('-').map(Number);
    resultado.hasta = new Date(y, m - 1, d + 1, 0, 0, 0).toISOString();
  }
  return resultado;
}

/** Texto corto del rango para encabezados e impresiones. */
export function textoRango(rango) {
  const dma = (ymd) => ymd.split('-').reverse().join('/');
  if (rango?.desde && rango?.hasta) return rango.desde === rango.hasta ? dma(rango.desde) : `${dma(rango.desde)} al ${dma(rango.hasta)}`;
  if (rango?.desde) return `Desde ${dma(rango.desde)}`;
  if (rango?.hasta) return `Hasta ${dma(rango.hasta)}`;
  return 'Todas las fechas';
}

export const PERIODOS = [
  { valor: 'todo', etiqueta: 'Todas las fechas' },
  { valor: 'hoy', etiqueta: 'Hoy' },
  { valor: '7d', etiqueta: 'Últimos 7 días' },
  { valor: '30d', etiqueta: 'Últimos 30 días' },
  { valor: 'mes', etiqueta: 'Este mes' },
  { valor: 'mes_anterior', etiqueta: 'Mes anterior' },
  { valor: 'anio', etiqueta: 'Este año' },
  { valor: 'personalizado', etiqueta: 'Personalizado' },
];

export function rangoDePeriodo(periodo, hoy = new Date()) {
  const y = hoy.getFullYear();
  const m = hoy.getMonth();
  const d = hoy.getDate();
  const dia = (anio, mes, n) => ymdDeFecha(new Date(anio, mes, n));
  switch (periodo) {
    case 'hoy': return { desde: dia(y, m, d), hasta: dia(y, m, d) };
    case '7d': return { desde: dia(y, m, d - 6), hasta: dia(y, m, d) };
    case '30d': return { desde: dia(y, m, d - 29), hasta: dia(y, m, d) };
    case 'mes': return { desde: dia(y, m, 1), hasta: dia(y, m + 1, 0) };
    case 'mes_anterior': return { desde: dia(y, m - 1, 1), hasta: dia(y, m, 0) };
    case 'anio': return { desde: dia(y, 0, 1), hasta: dia(y, 11, 31) };
    default: return { ...RANGO_VACIO };
  }
}

/** Que periodo predefinido corresponde a un rango (para mostrarlo en el desplegable). */
export function periodoDeRango(rango, hoy = new Date()) {
  if (!hayRango(rango)) return 'todo';
  const encontrado = PERIODOS.find(p => {
    if (p.valor === 'todo' || p.valor === 'personalizado') return false;
    const r = rangoDePeriodo(p.valor, hoy);
    return r.desde === rango.desde && r.hasta === rango.hasta;
  });
  return encontrado ? encontrado.valor : 'personalizado';
}
