import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Tras un despliegue nuevo, una pestaña abierta de antes pide trozos de código
// (p. ej. el de jsPDF) que ya no existen. Recargamos una vez para coger la versión nueva.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'recarga-por-version-nueva'
  const ultima = Number(sessionStorage.getItem(key) || 0)
  if (Date.now() - ultima < 10000) return
  event.preventDefault()
  sessionStorage.setItem(key, String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
