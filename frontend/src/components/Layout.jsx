import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  Home, Users, Settings, Pill, Stethoscope, Package, UserRoundPlus, Building2, BookOpen, LogOut,
  BriefcaseMedical, ClipboardCheck, ChevronDown, ChevronRight, Warehouse, BarChart3, UserCog,
  PanelLeftClose, PanelLeftOpen, FlaskConical,
} from 'lucide-react';
import { apiJson, logout } from '../api';
import { rangoAIso, rangoDePeriodo } from '../fecha';
import { useSesion } from '../sesion';
import SyncStatus from './SyncStatus';

/** Evento que disparan las pantallas al guardar o borrar una inspeccion o un
 *  botiquin, para que el aviso de pendientes del menu se actualice al momento. */
export const EVENTO_INSPECCIONES = 'medglobal:inspecciones-cambiaron';

// Farmacia y Botiquin agrupan sus pantallas; el resto va suelto como antes.
const MENU = [
  { path: '/', label: 'Dashboard', icon: Home, modulo: 'dashboard' },
  { path: '/atenciones', label: 'Atenciones', icon: Stethoscope, modulo: 'atenciones' },
  {
    grupo: 'botiquin', label: 'Botiquín', icon: BriefcaseMedical,
    hijos: [
      { path: '/botiquin', label: 'Botiquines', icon: Package, modulo: 'botiquines' },
      { path: '/inspeccion', label: 'Inspección', icon: ClipboardCheck, modulo: 'inspecciones', avisoPendientes: true },
    ],
  },
  {
    grupo: 'farmacia', label: 'Farmacia', icon: FlaskConical,
    hijos: [
      { path: '/almacen', label: 'Almacén / Kardex', icon: Warehouse, modulo: 'almacen' },
      { path: '/medicamentos', label: 'Catálogo Medicamentos', icon: Pill, modulo: 'medicamentos' },
      { path: '/consumo-medicamentos', label: 'Consumo Medicamentos', icon: BarChart3, modulo: 'consumo' },
    ],
  },
  { path: '/empresas', label: 'Empresas', icon: Building2, modulo: 'empresas' },
  { path: '/planilla', label: 'Planilla', icon: Users, modulo: 'planilla' },
  { path: '/personal-salud', label: 'Personal de Salud', icon: UserRoundPlus, modulo: 'personal_salud' },
  { path: '/diagnosticos-cie10', label: 'Catálogo CIE-10', icon: BookOpen, modulo: 'cie10' },
  { path: '/sistemas', label: 'Sistemas y Obras', icon: Settings, modulo: 'sistemas' },
  { path: '/usuarios', label: 'Usuarios', icon: UserCog, soloAdmin: true },
];

const CLAVE_GRUPOS = 'medglobal_menu_grupos';
const CLAVE_COLAPSADO = 'medglobal_menu_colapsado';

function leerGrupos() {
  try { return JSON.parse(localStorage.getItem(CLAVE_GRUPOS) || '{}'); } catch { return {}; }
}

/** Cuantos botiquines activos faltan inspeccionar este mes (regla: uno por mes). */
function usePendientesDelMes(habilitado) {
  const [pendientes, setPendientes] = useState(0);
  const cargar = useCallback(() => {
    if (!habilitado) return;
    const { desde, hasta } = rangoAIso(rangoDePeriodo('mes'));
    apiJson(`/botiquin_inspecciones/pendientes?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`)
      .then(d => setPendientes(d?.pendientes || 0))
      .catch(() => setPendientes(0));
  }, [habilitado]);

  useEffect(() => {
    cargar();
    const cada = setInterval(cargar, 5 * 60 * 1000);
    window.addEventListener(EVENTO_INSPECCIONES, cargar);
    return () => {
      clearInterval(cada);
      window.removeEventListener(EVENTO_INSPECCIONES, cargar);
    };
  }, [cargar]);
  return pendientes;
}

