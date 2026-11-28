import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
// Despues de index.css: sus reglas reemplazan a las de igual especificidad.
import './estilos-listados.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
