import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './fonts.css';
import './index.css';
import { ensureArabicFontsLoaded } from './services/fonts';
import { listenForExternalFiles } from './actions/documents';
import { registerServiceWorker } from './services/serviceWorkerUpdate';
import { startWindowEvents } from './services/windowEvents';
import { refreshRecentFiles } from './state/recentFiles';
import { startRecentFilesAutosave } from './state/recentFilesAutosave';
import { startUiPersistence } from './state/uiStore';

registerServiceWorker();
// Language (and its direction on <html>) and the view mode are saved from the store, outside React.
startUiPersistence();
// Fullscreen, offline / online, the install offer and the dark class on <html> follow the browser's events.
startWindowEvents();
// The "Recent files" list is read at start, and the open document's entry follows what the user does.
void refreshRecentFiles();
startRecentFilesAutosave();
// Files opened from Explorer / the installed app's file association.
listenForExternalFiles();

// Start fetching the fonts right away so canvas drawing (stamps, signatures, exports) never falls back.
void ensureArabicFontsLoaded();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
