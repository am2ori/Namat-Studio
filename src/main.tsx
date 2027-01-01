import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './fonts.css';
import './index.css';
import { ensureArabicFontsLoaded } from './services/fonts';
import { ignoreSecondPressOnWhatLiesBelow } from './services/doublePress';
import { registerServiceWorker } from './services/serviceWorkerUpdate';

registerServiceWorker();
ignoreSecondPressOnWhatLiesBelow();

// Start fetching the fonts right away so canvas drawing (stamps, signatures, exports) never falls back.
void ensureArabicFontsLoaded();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
