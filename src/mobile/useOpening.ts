import { useSyncExternalStore } from 'react';
import { opening } from '../services/opening';

/** The name of the document that has been opening for a while (it may be empty), else `null`. */
export const useOpening = () => useSyncExternalStore(opening.subscribe, opening.shown);