const Layout = () => {
  const location = useLocation();
  const { usuario, esAdmin, puede } = useSesion();
  const [abiertos, setAbiertos] = useState(leerGrupos);
  const [colapsado, setColapsado] = useState(() => localStorage.getItem(CLAVE_COLAPSADO) === '1');
  const pendientes = usePendientesDelMes(puede('inspecciones', 'ver'));

  const visible = useCallback(
    (item) => (item.soloAdmin ? esAdmin : puede(item.modulo, 'ver')),
    [esAdmin, puede]
  );

  const menu = useMemo(() => MENU
    .map(item => (item.hijos ? { ...item, hijos: item.hijos.filter(visible) } : item))
    .filter(item => (item.hijos ? item.hijos.length > 0 : visible(item))),
  [visible]);

  // El grupo de la pantalla actual se abre solo: entrar a Inspeccion desde un
  // enlace no puede dejar el menu cerrado justo donde esta el usuario.
  useEffect(() => {
    const grupo = MENU.find(i => i.hijos?.some(h => h.path === location.pathname));
    if (grupo && !abiertos[grupo.grupo]) {
      setAbiertos(prev => ({ ...prev, [grupo.grupo]: true }));
    }
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const alternarGrupo = (grupo) => {
    setAbiertos(prev => {
      const siguiente = { ...prev, [grupo]: !prev[grupo] };
      localStorage.setItem(CLAVE_GRUPOS, JSON.stringify(siguiente));
      return siguiente;
    });
  };

  const alternarColapsado = () => {
    setColapsado(prev => {
      localStorage.setItem(CLAVE_COLAPSADO, prev ? '0' : '1');
      return !prev;
    });
  };

  const enlace = (item, hijo = false) => {
    const Icono = item.icon;
    const activo = location.pathname === item.path;
    const aviso = item.avisoPendientes && pendientes > 0;
    return (
      <Link
        key={item.path}
        to={item.path}
        className={`nav-link ${hijo ? 'nav-link--hijo' : ''} ${activo ? 'active' : ''}`}
        title={colapsado ? item.label : (aviso ? `${pendientes} botiquín(es) sin inspección este mes` : undefined)}
      >
        <span className="nav-icono"><Icono size={hijo ? 18 : 20} /></span>
        <span className="nav-texto">{item.label}</span>
        {aviso && <span className="nav-aviso">{pendientes}</span>}
      </Link>
    );
  };

  return (
    <div className={`app-layout ${colapsado ? 'sidebar-colapsada' : ''}`}>
      <aside className="sidebar">
        <div className="brand sidebar-brand">
          <div className="logo-container">
            <img src="/logo.png" alt="MEDGLOBAL" />
          </div>
        </div>

        {/* Arriba y no al pie de la barra: el estado de conexion y el boton de
            sincronizar tienen que verse al entrar, sin depender de cuantas
            opciones de menu haya ni de hacer scroll para encontrarlos. */}
        <div className="sidebar-sync"><SyncStatus /></div>

        <nav className="sidebar-nav">
          {menu.map(item => {
            if (!item.hijos) return enlace(item);
            const Icono = item.icon;
            const abierto = colapsado || !!abiertos[item.grupo];
            const contieneActivo = item.hijos.some(h => h.path === location.pathname);
            const avisoGrupo = item.hijos.some(h => h.avisoPendientes) && pendientes > 0;
            return (
              <div key={item.grupo} className={`nav-grupo ${abierto ? 'nav-grupo--abierto' : ''}`}>
                <button
                  type="button"
                  className={`nav-link nav-grupo-cabecera ${contieneActivo ? 'nav-grupo-cabecera--activo' : ''}`}
                  onClick={() => alternarGrupo(item.grupo)}
                  aria-expanded={abierto}
                  title={colapsado ? item.label : undefined}
                >
                  <span className="nav-icono"><Icono size={20} /></span>
                  <span className="nav-texto">{item.label}</span>
                  {avisoGrupo && !abierto && <span className="nav-aviso">{pendientes}</span>}
                  <span className="nav-chevron">{abierto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                </button>
                {abierto && <div className="nav-sub">{item.hijos.map(h => enlace(h, true))}</div>}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-pie">
          {usuario && (
            <div className="sidebar-usuario" title={`${usuario.nombre} (${usuario.username})`}>
              <span className="sidebar-avatar">{(usuario.nombre || usuario.username || '?').trim().charAt(0).toUpperCase()}</span>
              <span className="nav-texto sidebar-usuario-texto">
                <strong>{usuario.nombre || usuario.username}</strong>
                <small>{esAdmin ? 'Administrador' : 'Permisos específicos'}</small>
              </span>
            </div>
          )}
          <button type="button" className="nav-link nav-boton" onClick={alternarColapsado} title={colapsado ? 'Expandir menú' : 'Contraer menú'}>
            <span className="nav-icono">{colapsado ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</span>
            <span className="nav-texto">Contraer menú</span>
          </button>
          <button type="button" className="nav-link nav-boton" onClick={logout} title="Cerrar sesión">
            <span className="nav-icono"><LogOut size={20} /></span>
            <span className="nav-texto">Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
};

export default Layout;
