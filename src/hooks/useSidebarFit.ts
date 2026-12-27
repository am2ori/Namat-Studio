import { useEffect } from 'react';
import { uiActions, useUiStore } from '../state/uiStore';

/**
 * In a narrow window the page list lies over the document and darkens it (Tailwind's `lg`). So it steps aside when a
 * wide window gets narrow, as when it is snapped to half of the screen, and comes back when there is room again.
 */
export function useSidebarFit(): void {
  useEffect(() => {
    const roomBeside = window.matchMedia('(min-width: 1024px)');
    let steppedAside = false;
    const fit = () => {
      if (!roomBeside.matches) steppedAside = useUiStore.getState().showThumbnailsSidebar;
      if (steppedAside) uiActions.setShowThumbnailsSidebar(roomBeside.matches);
      if (roomBeside.matches) steppedAside = false; // from here on it is as the user wants it
    };
    roomBeside.addEventListener('change', fit);
    return () => roomBeside.removeEventListener('change', fit);
  }, []);
}
