import React from 'react';
import ReactDOM from 'react-dom/client';
import '../fonts.css';
import '../index.css';
import './mobile.css';
import { ensureArabicFontsLoaded } from '../services/fonts';
import { MobileApp } from './MobileApp';
import './startWriterWorker';

// The start of the Android and iPhone/iPad apps. No service worker here: the store updates the app, never the app itself.
void ensureArabicFontsLoaded();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MobileApp />
  </React.StrictMode>
);
