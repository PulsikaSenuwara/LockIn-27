import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App.tsx';
import './index.css';

function handleSpotifyPopupCallback(): boolean {
  if (typeof window === 'undefined') return false;
  if (!window.opener || window.opener === window) return false;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  if (!state || (!code && !error)) return false;

  try {
    window.opener.postMessage(
      {
        type: 'SPOTIFY_PKCE_CALLBACK',
        code,
        state,
        error,
      },
      window.location.origin,
    );
  } catch {
    // Ignore cross-origin opener failure
  }
  window.close();
  return true;
}

const isPopupHandled = handleSpotifyPopupCallback();

const rootEl = document.getElementById('root');
if (rootEl && !isPopupHandled) {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
      <Analytics />
    </ErrorBoundary>,
  );
}
