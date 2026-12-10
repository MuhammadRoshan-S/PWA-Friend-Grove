import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

// Keep installed PWAs & dev servers strictly on the newest bundle (never stuck on stale cached JS)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    // If an earlier `npm run demo` installed a production SW on this origin, clear it in dev mode
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  } else {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      try {
        const lastReload = Number(window.sessionStorage.getItem('fg_sw_reload_ts') || '0');
        if (Date.now() - lastReload < 5000) return;
        window.sessionStorage.setItem('fg_sw_reload_ts', String(Date.now()));
      } catch {
        // ignore storage errors
      }
      window.location.reload();
    });

    const checkForAppUpdate = () => {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((r) => void r.update().catch(() => {})))
        .catch(() => {});
    };

    window.addEventListener('load', checkForAppUpdate);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForAppUpdate();
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
