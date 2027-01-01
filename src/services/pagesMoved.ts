/**
 * Where the pages that had something of ours are now. Another program may take pages out, add some, sort or turn them;
 * the marks belong to the page, not to its number. Each such page says which one it was at the last save.
 */
import type { PdfAnnotation } from '../types/pdf';
import { rotateAnnotationsForPage } from './annotationGeometry';

export interface PagePlace {
  /** The page's number now. */
  page: number;
  /** How far it was turned since the save, clockwise. */
  turn: number;
}

/** By the number a page had at the save: where it is now. Twice when it was copied, nowhere when it is gone. */
export type PagePlaces = ReadonlyMap<number, PagePlace[]>;

const turned = (mark: PdfAnnotation, turn: number): PdfAnnotation => {
  const steps: (90 | -90)[] = turn === 90 ? [90] : turn === 180 ? [90, 90] : turn === 270 ? [-90] : [];
  return steps.reduce((m, step) => rotateAnnotationsForPage([m], m.pageNumber, step)[0], mark);
};

export function followMarks(marks: PdfAnnotation[], places: PagePlaces): PdfAnnotation[] {
  return marks.flatMap((mark) =>
    (places.get(mark.pageNumber) ?? []).map((place, copy) =>
      turned({ ...mark, id: copy === 0 ? mark.id : `${mark.id}_${copy}`, pageNumber: place.page }, place.turn)
    )
  );
}

export function followFields<T extends { id: string; pageNumber: number }>(
  fields: T[],
  places: PagePlaces
): T[] {
  return fields.flatMap((field) =>
    (places.get(field.pageNumber) ?? []).map((place, copy) => ({
      ...field,
      id: copy === 0 ? field.id : `${field.id}_${copy}`,
      pageNumber: place.page,
    }))
  );
}
