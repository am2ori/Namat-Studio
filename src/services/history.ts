import type { PdfAnnotation } from '../types/pdf';

/** How many steps back "Undo" can go. */
export const HISTORY_LIMIT = 25;

/** The annotations, and what Undo / Redo would bring back. */
export interface HistoryState {
  annotations: PdfAnnotation[];
  undoStack: PdfAnnotation[][];
  redoStack: PdfAnnotation[][];
}

/** A change the user made: it can be undone, and it ends any chain of redo. */
export function commitChange(state: HistoryState, next: PdfAnnotation[]): HistoryState {
  return {
    annotations: next,
    undoStack: [...state.undoStack, state.annotations].slice(-HISTORY_LIMIT),
    redoStack: [],
  };
}

export function canUndo(state: HistoryState): boolean {
  return state.undoStack.length > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.redoStack.length > 0;
}

/** One step back. With nothing to undo the state is returned as it is. */
export function undo(state: HistoryState): HistoryState {
  if (!canUndo(state)) return state;
  return {
    annotations: state.undoStack[state.undoStack.length - 1],
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack, state.annotations],
  };
}

/** One step forward again. With nothing to redo the state is returned as it is. */
export function redo(state: HistoryState): HistoryState {
  if (!canRedo(state)) return state;
  return {
    annotations: state.redoStack[state.redoStack.length - 1],
    undoStack: [...state.undoStack, state.annotations].slice(-HISTORY_LIMIT),
    redoStack: state.redoStack.slice(0, -1),
  };
}
