import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './fonts.css';
import './index.css';
import { ensureArabicFontsLoaded } from './services/fonts';

// On 127.0.0.1 (Windows Desktop .exe Host), files are already served locally offline from disk,
// so unregister any old Service Worker to prevent stale caching. On remote/mobile hosts, register sw.js.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (window.location.hostname === '127.0.0.1') {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => r.unregister());
      });
    } else {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  });
}

// Start fetching the fonts right away so canvas drawing (stamps, signatures, exports) never falls back.
void ensureArabicFontsLoaded();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
