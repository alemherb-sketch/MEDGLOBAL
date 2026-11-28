import { HashRouter, Navigate, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import RequireAuth from './components/RequireAuth';
import RequireLicense from './components/RequireLicense';
import { Inicio, RutaConPermiso, SesionProvider } from './sesion';
import ActivarLicencia from './pages/ActivarLicencia';
import Suspendido from './pages/Suspendido';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Atenciones from './pages/Atenciones';
import Medicamentos from './pages/Medicamentos';
import Almacen from './pages/Almacen';
import Planilla from './pages/Planilla';
import Sistemas from './pages/Sistemas';
import PersonalSalud from './pages/PersonalSalud';
import Empresas from './pages/Empresas';
import DiagnosticosCie10 from './pages/DiagnosticosCie10';
import ConsumoMedicamentos from './pages/ConsumoMedicamentos';
import Botiquin from './pages/Botiquin';
import InspeccionBotiquin from './pages/InspeccionBotiquin';
import Usuarios from './pages/Usuarios';

// La licencia se comprueba sobre /login y no sobre cada pantalla: para entrar
// a cualquier otra ruta hay que estar autenticado, y para autenticarse hay que
// pasar por aca.
//
// Sin este cableado la version de escritorio queda inutilizable en una PC sin
// licencia: el backend responde 403 a /auth/login y el usuario ve "Usuario o
// contraseña incorrectos" -- un mensaje que no tiene nada que ver -- sin
// ninguna forma de llegar a la pantalla de activacion, que existe pero no
// estaba enrutada. En la web del VPS /licencias/estado responde
// requerido=false y RequireLicense deja pasar sin hacer nada.
//
// Cada pantalla exige el permiso «ver» de su modulo (RutaConPermiso). Es solo
// para no mostrar lo que no se puede usar: el backend exige los permisos por
// su cuenta en cada endpoint.
const conPermiso = (modulo, elemento) => <RutaConPermiso modulo={modulo}>{elemento}</RutaConPermiso>;

function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/activar-licencia" element={<ActivarLicencia />} />
        <Route path="/suspendido" element={<Suspendido />} />
        <Route path="/login" element={<RequireLicense><Login /></RequireLicense>} />
        <Route path="/" element={<RequireAuth><SesionProvider><Layout /></SesionProvider></RequireAuth>}>
          <Route index element={<Inicio><Dashboard /></Inicio>} />
          <Route path="atenciones" element={conPermiso('atenciones', <Atenciones />)} />
          <Route path="botiquin" element={conPermiso('botiquines', <Botiquin />)} />
          <Route path="inspeccion" element={conPermiso('inspecciones', <InspeccionBotiquin />)} />
          <Route path="almacen" element={conPermiso('almacen', <Almacen />)} />
          <Route path="medicamentos" element={conPermiso('medicamentos', <Medicamentos />)} />
          <Route path="consumo-medicamentos" element={conPermiso('consumo', <ConsumoMedicamentos />)} />
          <Route path="empresas" element={conPermiso('empresas', <Empresas />)} />
          <Route path="planilla" element={conPermiso('planilla', <Planilla />)} />
          <Route path="personal-salud" element={conPermiso('personal_salud', <PersonalSalud />)} />
          <Route path="diagnosticos-cie10" element={conPermiso('cie10', <DiagnosticosCie10 />)} />
          <Route path="sistemas" element={conPermiso('sistemas', <Sistemas />)} />
          <Route path="usuarios" element={<RutaConPermiso soloAdmin><Usuarios /></RutaConPermiso>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}

export default App;
