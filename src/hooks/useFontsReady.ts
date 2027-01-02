import { useEffect, useState } from 'react';
import { ensureArabicFontsLoaded } from '../services/fonts';

let ready = false;

/** Renders again once the fonts of the file are there: text measured before that breaks in other places. */
export function useFontsReady(): boolean {
  const [isReady, setIsReady] = useState(ready);
  useEffect(() => {
    if (ready) return;
    let gone = false;
    void ensureArabicFontsLoaded().then(() => {
      ready = true;
      if (!gone) setIsReady(true);
    });
    return () => {
      gone = true;
    };
  }, []);
  return isReady;
}
