/** Interface state that only the phone and tablet apps have. What both interfaces share is in `state/uiStore.ts`. */
import { create } from 'zustand';
import type { ToolType } from '../types/pdf';

export type SheetName =
  | 'more'
  | 'tools'
  | 'goto'
  | 'documents'
  | 'outline'
  | 'forms'
  | 'watermark'
  | 'numbers'
  | 'compress'
  | 'protect'
  | 'extract'
  | 'export'
  | 'details'
  | 'stamps'
  | 'signature'
  | 'pageText'
  | 'text'
  | 'context'
  | 'recent'
  | 'settings'
  | 'licences'
  | 'privacy'
  | 'support'
  | 'results'
  | 'about';

export interface Sheet {
  name: SheetName;
  /** The mark whose words are written (`text`), or the recent file the sheet is about (`recent`). */
  id?: string;
}

/** Which tools the strip at the bottom offers. */
export type Strip = 'comment' | 'fill';

export interface ToolStyle {
  color: string;
  /** 0 = small, 1 = medium, 2 = large. */
  size: number;
}

const START_STYLES: Partial<Record<ToolType, ToolStyle>> = {
  highlight: { color: '#facc15', size: 1 },
  pen: { color: '#1d4ed8', size: 1 },
  rect: { color: '#dc2626', size: 1 },
  circle: { color: '#dc2626', size: 1 },
  arrow: { color: '#dc2626', size: 1 },
  text: { color: '#0f172a', size: 1 },
};

const SIZES: Partial<Record<ToolType, { strokeWidth?: number[]; fontSize?: number[] }>> = {
  highlight: { strokeWidth: [11, 18, 28] },
  pen: { strokeWidth: [2, 3.5, 7] },
  rect: { strokeWidth: [1.5, 3, 6] },
  circle: { strokeWidth: [1.5, 3, 6] },
  arrow: { strokeWidth: [1.5, 3, 6] },
  text: { fontSize: [12, 16, 24] },
};

interface MobileState {
  sheets: Sheet[];
  barsHidden: boolean;
  strip: Strip;
  styles: Partial<Record<ToolType, ToolStyle>>;
  thumbsOpen: boolean;
  presenting: boolean;
  /** A pen was used on a page: from then on fingers scroll, unless the person asks to draw with them again. */
  penSeen: boolean;
  fingerDraws: boolean;
}

export const useMobileStore = create<MobileState>()(() => ({
  sheets: [],
  barsHidden: false,
  strip: 'comment',
  styles: START_STYLES,
  thumbsOpen: true,
  presenting: false,
  penSeen: false,
  fingerDraws: false,
}));

export const openSheet = (name: SheetName, id?: string): void =>
  useMobileStore.setState((s) => ({ sheets: [...s.sheets.filter((x) => x.name !== name), { name, id }] }));

export const closeSheet = (name: SheetName): void =>
  useMobileStore.setState((s) => ({ sheets: s.sheets.filter((x) => x.name !== name) }));

export const closeAllSheets = (): void => useMobileStore.setState({ sheets: [] });

export const setStyle = (tool: ToolType, patch: Partial<ToolStyle>): void =>
  useMobileStore.setState((s) => {
    const style = s.styles[tool] ?? { color: '#dc2626', size: 1 };
    return { styles: { ...s.styles, [tool]: { ...style, ...patch } } };
  });

/** What the next mark of a tool gets. */
export function styleOfTool(tool: ToolType) {
  const style = useMobileStore.getState().styles[tool];
  if (!style) return {};
  const sizes = SIZES[tool];
  return {
    color: style.color,
    ...(sizes?.strokeWidth ? { strokeWidth: sizes.strokeWidth[style.size] } : {}),
    ...(sizes?.fontSize ? { fontSize: sizes.fontSize[style.size] } : {}),
  };
}
