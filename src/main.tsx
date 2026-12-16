import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Landing from './Landing'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/' ? <Landing /> : <App />}
  </StrictMode>,
)
