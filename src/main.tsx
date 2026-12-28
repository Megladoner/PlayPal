import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';
import {startSync} from './sync/syncClient.ts';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const key = 'playpal_chunk_reload';
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
      event.preventDefault();
      window.location.reload();
    } catch {
      // ignore storage errors
    }
  });

  // If a stylesheet fails (e.g. stale/poisoned cache or transient mobile drop),
  // retry that link once with a cache-busting query param instead of staying unstyled.
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLLinkElement)) return;
      if (target.rel !== 'stylesheet' || target.dataset.retried === '1') return;
      const href = target.getAttribute('href') ?? '';
      if (!href.startsWith('/assets/')) return;
      target.dataset.retried = '1';
      const sep = href.includes('?') ? '&' : '?';
      const retry = document.createElement('link');
      retry.rel = 'stylesheet';
      retry.dataset.retried = '1';
      if (target.crossOrigin !== null) retry.crossOrigin = target.crossOrigin;
      retry.href = `${href}${sep}r=${Date.now()}`;
      document.head.appendChild(retry);
    },
    true,
  );
}

startSync();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
