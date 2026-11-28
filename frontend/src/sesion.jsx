import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { apiJson } from './api';

/** Quien esta en sesion y que puede hacer.

Los permisos llegan ya resueltos de /auth/me ({modulo: [acciones]}): el
frontend solo los usa para no mostrar menus ni botones que el usuario no puede
usar. El que decide de verdad es el backend, que los exige endpoint por
endpoint; esto es comodidad, no seguridad. */

const SesionContext = createContext(null);

export function SesionProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    setError('');
    apiJson('/auth/me')
      .then(setUsuario)
      .catch(err => setError(err.message || 'No se pudo cargar la sesión.'));
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const valor = useMemo(() => {
    const permisos = usuario?.permisos || {};
    const esAdmin = (usuario?.rol || '').toUpperCase() === 'ADMIN';
    const puede = (modulo, accion = 'ver') => esAdmin || (permisos[modulo] || []).includes(accion);
    return { usuario, esAdmin, puede, recargar: cargar };
  }, [usuario, cargar]);

  if (!usuario) {
    return (
      <div className="pantalla-carga">
        {error ? (
          <>
            <p>{error}</p>
            <button type="button" className="btn btn-primary" onClick={cargar}>Reintentar</button>
          </>
        ) : (
          <p>Cargando sesión…</p>
        )}
      </div>
    );
  }

  return <SesionContext.Provider value={valor}>{children}</SesionContext.Provider>;
}

export function useSesion() {
  return useContext(SesionContext) || {
    usuario: null, esAdmin: false, puede: () => false, recargar: () => {},
  };
}

/** Las cuatro acciones de un modulo, para condicionar botones: `const p = usePermisos('empresas')`. */
export function usePermisos(modulo) {
  const { puede } = useSesion();
  return {
    ver: puede(modulo, 'ver'),
    crear: puede(modulo, 'crear'),
    editar: puede(modulo, 'editar'),
    eliminar: puede(modulo, 'eliminar'),
  };
}

export function SinPermiso({ texto = 'Su cuenta no tiene permiso para ver esta pantalla.' }) {
  return (
    <div className="sin-permiso glass-panel">
      <ShieldOff size={40} />
      <h2>Acceso restringido</h2>
      <p>{texto}</p>
      <p className="text-muted">Si lo necesita, pida a un administrador que se lo asigne en Usuarios.</p>
    </div>
  );
}

/** Envuelve la pantalla de un modulo: sin «ver» muestra el aviso en su lugar. */
export function RutaConPermiso({ modulo, soloAdmin = false, children }) {
  const { puede, esAdmin } = useSesion();
  if (soloAdmin ? !esAdmin : !puede(modulo, 'ver')) return <SinPermiso />;
  return children;
}

/** Orden en que se busca la primera pantalla permitida cuando no hay Dashboard. */
export const PANTALLAS = [
  { modulo: 'dashboard', ruta: '/' },
  { modulo: 'atenciones', ruta: '/atenciones' },
  { modulo: 'botiquines', ruta: '/botiquin' },
  { modulo: 'inspecciones', ruta: '/inspeccion' },
  { modulo: 'almacen', ruta: '/almacen' },
  { modulo: 'medicamentos', ruta: '/medicamentos' },
  { modulo: 'consumo', ruta: '/consumo-medicamentos' },
  { modulo: 'empresas', ruta: '/empresas' },
  { modulo: 'planilla', ruta: '/planilla' },
  { modulo: 'personal_salud', ruta: '/personal-salud' },
  { modulo: 'cie10', ruta: '/diagnosticos-cie10' },
  { modulo: 'sistemas', ruta: '/sistemas' },
];

/** La raiz: el Dashboard si se puede ver; si no, la primera pantalla permitida. */
export function Inicio({ children }) {
  const { puede, esAdmin } = useSesion();
  if (puede('dashboard', 'ver')) return children;
  const primera = PANTALLAS.find(p => p.modulo !== 'dashboard' && puede(p.modulo, 'ver'));
  if (primera) return <Navigate to={primera.ruta} replace />;
  if (esAdmin) return <Navigate to="/usuarios" replace />;
  return <SinPermiso texto="Su cuenta todavía no tiene ningún permiso asignado." />;
}
